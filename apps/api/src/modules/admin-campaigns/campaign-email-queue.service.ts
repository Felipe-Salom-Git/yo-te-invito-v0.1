import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker, type JobsOptions } from 'bullmq';
import { finalizeCampaignStatus, sanitizeCampaignErrorCode } from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { LEGACY_ENGINE_DISABLED_REASON, legacyEngineRetired } from './legacy-engine.util';

const QUEUE_NAME = 'campaign-emails';
const REDIS_URL = process.env.REDIS_URL ?? '';

type CampaignEmailJob = { deliveryId: string; tenantId: string; campaignId: string };

const JOB_OPTS: JobsOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 4000 },
  removeOnComplete: 500,
  removeOnFail: 200,
};

@Injectable()
export class CampaignEmailQueueService implements OnModuleDestroy {
  private readonly logger = new Logger(CampaignEmailQueueService.name);
  private queue: Queue<CampaignEmailJob> | null = null;
  private worker: Worker<CampaignEmailJob> | null = null;

  constructor(private readonly prisma: PrismaService) {
    if (REDIS_URL) {
      const connection = { url: REDIS_URL };
      this.queue = new Queue<CampaignEmailJob>(QUEUE_NAME, { connection });
      this.worker = new Worker<CampaignEmailJob>(
        QUEUE_NAME,
        async (job) => {
          await this.processDelivery(job.data.deliveryId);
        },
        {
          connection,
          limiter: { max: 4, duration: 1000 },
          concurrency: 2,
        },
      );
      this.worker.on('failed', (job, err) => {
        if (!job) return;
        const attempts = job.opts.attempts ?? 3;
        if (job.attemptsMade < attempts) return;
        void this.markExhaustedFailure(job.data.deliveryId, err).catch((e) =>
          this.logger.error(`campaign delivery fail handler ${job.data.deliveryId}`, e),
        );
      });
    }
  }

  isQueueAvailable(): boolean {
    return this.queue != null;
  }

  /** Retired (D-MKT-54): nothing is ever enqueued. Only jobs that were already waiting in Redis remain, and they are drained by `processDelivery`. */
  async enqueueCampaign(_tenantId: string, _campaignId: string): Promise<never> {
    throw legacyEngineRetired();
  }

  /**
   * Retired (D-MKT-54): a delivery of the legacy engine is NEVER sent again, whatever the environment says. A job that was left in Redis
   * finds its delivery QUEUED: it is marked SKIPPED (`LEGACY_ENGINE_RETIRED`) and the campaign counters are refreshed, so the history
   * ends up coherent. Any other status (already sent, failed, skipped) is left untouched. There is no code path from here to the mail provider.
   */
  async processDelivery(deliveryId: string): Promise<void> {
    const delivery = await this.prisma.adminCampaignDelivery.findUnique({
      where: { id: deliveryId },
      select: { id: true, status: true, campaignId: true },
    });
    if (!delivery || delivery.status !== 'QUEUED') return;
    await this.markDelivery(delivery.id, { status: 'SKIPPED', skipReason: LEGACY_ENGINE_DISABLED_REASON });
    await this.refreshCampaign(delivery.campaignId);
  }

  private async markExhaustedFailure(deliveryId: string, err: unknown) {
    const current = await this.prisma.adminCampaignDelivery.findUnique({
      where: { id: deliveryId },
      select: { status: true, campaignId: true },
    });
    if (!current || current.status !== 'QUEUED') return;
    const message = err instanceof Error ? err.message : 'SEND_FAILED';
    await this.markDelivery(deliveryId, {
      status: 'FAILED',
      errorCode: sanitizeCampaignErrorCode(message),
    });
    await this.refreshCampaign(current.campaignId);
  }

  private async markDelivery(
    id: string,
    data: {
      status: 'SENT' | 'SKIPPED' | 'FAILED';
      skipReason?: string;
      errorCode?: string;
      providerMessageId?: string | null;
    },
  ) {
    await this.prisma.adminCampaignDelivery.update({
      where: { id },
      data: {
        status: data.status,
        skipReason: data.skipReason,
        errorCode: data.errorCode,
        providerMessageId: data.providerMessageId,
        processedAt: new Date(),
      },
    });
  }

  async refreshCampaign(campaignId: string): Promise<void> {
    const [sent, skipped, failed, queued, campaign] = await Promise.all([
      this.prisma.adminCampaignDelivery.count({ where: { campaignId, status: 'SENT' } }),
      this.prisma.adminCampaignDelivery.count({ where: { campaignId, status: 'SKIPPED' } }),
      this.prisma.adminCampaignDelivery.count({ where: { campaignId, status: 'FAILED' } }),
      this.prisma.adminCampaignDelivery.count({ where: { campaignId, status: 'QUEUED' } }),
      this.prisma.adminCampaign.findUnique({
        where: { id: campaignId },
        select: { cancelRequestedAt: true, status: true },
      }),
    ]);
    if (!campaign || campaign.status !== 'SENDING') {
      await this.prisma.adminCampaign.update({
        where: { id: campaignId },
        data: { sentCount: sent, skippedCount: skipped, failedCount: failed },
      });
      return;
    }
    if (queued > 0 && !campaign.cancelRequestedAt) {
      await this.prisma.adminCampaign.update({
        where: { id: campaignId },
        data: { sentCount: sent, skippedCount: skipped, failedCount: failed },
      });
      return;
    }
    if (queued > 0 && campaign.cancelRequestedAt) {
      await this.prisma.adminCampaignDelivery.updateMany({
        where: { campaignId, status: 'QUEUED' },
        data: {
          status: 'SKIPPED',
          skipReason: 'CANCELLED_BY_ADMIN',
          processedAt: new Date(),
        },
      });
    }
    const skippedFinal = skipped + (campaign.cancelRequestedAt && queued > 0 ? queued : 0);
    const status = finalizeCampaignStatus({
      sent,
      skipped: skippedFinal,
      failed,
      cancelRequested: Boolean(campaign.cancelRequestedAt),
    });
    await this.prisma.adminCampaign.update({
      where: { id: campaignId },
      data: {
        sentCount: sent,
        skippedCount: skippedFinal,
        failedCount: failed,
        status,
        completedAt: new Date(),
      },
    });
  }

  async onModuleDestroy() {
    await this.worker?.close();
    await this.queue?.close();
  }
}
