/**
 * M5.1 (D-MKT-54) — The LEGACY admin campaign engine is retired for good. Proves, with stubs and in-memory Prisma (NOT PostgreSQL,
 * NOT Redis, NOT SMTP, NOT HTTP): ADMIN cannot create or run legacy campaigns even with LEGACY_CAMPAIGN_ENGINE_ENABLED=true, jobs left in
 * Redis cannot send, the history stays readable, the historical unsubscribe links keep working, transactional mail and the new engine are
 * untouched and real sending stays closed.
 * Run: pnpm --filter api run test:legacy-campaign-engine-retired
 */
import 'reflect-metadata';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { AdminCampaignsController } from '../src/modules/admin-campaigns/admin-campaigns.controller';
import { AdminCampaignsService } from '../src/modules/admin-campaigns/admin-campaigns.service';
import { CampaignEmailQueueService } from '../src/modules/admin-campaigns/campaign-email-queue.service';
import { LegacyEngineRetiredGuard } from '../src/modules/admin-campaigns/legacy-engine-retired.guard';
import { LEGACY_ENGINE_RETIRED_CODE, isLegacyCampaignEngineEnabled } from '../src/modules/admin-campaigns/legacy-engine.util';
import { isSendingOpen, readCampaignConfig, sendingBlockers } from '../src/modules/marketing-campaigns/campaign-config';
import { OPEN_ENV, campaignFixture, code } from './marketing-campaigns-fixture.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const SRC = join(__dirname, '..', 'src');
const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
const ADMIN = { id: 'admin', role: 'ADMIN' };

/** A Prisma that fails the test if ANY model is touched: the retired operations must not even read. */
const trapPrisma = new Proxy({}, { get: (_t, model) => new Proxy({}, { get: (_x, op) => () => { throw new Error(`prisma touched: ${String(model)}.${String(op)}`); } }) }) as never;

const CREATE_BODY = { channel: 'EMAIL', contentType: 'EVENT', contentId: 'e1', audienceKind: 'OPTED_IN_USERS', subject: 's', headline: 'h', body: 'b', ctaLabel: 'c' } as never;

async function main() {
  // ============================================================ A. The switch no longer exists
  {
    assert(isLegacyCampaignEngineEnabled({ LEGACY_CAMPAIGN_ENGINE_ENABLED: 'true' }) === false && isLegacyCampaignEngineEnabled({ LEGACY_CAMPAIGN_ENGINE_ENABLED: 'true', MARKETING_EMAIL_SENDING_ENABLED: 'false' }) === false && isLegacyCampaignEngineEnabled({}) === false, 'LEGACY_CAMPAIGN_ENGINE_ENABLED=true opens nothing (obsolete setting)');
    const saved = { l: process.env.LEGACY_CAMPAIGN_ENGINE_ENABLED, m: process.env.MARKETING_EMAIL_SENDING_ENABLED };
    process.env.LEGACY_CAMPAIGN_ENGINE_ENABLED = 'true';
    delete process.env.MARKETING_EMAIL_SENDING_ENABLED;
    try {
      assert(isLegacyCampaignEngineEnabled() === false, 'the real environment is not read either (the previous «open» state is gone)');
      // ============================================================ B. ADMIN cannot create or run legacy campaigns (the previously open state)
      const svc = new AdminCampaignsService(trapPrisma);
      const calls: Array<[string, () => Promise<unknown>]> = [
        ['create', () => svc.create('t1', ADMIN, CREATE_BODY)],
        ['update', () => svc.update('t1', ADMIN, 'c1', { subject: 'x' } as never)],
        ['send', () => svc.send('t1', ADMIN, 'c1')],
        ['cancel', () => svc.cancel('t1', ADMIN, 'c1')],
        ['archive', () => svc.archive('t1', ADMIN, 'c1')],
        ['removeDraft', () => svc.removeDraft('t1', 'c1')],
        ['preview', () => svc.preview('t1', 'c1')],
        ['listContentPicker', () => svc.listContentPicker('t1', 'EVENT' as never, 'q')],
      ];
      for (const [name, call] of calls) {
        const e = await code(call());
        assert(e?.getStatus?.() === 410 && e.getResponse().code === LEGACY_ENGINE_RETIRED_CODE && e.getResponse().code === 'LEGACY_ENGINE_RETIRED' && typeof e.getResponse().message === 'string', `service.${name}: HTTP 410 LEGACY_ENGINE_RETIRED, nothing read or written, even with the old flag on`);
      }
      const queueTrap = Object.create(CampaignEmailQueueService.prototype) as CampaignEmailQueueService;
      assert((await code(queueTrap.enqueueCampaign('t1', 'c1')))?.getResponse?.().code === 'LEGACY_ENGINE_RETIRED', 'the legacy enqueue is refused (no job can be created)');

      // ============================================================ C. Controller: every non-history route is refused before validation
      const proto = AdminCampaignsController.prototype as unknown as Record<string, unknown>;
      const guardsOf = (name: string): unknown[] => Reflect.getMetadata('__guards__', proto[name] as object) ?? [];
      for (const name of ['create', 'contentPicker', 'preview', 'update', 'send', 'cancel', 'archive', 'remove']) {
        assert(guardsOf(name).includes(LegacyEngineRetiredGuard), `controller.${name} is behind the retirement guard`);
      }
      for (const name of ['list', 'get', 'deliveries', 'channelStatus']) {
        assert(!guardsOf(name).includes(LegacyEngineRetiredGuard), `controller.${name} (history) stays open to ADMIN`);
      }
      const classGuards = (Reflect.getMetadata('__guards__', AdminCampaignsController) ?? []) as Array<{ name: string }>;
      assert(classGuards.map((g) => g.name).join() === 'JwtOrDevAuthGuard,RolesGuard', 'authentication and the ADMIN role still run first (an anonymous caller gets 401, not 410)');
      const ge = (() => { try { new LegacyEngineRetiredGuard().canActivate(); return null; } catch (e) { return e as any; } })();
      assert(ge?.getStatus?.() === 410 && ge.getResponse().code === 'LEGACY_ENGINE_RETIRED', 'the guard answers 410 with the documented code');
      const routes = readFileSync(join(SRC, 'modules/admin-campaigns/admin-campaigns.controller.ts'), 'utf8');
      assert((routes.match(/@(Post|Patch|Delete)\(/g) ?? []).length === 6 && (routes.match(/@UseGuards\(LegacyEngineRetiredGuard\)/g) ?? []).length === 8, 'every write route (6) and the two authoring reads (picker, preview) carry the guard; no unguarded writer is left');
    } finally {
      if (saved.l === undefined) delete process.env.LEGACY_CAMPAIGN_ENGINE_ENABLED;
      else process.env.LEGACY_CAMPAIGN_ENGINE_ENABLED = saved.l;
      if (saved.m === undefined) delete process.env.MARKETING_EMAIL_SENDING_ENABLED;
      else process.env.MARKETING_EMAIL_SENDING_ENABLED = saved.m;
    }
  }

  // ============================================================ D. Jobs left in Redis never send
  {
    const updates: any[] = [];
    let sends = 0;
    const row = (status: string) => ({ id: 'd1', status, campaignId: 'c1' });
    const make = (status: string | null) => {
      const q = Object.create(CampaignEmailQueueService.prototype) as any;
      q.logger = { warn: () => undefined, error: () => undefined };
      q.email = { send: async () => void sends++ };
      q.prisma = {
        adminCampaignDelivery: {
          findUnique: async () => (status ? row(status) : null),
          update: async (a: any) => void updates.push(a),
          count: async () => 0,
        },
        adminCampaign: { findUnique: async () => ({ cancelRequestedAt: null, status: 'SENDING' }), update: async () => ({}) },
      };
      return q as CampaignEmailQueueService;
    };
    process.env.LEGACY_CAMPAIGN_ENGINE_ENABLED = 'true';
    try {
      await make('QUEUED').processDelivery('d1');
      assert(updates.length === 1 && updates[0].data.status === 'SKIPPED' && updates[0].data.skipReason === 'LEGACY_ENGINE_RETIRED' && sends === 0, 'a leftover job is SKIPPED with LEGACY_ENGINE_RETIRED and nothing is sent, even with the old flag on');
      for (const st of ['SENT', 'FAILED', 'SKIPPED']) await make(st).processDelivery('d1');
      await make(null).processDelivery('missing');
      assert(updates.length === 1 && sends === 0, 'already processed deliveries and unknown ids are left untouched (the history is not rewritten)');
    } finally {
      delete process.env.LEGACY_CAMPAIGN_ENGINE_ENABLED;
    }
    const queueSrc = stripComments(readFileSync(join(SRC, 'modules/admin-campaigns/campaign-email-queue.service.ts'), 'utf8'));
    assert(!/EmailService|\.send\(|renderEmailTemplate|process\.env\.(LEGACY|MARKETING)/.test(queueSrc), 'the legacy worker has no path to the mail provider and reads no switch');
    assert(!/\bqueue\.add\(|\.add\(\s*'send'/.test(queueSrc), 'the legacy worker can no longer enqueue jobs');
  }

  // ============================================================ E. The history stays readable
  {
    const campaign = { id: 'c1', tenantId: 't1', createdByUserId: 'u', status: 'COMPLETED', channel: 'EMAIL', contentType: 'EVENT', contentId: 'e1', contentSnapshot: null, audienceKind: 'OPTED_IN_USERS', audienceFilter: null, subject: 'Histórica', headline: 'h', body: 'b', ctaLabel: 'c', ctaUrl: null, queuedCount: 3, sentCount: 2, skippedCount: 1, failedCount: 0, startedAt: null, completedAt: null, cancelRequestedAt: null, archivedAt: null, createdAt: new Date(), updatedAt: new Date() };
    const delivery = { id: 'd1', status: 'SENT', channel: 'EMAIL', skipReason: null, errorCode: null, targetHint: 'a***@x.test', queuedAt: new Date(), processedAt: new Date() };
    const prisma = {
      adminCampaign: { count: async () => 1, findMany: async () => [campaign], findFirst: async ({ where }: any) => (where.id === 'c1' && where.tenantId === 't1' ? campaign : null) },
      adminCampaignDelivery: { count: async () => 1, findMany: async () => [delivery] },
    } as never;
    const svc = new AdminCampaignsService(prisma);
    const list = await svc.list('t1', { page: 1, pageSize: 20 } as never);
    assert(list.total === 1 && list.data[0].subject === 'Histórica' && list.data[0].sentCount === 2, 'the history list is readable');
    assert((await svc.get('t1', 'c1')).id === 'c1', 'a historical campaign is readable');
    assert((await svc.listDeliveries('t1', 'c1', { page: 1, pageSize: 20 } as never)).data[0].targetHint === 'a***@x.test', 'its deliveries are readable (masked hint only)');
    assert((await code(svc.get('t2', 'c1')))?.getStatus?.() === 404, 'another tenant gets 404');
    assert(typeof svc.channelStatus() === 'object', 'the channel status (read only) remains');
  }

  // ============================================================ F. Historical unsubscribe links keep working
  {
    const f = await campaignFixture();
    const TOKEN = 'a'.repeat(64);
    f.s.db.seed('userMarketingPreference', { tenantId: 't1', userId: 'ana', emailOptIn: true, emailOptInAt: new Date('2026-01-01T00:00:00Z'), emailUnsubscribeToken: TOKEN });
    const preview = await f.prefs.previewUnsubscribeByToken(TOKEN);
    assert(preview.emailOptIn === true, 'a historical unsubscribe link is recognised (preview)');
    const out = await f.prefs.unsubscribeByToken(TOKEN);
    const row = f.s.db.rows('userMarketingPreference').find((r) => r.userId === 'ana');
    assert(out.emailOptIn === false && row?.emailOptIn === false && row?.emailOptOutAt, 'confirming it turns the legacy opt-in OFF (the unsubscribe never needs the legacy engine)');
  }

  // ============================================================ G. Transactional mail and the new engine are untouched; real sending stays closed
  {
    const emailFiles = walk(join(SRC, 'email')).filter((x) => x.endsWith('.ts'));
    assert(emailFiles.length > 0 && emailFiles.every((x) => !/admin-campaigns|legacy-engine/.test(readFileSync(x, 'utf8'))), 'the transactional mail module does not know the legacy engine');
    const newEngine = walk(join(SRC, 'modules/marketing-campaigns')).filter((x) => x.endsWith('.ts'));
    assert(newEngine.every((x) => !/admin-campaigns\/(legacy|campaign-email-queue|admin-campaigns\.service)|isLegacyCampaignEngineEnabled/.test(readFileSync(x, 'utf8'))), 'the new engine neither imports nor consults the legacy engine');
    assert(sendingBlockers(readCampaignConfig({ LEGACY_CAMPAIGN_ENGINE_ENABLED: 'true' })).includes('SENDING_DISABLED') && isSendingOpen(readCampaignConfig({ LEGACY_CAMPAIGN_ENGINE_ENABLED: 'true' })) === false, 'the new engine stays CLOSED by default whatever the legacy flag says (real sending remains disabled)');
    assert(isSendingOpen(readCampaignConfig({ ...OPEN_ENV, LEGACY_CAMPAIGN_ENGINE_ENABLED: 'true' })) === true && isSendingOpen(readCampaignConfig({ ...OPEN_ENV, MARKETING_EMAIL_DAILY_BUDGET: '0' })) === false, 'the new engine opens only with ITS OWN gates (the legacy flag neither opens nor closes it; a zero budget keeps it closed)');
    // the obsolete setting has no reader left in the code
    const readers = walk(SRC).filter((x) => x.endsWith('.ts') && /LEGACY_CAMPAIGN_ENGINE_ENABLED/.test(stripComments(readFileSync(x, 'utf8'))));
    assert(readers.length === 0, 'no code reads LEGACY_CAMPAIGN_ENGINE_ENABLED any more (documented as obsolete)');
  }

  console.log('\nALL LEGACY CAMPAIGN ENGINE RETIREMENT TESTS PASSED (stubs and in-memory Prisma; PostgreSQL, Redis, SMTP and HTTP NOT executed)');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
