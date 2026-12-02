/**
 * M5 test fixture: the campaign services on the in-memory Prisma of M2–M4 (NOT PostgreSQL), a limiter with the in-memory store
 * (NOT Redis) and a stub of the platform content. Shared by the S3, S4 and S5 tests.
 */
import { BadRequestException } from '@nestjs/common';
import { MemoryRateLimitStore } from '../src/common/rate-limit/memory-rate-limit.store';
import { RateLimiterService } from '../src/common/rate-limit/rate-limiter.service';
import { CampaignAudienceEstimateService } from '../src/modules/marketing-campaigns/campaign-audience-estimate.service';
import { CampaignCancelService } from '../src/modules/marketing-campaigns/campaign-cancel.service';
import { CampaignConfigService } from '../src/modules/marketing-campaigns/campaign-config';
import { CampaignConfirmationService } from '../src/modules/marketing-campaigns/campaign-confirmation.service';
import { MarketingCampaignsService } from '../src/modules/marketing-campaigns/marketing-campaigns.service';
import { MarketingSendersService } from '../src/modules/marketing-campaigns/marketing-senders.service';
import { MarketingTemplatesService } from '../src/modules/marketing-campaigns/marketing-templates.service';
import { PublicationResolverService } from '../src/modules/marketing-campaigns/publication-resolver.service';
import { CampaignAudienceService } from '../src/modules/marketing-campaigns/campaign-audience.service';
import { CampaignRecipientGuardService } from '../src/modules/marketing-campaigns/campaign-recipient-guard.service';
import { CommercialEligibilityService } from '../src/modules/consent/commercial-eligibility.service';
import { ConsentOptOutService } from '../src/modules/consent/consent-opt-out.service';
import { MarketingPreferencesService } from '../src/modules/marketing-preferences/marketing-preferences.service';
import { CampaignDispatcherService } from '../src/modules/marketing-campaigns/campaign-dispatcher.service';
import { CampaignPlanningService } from '../src/modules/marketing-campaigns/campaign-planning.service';
import { CampaignMetricsService } from '../src/modules/marketing-campaigns/campaign-metrics.service';
import { CampaignResendService } from '../src/modules/marketing-campaigns/campaign-resend.service';
import { CampaignRunnerService, type CampaignJobQueue } from '../src/modules/marketing-campaigns/campaign-runner.service';
import { RecipientUnsubscribeService } from '../src/modules/marketing-preferences/recipient-unsubscribe.service';
import { ContactEligibilityBatchService } from '../src/modules/marketing-contacts/contact-eligibility-batch.service';
import { MarketingAudit } from '../src/modules/marketing-contacts/marketing-audit';
import { MarketingContactsService } from '../src/modules/marketing-contacts/marketing-contacts.service';
import { setup, withText } from './consent-fixture.util';
import { readFacade } from './marketing-read-fake.util';

export const SENDER_ADDRESS = 'news@yoteinvito.test';
export const OPEN_ENV: Record<string, string> = {
  MARKETING_EMAIL_SENDING_ENABLED: 'true',
  MARKETING_EMAIL_DAILY_BUDGET: '100',
  MARKETING_ALLOWED_SENDER_ADDRESSES: `${SENDER_ADDRESS}, other@yoteinvito.test`,
  MARKETING_UNSUBSCRIBE_SECRET: 'unit-test-secret-unit-test-secret-0123456789',
  WEB_APP_URL: 'https://app.yoteinvito.test',
  API_PUBLIC_URL: 'https://api.yoteinvito.test',
  MARKETING_ALLOWED_IMAGE_HOSTS: 'img.yoteinvito.test',
};

export const mk = (userId: string, role: 'ADMIN' | 'MARKETING', tenantId = 't1') => ({ userId, tenantId, role, email: null, firstName: userId.toUpperCase(), lastName: 'Test' }) as never;
export const MKT = mk('mkt', 'MARKETING');
export const MKT2 = mk('mkt2', 'MARKETING');
export const ADMIN = mk('admin', 'ADMIN');
export const OTHER_ADMIN = mk('other-admin', 'ADMIN', 't2');
export const OTHER_MKT = mk('other-mkt', 'MARKETING', 't2');

/** Stub of the platform content (public, approved content of a tenant). */
export class FakeContent {
  items = new Map<string, { title: string; imageUrl: string | null; benefit: string | null }>();
  add(contentType: string, id: string, v: { title: string; imageUrl?: string | null; benefit?: string | null }) {
    this.items.set(`${contentType}:${id}`, { title: v.title, imageUrl: v.imageUrl ?? null, benefit: v.benefit ?? null });
  }
  remove(contentType: string, id: string) {
    this.items.delete(`${contentType}:${id}`);
  }
  async resolveEligible(_tenantId: string, contentType: string, contentId: string) {
    const it = this.items.get(`${contentType}:${contentId}`);
    if (!it) throw new BadRequestException({ code: 'CAMPAIGN_CONTENT_NOT_ELIGIBLE' });
    return { contentType, contentId, ...it, canonicalUrl: `https://app.yoteinvito.test/p/${contentType}/${contentId}` };
  }
  async listPicker() {
    return [...this.items.entries()].map(([k, v]) => ({ id: k.split(':')[1], title: v.title, benefit: v.benefit }));
  }
}

/** Stub of the public establishments (GastroProfile) of a tenant. NOT PostgreSQL. */
export class FakeGastro {
  rows: any[] = [];
  add(row: Record<string, any>) {
    this.rows.push({ tenantId: 't1', status: 'ACTIVE', publicEventId: 'ev-1', summary: null, description: null, city: null, bannerUrl: null, logoUrl: null, galleryUrls: null, ...row });
  }
  prisma = {
    gastroProfile: {
      findFirst: async ({ where }: any) => this.rows.find((r) => r.id === where.id && r.tenantId === where.tenantId && r.status === where.status && r.publicEventId !== null) ?? null,
      findMany: async ({ where }: any) => {
        const term = where.OR?.[0]?.displayName?.contains?.toLowerCase();
        return this.rows.filter((r) => r.tenantId === where.tenantId && r.status === where.status && r.publicEventId !== null && (!term || r.displayName.toLowerCase().includes(term) || (r.city ?? '').toLowerCase().includes(term)));
      },
    },
  };
}

type MailResult = { ok: true; providerMessageId?: string } | { ok: false; errorCode: string; retryable: boolean; failureKind?: string };

/** Stub of EmailService: records every call and answers from a script (default: accepted). NOT an SMTP server. */
export class FakeMail {
  calls: any[] = [];
  script: Array<MailResult | 'THROW'> = [];
  onSend: ((opts: any) => Promise<void>) | null = null;
  private n = 0;
  async send(opts: any): Promise<MailResult> {
    this.calls.push(opts);
    if (this.onSend) await this.onSend(opts);
    const next = this.script.shift();
    if (next === 'THROW') throw new Error('provider exploded');
    return next ?? { ok: true, providerMessageId: `pm-${++this.n}` };
  }
}

export class FakeQueue implements CampaignJobQueue {
  jobs: Array<{ recipientId: string; attempt: number }> = [];
  async enqueueRecipient(recipientId: string, attempt: number) {
    this.jobs.push({ recipientId, attempt });
  }
}

export async function campaignFixture(opts: { env?: Record<string, string>; store?: ConstructorParameters<typeof RateLimiterService>[0]; clock?: () => number } = {}) {
  const s = setup();
  const v = await withText(s);
  s.db.seed('user', { id: 'mkt2', tenantId: 't1', role: 'MARKETING', email: null });
  s.db.seed('marketingStaffAccount', { id: 'msa2', userId: 'mkt2' });
  s.db.seed('user', { id: 'other-mkt', tenantId: 't2', role: 'MARKETING', email: null });
  s.db.seed('marketingStaffAccount', { id: 'msa3', userId: 'other-mkt' });
  const facade = readFacade(s.db);
  const prisma = facade.prisma as never;
  const audit = new MarketingAudit(prisma);
  const limiter = new RateLimiterService(opts.store === undefined ? new MemoryRateLimitStore(opts.clock) : opts.store);
  const cfg = new CampaignConfigService(opts.env ?? OPEN_ENV);
  const content = new FakeContent();
  const gastro = new FakeGastro();
  const publications = new PublicationResolverService(content as never, gastro.prisma as never, cfg);
  const senders = new MarketingSendersService(prisma, audit, limiter, cfg);
  const templates = new MarketingTemplatesService(prisma, audit, limiter, cfg);
  const contacts = new MarketingContactsService(prisma, new ContactEligibilityBatchService(prisma), audit);
  const estimate = new CampaignAudienceEstimateService(prisma, contacts);
  const campaigns = new MarketingCampaignsService(prisma, audit, limiter, cfg, senders, estimate);
  const batch = new ContactEligibilityBatchService(prisma);
  const audience = new CampaignAudienceService(prisma, contacts, batch, cfg);
  const confirmation = new CampaignConfirmationService(prisma, audit, limiter, cfg, senders, estimate, publications, campaigns, audience);
  const cancellation = new CampaignCancelService(prisma, audit, limiter, campaigns);
  const eligibility = new CommercialEligibilityService(prisma);
  const guard = new CampaignRecipientGuardService(prisma, eligibility);
  const optOut = new ConsentOptOutService(s.db.prisma as never, s.consent);
  const unsub = new RecipientUnsubscribeService(s.db.prisma as never, optOut, s.consent);
  const prefs = new MarketingPreferencesService(s.db.prisma as never, optOut, unsub);
  const mail = new FakeMail();
  const queue = new FakeQueue();
  const dispatcher = new CampaignDispatcherService(prisma, cfg, limiter, guard, mail as never, s.consent);
  const runner = new CampaignRunnerService(prisma, cfg, senders, publications, audience, audit);
  runner.attachQueue(queue);
  const resend = new CampaignResendService(prisma, audit, limiter, cfg, campaigns);
  const metrics = new CampaignMetricsService(prisma, limiter, campaigns);
  const planning = new CampaignPlanningService(prisma, limiter, cfg, campaigns, estimate, audience, publications);
  const logs = () => s.db.rows('auditLog').filter((l) => String(l.action).startsWith('MARKETING_'));
  return { s, v, facade, prisma, audit, limiter, cfg, content, gastro, planning, publications, senders, templates, contacts, estimate, campaigns, confirmation, cancellation, batch, audience, eligibility, guard, optOut, unsub, prefs, mail, queue, dispatcher, runner, resend, metrics, logs };
}

export type CampaignFixture = Awaited<ReturnType<typeof campaignFixture>>;

export const code = async (p: Promise<unknown>) => (await p.then(() => null, (e) => e)) as any;
/** Error code of a domain error mapped to HTTP (or of the raw domain error). */
export const codeOf = (e: any): string | null => e?.code ?? e?.response?.code ?? e?.getResponse?.()?.code ?? null;

export const BLOCKS = [
  { type: 'heading', text: 'Hola {{firstName}}' },
  { type: 'paragraph', text: 'Tenemos novedades para vos.' },
] as never;
