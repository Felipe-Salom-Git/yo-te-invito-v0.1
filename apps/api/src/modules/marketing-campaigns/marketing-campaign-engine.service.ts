import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Redis } from 'ioredis';
import { Queue, Worker } from 'bullmq';
import { CampaignConfigService } from './campaign-config';
import { CampaignDispatcherService } from './campaign-dispatcher.service';
import { CampaignRunnerService, type CampaignJobQueue } from './campaign-runner.service';

const SEND_QUEUE = 'marketing-campaign-send';
const TICK_QUEUE = 'marketing-campaign-tick';
const TICK_EVERY_MS = 15_000;

/**
 * M5-S5 (D-MKT-47) — BullMQ wiring of the campaign engine. It adds NO decision of its own: the worker only calls the dispatcher
 * (which checks every gate before touching the provider) and the tick only calls the reconciler (whose transitions are conditional
 * updates, so several API instances can run it). Jobs are DETERMINISTIC (`<recipient>-<attempt>`: the same attempt can never be
 * queued twice) and BullMQ never retries on its own: the retry policy is ours and lives in the database.
 * WITHOUT `REDIS_URL` the engine does not start and NOTHING can be sent — there is no inline or in-memory alternative path.
 * NOT executed against a real Redis in this stage (NO EJECUTADO).
 */
@Injectable()
export class MarketingCampaignEngine implements CampaignJobQueue, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MarketingCampaignEngine.name);
  private sendQueue: Queue | null = null;
  private tickQueue: Queue | null = null;
  private workers: Worker[] = [];
  private redisWatch: Redis | null = null;

  constructor(
    private readonly cfg: CampaignConfigService,
    private readonly runner: CampaignRunnerService,
    private readonly dispatcher: CampaignDispatcherService,
  ) {}

  async onModuleInit(): Promise<void> {
    const url = process.env.REDIS_URL;
    if (!url) {
      this.logger.warn('REDIS_URL is not set: the Marketing campaign engine is NOT running (nothing can be sent).');
      return;
    }
    if (process.env.MARKETING_ENGINE_DISABLED === 'true') return;
    const connection = { url };
    this.sendQueue = new Queue(SEND_QUEUE, { connection });
    this.tickQueue = new Queue(TICK_QUEUE, { connection });
    this.runner.attachQueue(this);
    this.workers.push(
      new Worker(SEND_QUEUE, async (job) => void (await this.dispatcher.attempt(String(job.data.recipientId))), {
        connection,
        concurrency: 2,
        limiter: { max: this.cfg.get().ratePerSecond, duration: 1000 },
      }),
      new Worker(TICK_QUEUE, async () => void (await this.runner.tick()), { connection, concurrency: 1 }),
    );
    for (const w of this.workers) w.on('error', () => this.logger.warn('campaign engine worker error'));
    await this.registerTick();
    // M8 (H-32): the schedule lives in Redis. If Redis restarts WITHOUT its data the repeatable job disappears and scheduled campaigns would wait
    // forever. Event-driven (no timers): every time the connection becomes ready again the registration is asserted; it is idempotent (fixed job id).
    this.redisWatch = new Redis(url, { maxRetriesPerRequest: null });
    this.redisWatch.on('ready', () => void this.registerTick());
    this.redisWatch.on('error', () => undefined);
  }

  /** A repeatable job with a fixed id: several instances (and repeated calls) register the same one (BullMQ keeps a single schedule). */
  private async registerTick(): Promise<void> {
    try {
      await this.tickQueue?.add('tick', {}, { repeat: { every: TICK_EVERY_MS }, jobId: 'marketing-campaign-tick', removeOnComplete: 10, removeOnFail: 50 });
    } catch {
      this.logger.warn('campaign engine tick could not be (re)registered; will retry');
    }
  }

  async enqueueRecipient(recipientId: string, attempt: number | string): Promise<void> {
    if (!this.sendQueue) return;
    // Same attempt ⇒ same id ⇒ BullMQ ignores the duplicate. A new attempt number is a new job.
    await this.sendQueue.add('send', { recipientId }, { jobId: `rcp-${recipientId}-${attempt}`, attempts: 1, removeOnComplete: 1000, removeOnFail: 1000 });
  }

  async onModuleDestroy(): Promise<void> {
    this.redisWatch?.disconnect();
    await Promise.all(this.workers.map((w) => w.close()));
    await this.sendQueue?.close();
    await this.tickQueue?.close();
  }
}
