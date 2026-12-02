import { Injectable } from '@nestjs/common';
import type { Contact, ContactIdentity, ContactInteraction } from '@prisma/client';
import {
  MARKETING_CANDIDATE_LIMIT,
  birthMonthOf,
  calculateAge,
  daysUntilBirthday,
  dbDateToCalendarDate,
  maskEmail,
  maskPhone,
  requiresCandidateEvaluation,
  todayCalendarDate,
  type CalculationState,
  type ChannelEligibilityView,
  type ConsentChannel,
  type ContactChannelDetail,
  type ContactDetail,
  type ContactFilters,
  type ContactHistoryResponse,
  type ContactInteractionView,
  type ContactListItem,
  type ContactListResponse,
  type ContactPaging,
  EXTERNAL_CAPTURE_CHANNELS,
} from '@yo-te-invito/shared';
import { PrismaService } from '../../prisma/prisma.service';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { ContactEligibilityBatchService, ELIGIBILITY_LOT_SIZE, type ContactChannelEvaluation, type EligibilityMap } from './contact-eligibility-batch.service';
import { derivePopulation, deriveConfirmation } from './contact-population.util';
import { MarketingAudit } from './marketing-audit';
import { MarketingContactsError } from './marketing-contacts.errors';
import { buildContactWhere, buildOrderBy, lastInteractionInRange } from './marketing-contacts.query';

export type InteractionSummary = { origin: string | null; last: Date | null };
type SortArgs = Pick<ContactPaging, 'sort' | 'direction'>;

export type ResolvedContacts =
  | { complete: true; total: number; rows: Contact[] }
  | { complete: false; reason: 'CANDIDATE_LIMIT_EXCEEDED'; limit: number };

const HISTORY_PREVIEW = 20;

function iso(d: Date | null | undefined): string | null {
  return d ? d.toISOString() : null;
}

function channelsNeeded(f: ContactFilters): ConsentChannel[] {
  const set = new Set<ConsentChannel>();
  if (f.consentStatus !== undefined) set.add(f.consentChannel ?? 'EMAIL');
  if (f.eligibleEmail !== undefined) set.add('EMAIL');
  if (f.eligibleWhatsapp !== undefined) set.add('WHATSAPP');
  return [...set];
}

function passesEligibility(f: ContactFilters, evals: Partial<Record<ConsentChannel, ContactChannelEvaluation>> | undefined): boolean {
  if (f.consentStatus !== undefined && evals?.[f.consentChannel ?? 'EMAIL']?.consentStatus !== f.consentStatus) return false;
  if (f.eligibleEmail !== undefined && evals?.EMAIL?.result.eligible !== f.eligibleEmail) return false;
  if (f.eligibleWhatsapp !== undefined && evals?.WHATSAPP?.result.eligible !== f.eligibleWhatsapp) return false;
  return true;
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * M4-S2 (D-MKT-32, D-MKT-36, D-MKT-37) — READ-ONLY queries over the contacts of ONE tenant for Marketing/ADMIN.
 *
 * - Simple filters run in SQL with `skip/take` and a `count`. Complex filters (consent, eligibility, birthdays, source, last
 *   interaction) select candidates in SQL (only NECESSARY preconditions) and evaluate them in memory by lots; above
 *   `MARKETING_CANDIDATE_LIMIT` the calculation is reported as NOT completed: never partial results, never a zero stand-in.
 * - The list payload only carries masked email/phone; the complete data are exclusive to the audited detail view.
 * - Nothing here writes to contacts, consents or interactions.
 */
@Injectable()
export class MarketingContactsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly eligibility: ContactEligibilityBatchService,
    private readonly audit: MarketingAudit,
  ) {}

  // ───────────────────────────── resolution ─────────────────────────────

  /** Contacts matching `filters` (a window of them) + the exact total, or the «not completed» marker. */
  async resolve(tenantId: string, filters: ContactFilters, order: SortArgs, skip: number, take: number, referenceDate?: Date): Promise<ResolvedContacts> {
    const today = todayCalendarDate(referenceDate);
    const where = buildContactWhere(tenantId, filters, today, referenceDate ?? new Date());
    const orderBy = buildOrderBy(order.sort, order.direction);

    if (!requiresCandidateEvaluation(filters)) {
      const [total, rows] = await Promise.all([
        this.prisma.contact.count({ where }),
        take > 0 ? this.prisma.contact.findMany({ where, orderBy, skip, take }) : Promise.resolve([] as Contact[]),
      ]);
      return { complete: true, total, rows };
    }

    const candidates = await this.prisma.contact.findMany({ where, orderBy, take: MARKETING_CANDIDATE_LIMIT + 1 });
    if (candidates.length > MARKETING_CANDIDATE_LIMIT) {
      return { complete: false, reason: 'CANDIDATE_LIMIT_EXCEEDED', limit: MARKETING_CANDIDATE_LIMIT };
    }

    let kept = candidates;
    if (filters.birthMonth !== undefined || filters.upcomingBirthdayDays !== undefined) {
      kept = kept.filter((c) => {
        const birth = c.birthDate ? dbDateToCalendarDate(c.birthDate) : null;
        if (filters.birthMonth !== undefined && birthMonthOf(birth) !== filters.birthMonth) return false;
        if (filters.upcomingBirthdayDays !== undefined) {
          const days = daysUntilBirthday(birth, today);
          if (days === null || days > filters.upcomingBirthdayDays) return false;
        }
        return true;
      });
    }
    if (filters.population === 'CONVERTED') {
      // D-MKT-73: an external capture strictly BEFORE the link is the evidence of the conversion.
      const firstExternal = await this.firstExternalCaptures(tenantId, kept.map((c) => c.id));
      kept = kept.filter((c) => derivePopulation({ linkedUserId: c.linkedUserId, linkedAt: c.linkedAt, firstExternalAt: firstExternal.get(c.id) ?? null }) === 'CONVERTED');
    }
    if (filters.source !== undefined || filters.lastInteractionFrom !== undefined || filters.lastInteractionTo !== undefined) {
      const summary = await this.interactionSummary(tenantId, kept.map((c) => c.id));
      kept = kept.filter((c) => {
        const s = summary.get(c.id);
        if (filters.source !== undefined && s?.origin !== filters.source) return false;
        return lastInteractionInRange(s?.last ?? null, filters);
      });
    }
    const channels = channelsNeeded(filters);
    if (channels.length > 0) {
      const evals = await this.eligibility.evaluate(tenantId, kept.map((c) => c.id), channels, referenceDate);
      kept = kept.filter((c) => passesEligibility(filters, evals.get(c.id)));
    }
    return { complete: true, total: kept.length, rows: kept.slice(skip, skip + take) };
  }

  /** Origin (source of the FIRST interaction) and last interaction, loaded by lots (no per-contact query). */
  async interactionSummary(tenantId: string, contactIds: readonly string[]): Promise<Map<string, InteractionSummary>> {
    const out = new Map<string, InteractionSummary>();
    for (const lot of chunks([...new Set(contactIds)], ELIGIBILITY_LOT_SIZE)) {
      const rows = await this.prisma.contactInteraction.findMany({
        where: { tenantId, contactId: { in: lot } },
        select: { contactId: true, sourceChannel: true, occurredAt: true },
        orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      });
      for (const r of rows) {
        const current = out.get(r.contactId);
        if (!current) out.set(r.contactId, { origin: r.sourceChannel, last: r.occurredAt });
        else if (!current.last || r.occurredAt > current.last) current.last = r.occurredAt;
      }
    }
    return out;
  }

  /** Earliest external capture of each contact (M5.3), loaded by lots. Contacts without one are absent from the map. */
  async firstExternalCaptures(tenantId: string, contactIds: readonly string[]): Promise<Map<string, Date>> {
    const out = new Map<string, Date>();
    for (const lot of chunks([...new Set(contactIds)], ELIGIBILITY_LOT_SIZE)) {
      const rows = await this.prisma.contactInteraction.findMany({
        where: { tenantId, contactId: { in: lot }, sourceChannel: { in: [...EXTERNAL_CAPTURE_CHANNELS] } },
        select: { contactId: true, occurredAt: true },
        orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      });
      for (const r of rows) if (!out.has(r.contactId)) out.set(r.contactId, r.occurredAt);
    }
    return out;
  }

  /** Double opt-in requests of each contact (M5.3), by lots; status and expiry only. */
  async confirmationRequests(tenantId: string, contactIds: readonly string[]): Promise<Map<string, { status: 'PENDING' | 'CONFIRMED' | 'EXPIRED' | 'INVALIDATED'; expiresAt: Date }[]>> {
    const out = new Map<string, { status: 'PENDING' | 'CONFIRMED' | 'EXPIRED' | 'INVALIDATED'; expiresAt: Date }[]>();
    for (const lot of chunks([...new Set(contactIds)], ELIGIBILITY_LOT_SIZE)) {
      const rows = await this.prisma.contactConfirmationRequest.findMany({ where: { tenantId, contactId: { in: lot } }, select: { contactId: true, status: true, expiresAt: true } });
      for (const r of rows) out.set(r.contactId, [...(out.get(r.contactId) ?? []), { status: r.status, expiresAt: r.expiresAt }]);
    }
    return out;
  }

  // ───────────────────────────── list ─────────────────────────────

  async list(ctx: MarketingContext, filters: ContactFilters, paging: ContactPaging, referenceDate?: Date): Promise<ContactListResponse> {
    const skip = (paging.page - 1) * paging.limit;
    const resolved = await this.resolve(ctx.tenantId, filters, paging, skip, paging.limit, referenceDate);
    return this.toListResponse(ctx.tenantId, resolved, paging, skip, referenceDate);
  }

  async toListResponse(tenantId: string, resolved: ResolvedContacts, paging: Pick<ContactPaging, 'page' | 'limit'>, skip: number, referenceDate?: Date): Promise<ContactListResponse> {
    if (!resolved.complete) {
      const calculation: CalculationState = { complete: false, reason: resolved.reason, limit: resolved.limit };
      return { calculation, items: [], total: null, page: paging.page, limit: paging.limit, hasMore: false };
    }
    const items = await this.buildItems(tenantId, resolved.rows, referenceDate);
    return { calculation: { complete: true }, items, total: resolved.total, page: paging.page, limit: paging.limit, hasMore: skip + items.length < resolved.total };
  }

  /** Masked list items for ONE page: a constant number of queries regardless of the page size. */
  async buildItems(tenantId: string, rows: readonly Contact[], referenceDate?: Date): Promise<ContactListItem[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const [identities, summary, evals, firstExternal, requests] = await Promise.all([
      this.prisma.contactIdentity.findMany({ where: { tenantId, contactId: { in: ids }, retiredAt: null, anonymizedAt: null } }),
      this.interactionSummary(tenantId, ids),
      this.eligibility.evaluate(tenantId, ids, ['EMAIL', 'WHATSAPP'], referenceDate),
      this.firstExternalCaptures(tenantId, ids),
      this.confirmationRequests(tenantId, ids),
    ]);
    const now = referenceDate ?? new Date();
    const byContact = new Map<string, ContactIdentity[]>();
    for (const i of identities) byContact.set(i.contactId, [...(byContact.get(i.contactId) ?? []), i]);
    const today = todayCalendarDate(referenceDate);

    return rows.map((c) => {
      const mine = byContact.get(c.id) ?? [];
      const pick = (type: 'EMAIL' | 'PHONE') => mine.find((i) => i.type === type && i.isPrimary) ?? mine.find((i) => i.type === type) ?? null;
      const email = pick('EMAIL');
      const phone = pick('PHONE');
      const e = evals.get(c.id) ?? {};
      return {
        id: c.id,
        fullName: c.fullName,
        city: c.city,
        age: c.birthDate ? calculateAge(dbDateToCalendarDate(c.birthDate), today) : null,
        createdAt: c.createdAt.toISOString(),
        origin: summary.get(c.id)?.origin ?? null,
        hasAccount: Boolean(c.linkedUserId),
        population: derivePopulation({ linkedUserId: c.linkedUserId, linkedAt: c.linkedAt, firstExternalAt: firstExternal.get(c.id) ?? null }),
        confirmation: deriveConfirmation(requests.get(c.id) ?? [], now),
        emailMasked: maskEmail(email?.valueNormalized),
        phoneMasked: maskPhone(phone?.valueNormalized),
        emailVerified: Boolean(email?.verifiedAt),
        email: this.channelView('EMAIL', e),
        whatsapp: this.channelView('WHATSAPP', e),
      };
    });
  }

  private channelView(channel: ConsentChannel, evals: EligibilityMapEntry): ChannelEligibilityView {
    const ev = evals[channel];
    if (!ev) return { channel, eligible: false, consentStatus: 'NONE', reasons: ['CONTACT_NOT_FOUND'] };
    return { channel, eligible: ev.result.eligible, consentStatus: ev.consentStatus, reasons: ev.result.reasons };
  }

  // ───────────────────────────── detail & history ─────────────────────────────

  /** Complete record of ONE contact. The audit entry is written BEFORE returning: if it fails, no personal data is delivered. */
  async detail(ctx: MarketingContext, contactId: string, referenceDate?: Date): Promise<ContactDetail> {
    const contact = await this.prisma.contact.findFirst({ where: { id: contactId, tenantId: ctx.tenantId, deletedAt: null, anonymizedAt: null } });
    if (!contact) throw new MarketingContactsError('NOT_FOUND');

    const [identities, recent, summary, evals, firstExternal, requests] = await Promise.all([
      this.prisma.contactIdentity.findMany({ where: { tenantId: ctx.tenantId, contactId, anonymizedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
      this.prisma.contactInteraction.findMany({ where: { tenantId: ctx.tenantId, contactId }, orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }], take: HISTORY_PREVIEW }),
      this.interactionSummary(ctx.tenantId, [contactId]),
      this.eligibility.evaluate(ctx.tenantId, [contactId], ['EMAIL', 'WHATSAPP'], referenceDate),
      this.firstExternalCaptures(ctx.tenantId, [contactId]),
      this.confirmationRequests(ctx.tenantId, [contactId]),
    ]);
    const e = evals.get(contactId) ?? {};
    const today = todayCalendarDate(referenceDate);
    const birth = contact.birthDate ? dbDateToCalendarDate(contact.birthDate) : null;

    const detail: ContactDetail = {
      id: contact.id,
      fullName: contact.fullName,
      city: contact.city,
      birthDate: birth,
      age: calculateAge(birth, today),
      createdAt: contact.createdAt.toISOString(),
      linkedAt: iso(contact.linkedAt),
      origin: summary.get(contactId)?.origin ?? null,
      lastInteractionAt: iso(summary.get(contactId)?.last),
      hasAccount: Boolean(contact.linkedUserId),
      population: derivePopulation({ linkedUserId: contact.linkedUserId, linkedAt: contact.linkedAt, firstExternalAt: firstExternal.get(contactId) ?? null }),
      confirmation: deriveConfirmation(requests.get(contactId) ?? [], referenceDate ?? new Date()),
      dataTrust: { fullName: contact.fullNameTrust, city: contact.cityTrust, birthDate: contact.birthDateTrust },
      identities: identities.map((i) => ({
        id: i.id,
        type: i.type,
        value: i.valueNormalized,
        isPrimary: i.isPrimary,
        verified: Boolean(i.verifiedAt),
        verifiedAt: iso(i.verifiedAt),
        retired: Boolean(i.retiredAt),
        firstSeenAt: i.firstSeenAt.toISOString(),
        lastSeenAt: i.lastSeenAt.toISOString(),
      })),
      channels: { email: this.channelDetail('EMAIL', e), whatsapp: this.channelDetail('WHATSAPP', e) },
      interactions: recent.map(toInteractionView),
    };

    await this.audit.record(ctx, { action: 'MARKETING_CONTACT_VIEWED', entityType: 'Contact', entityId: contactId, metadata: { contactId, role: ctx.role } });
    return detail;
  }

  private channelDetail(channel: ConsentChannel, evals: EligibilityMapEntry): ContactChannelDetail {
    const base = this.channelView(channel, evals);
    const ev = evals[channel];
    return {
      ...base,
      pendingIntent: ev?.pendingIntent ?? false,
      legacyOptIn: channel === 'EMAIL' ? ev?.legacyOptIn ?? null : null,
      grantedAt: iso(ev?.consent.grantEvent?.occurredAt),
      suppressed: ev?.consent.suppressed ?? false,
    };
  }

  async history(ctx: MarketingContext, contactId: string, page: number, limit: number): Promise<ContactHistoryResponse> {
    const exists = await this.prisma.contact.findFirst({ where: { id: contactId, tenantId: ctx.tenantId, deletedAt: null, anonymizedAt: null }, select: { id: true } });
    if (!exists) throw new MarketingContactsError('NOT_FOUND');
    const rows = await this.prisma.contactInteraction.findMany({
      where: { tenantId: ctx.tenantId, contactId },
      orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }],
      skip: (page - 1) * limit,
      take: limit + 1,
    });
    const response = { items: rows.slice(0, limit).map(toInteractionView), page, limit, hasMore: rows.length > limit };
    await this.audit.record(ctx, { action: 'MARKETING_CONTACT_HISTORY_VIEWED', entityType: 'Contact', entityId: contactId, metadata: { contactId, role: ctx.role, page, limit } });
    return response;
  }
}

type EligibilityMapEntry = NonNullable<ReturnType<EligibilityMap['get']>>;

/** Only structured, non-sensitive columns: never `requestKey`, `payloadHash`, `actorUserId` nor `sourceEntityId`. */
function toInteractionView(i: ContactInteraction): ContactInteractionView {
  return {
    id: i.id,
    kind: i.kind,
    sourceChannel: i.sourceChannel,
    sourceEntityType: i.sourceEntityType,
    outcome: i.outcome,
    appliedFields: i.appliedFields,
    ignoredFields: i.ignoredFields,
    occurredAt: i.occurredAt.toISOString(),
  };
}
