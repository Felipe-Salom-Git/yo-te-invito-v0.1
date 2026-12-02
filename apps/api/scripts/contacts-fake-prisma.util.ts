/**
 * M2 test double: in-memory Prisma for the contacts models (NOT PostgreSQL).
 * Models what the contact services rely on, so races and rollbacks can be exercised without a database:
 *  - READ COMMITTED reads (committed rows + the transaction's own writes), writes buffered until commit;
 *  - unique constraints with P2002 (pessimistic: a key claimed by another open transaction also conflicts);
 *  - `SELECT … FOR UPDATE` row locks (`$queryRaw`), released at commit/rollback;
 *  - the SQL CHECK constraints and composite tenant FKs of migration 20261202140000_contact_base, re-implemented here;
 *  - seeded scheduling jitter at every operation, to explore interleavings.
 * M2.1 adds the consent ledger tables: the CHECK constraints, the composite FKs, the insert trigger (tenant of the users,
 * ADMIN actor, monotonic streamSeq, no GRANTED under a suppression) and the append-only guard of migration
 * 20261202150000_commercial_consent_ledger are re-implemented here.
 * M3 adds `PendingConsentIntent`, `GoogleOnboardingTicket` and `AuditLog`: the CHECK constraints, the tenant FKs, the triggers and
 * the unique keys of migration 20261202160000_m3_consumer_onboarding are re-implemented here (plus `updateMany` / `deleteMany` / `count`).
 * It does NOT prove the real SQL: that is the integration QA (NO EJECUTADO).
 */
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';

type Row = Record<string, any>;
export type Table = 'tenant' | 'user' | 'marketingStaffAccount' | 'scannerAccount' | 'contact' | 'contactIdentity' | 'contactInteraction' | 'consentTextVersion' | 'commercialConsentEvent' | 'userMarketingPreference' | 'pendingConsentIntent' | 'googleOnboardingTicket' | 'auditLog' | 'marketingSegment' | 'marketingEmailTemplate' | 'marketingEmailTemplateVersion' | 'marketingSender' | 'marketingCampaign' | 'marketingCampaignRecipient' | 'contactImport' | 'contactConfirmationRequest';

const TABLES: Table[] = ['tenant', 'user', 'marketingStaffAccount', 'scannerAccount', 'contact', 'contactIdentity', 'contactInteraction', 'consentTextVersion', 'commercialConsentEvent', 'userMarketingPreference', 'pendingConsentIntent', 'googleOnboardingTicket', 'auditLog', 'marketingSegment', 'marketingEmailTemplate', 'marketingEmailTemplateVersion', 'marketingSender', 'marketingCampaign', 'marketingCampaignRecipient', 'contactImport', 'contactConfirmationRequest'];

function matchValue(actual: unknown, cond: unknown): boolean {
  if (cond !== null && typeof cond === 'object' && !(cond instanceof Date)) {
    const c = cond as Row;
    const cmp = (x: unknown) => (x instanceof Date ? x.getTime() : (x as number));
    const known = ['in', 'not', 'gt', 'gte', 'lt', 'lte', 'contains', 'mode'];
    if (Object.keys(c).some((k) => !known.includes(k))) throw new Error(`fake prisma: unsupported condition ${JSON.stringify(cond)}`);
    // Every operator present must hold (Prisma ANDs them: a range is { gte, lte }).
    if ('in' in c && !(c.in as unknown[]).includes(actual)) return false;
    if ('not' in c && actual === c.not) return false;
    if ('gt' in c && !(actual != null && cmp(actual) > cmp(c.gt))) return false;
    if ('gte' in c && !(actual != null && cmp(actual) >= cmp(c.gte))) return false;
    if ('lt' in c && !(actual != null && cmp(actual) < cmp(c.lt))) return false;
    if ('lte' in c && !(actual != null && cmp(actual) <= cmp(c.lte))) return false;
    if ('contains' in c) {
      if (typeof actual !== 'string') return false;
      const ci = c.mode === 'insensitive';
      if (!(ci ? actual.toLowerCase().includes(String(c.contains).toLowerCase()) : actual.includes(String(c.contains)))) return false;
    }
    return true;
  }
  if (actual instanceof Date && cond instanceof Date) return actual.getTime() === cond.getTime();
  return (actual ?? null) === (cond ?? null);
}

/** Prisma.DbNull / JsonNull are written as SQL NULL. */
function normalizeData(data: Row): Row {
  const out: Row = {};
  for (const [k, v] of Object.entries(data)) out[k] = v === Prisma.DbNull || v === Prisma.JsonNull ? null : v;
  return out;
}

function matches(row: Row, where: Row = {}): boolean {
  for (const [k, v] of Object.entries(where)) {
    if (k === 'OR') {
      if (!(v as Row[]).some((w) => matches(row, w))) return false;
      continue;
    }
    if (k === 'AND') {
      if (!(Array.isArray(v) ? v : [v]).every((w: Row) => matches(row, w))) return false;
      continue;
    }
    if (k === 'NOT') {
      const list = Array.isArray(v) ? v : [v];
      if (list.some((w: Row) => matches(row, w))) return false;
      continue;
    }
    if (!matchValue(row[k], v)) return false;
  }
  return true;
}

function p2002(target: string[]) {
  return new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'test', meta: { target } });
}

/** Unique keys of a row: [constraint name, key string, target fields]. Null members never collide (SQL semantics). */
function uniqueKeys(table: Table, r: Row): Array<[string, string[]]> {
  const out: Array<[string, string[]]> = [];
  const add = (name: string, fields: string[]) => {
    if (fields.some((f) => r[f] === null || r[f] === undefined)) return;
    out.push([`${table}|${name}|${fields.map((f) => String(r[f])).join('\u0001')}`, fields]);
  };
  if (table === 'user') add('tenantEmail', ['tenantId', 'email']);
  if (table === 'pendingConsentIntent') add('activeKey', ['activeKey']);
  if (table === 'googleOnboardingTicket') {
    add('tokenHash', ['tokenHash']);
    add('activeKey', ['activeKey']);
  }
  if (table === 'contact') add('linkedUserId', ['linkedUserId']);
  if (table === 'contactIdentity') {
    add('email', ['tenantId', 'emailUniqueKey']);
    add('primary', ['contactId', 'primaryKey']);
    add('value', ['contactId', 'type', 'valueNormalized']);
  }
  if (table === 'contactInteraction') add('request', ['tenantId', 'sourceChannel', 'requestKey']);
  if (table === 'marketingSegment') add('activeName', ['tenantId', 'activeNameKey']);
  if (table === 'marketingEmailTemplate') add('activeName', ['tenantId', 'activeNameKey']);
  if (table === 'marketingEmailTemplateVersion') add('version', ['templateId', 'version']);
  if (table === 'marketingSender') add('address', ['tenantId', 'fromAddress']);
  if (table === 'marketingCampaignRecipient') {
    add('contact', ['campaignId', 'contactId']);
    add('messageKey', ['messageKey']);
    add('unsubscribeTokenHash', ['unsubscribeTokenHash']);
  }
  if (table === 'consentTextVersion') add('version', ['tenantId', 'channel', 'purpose', 'version']);
  if (table === 'contactImport') add('confirmKey', ['tenantId', 'confirmKey']);
  if (table === 'contactConfirmationRequest') {
    add('tokenHash', ['tokenHash']);
    add('activeKey', ['activeKey']);
  }
  if (table === 'commercialConsentEvent') {
    add('request', ['tenantId', 'sourceChannel', 'requestKey']);
    add('stream', ['tenantId', 'contactId', 'channel', 'streamSeq']);
  }
  return out;
}

const E164 = /^\+[1-9][0-9]{6,14}$/;

/** Re-implementation of the CHECK constraints of the migration (names match the SQL). */
function checkRow(table: Table, r: Row) {
  const fail = (name: string): never => {
    throw new Error(`CHECK violation: ${name}`);
  };
  if (table === 'contactImport') {
    const hex64 = /^[0-9a-f]{64}$/;
    const counters = ['createdCount', 'matchedCount', 'duplicateInFileCount', 'invalidCount', 'conflictCount', 'suppressedCount', 'skippedCount', 'processedRows'];
    const sum = r.createdCount + r.matchedCount + r.duplicateInFileCount + r.invalidCount + r.conflictCount + r.suppressedCount + r.skippedCount;
    if (!hex64.test(r.fileSha256) || !hex64.test(r.confirmKey) || r.formatVersion < 1 || r.totalRows < 0 || r.totalRows > 10000 || counters.some((k) => r[k] < 0) || r.processedRows > r.totalRows || sum > r.totalRows) fail('ContactImport_rules_check');
    if ((r.status === 'PROCESSING') !== (r.finishedAt === null)) fail('ContactImport_rules_check');
    if (!Array.isArray(r.issues) || r.issues.length > 500 || r.columnMapping === null || typeof r.columnMapping !== 'object' || Array.isArray(r.columnMapping)) fail('ContactImport_rules_check');
    if (r.evidenceRef !== null && !/^[A-Za-z0-9._:-]{1,64}$/.test(r.evidenceRef)) fail('ContactImport_rules_check');
    if (r.captureBasis === 'SUBJECT_REQUEST') fail('ContactImport_evidence_check');
    if (r.captureBasis === 'PRIOR_REQUEST_EVIDENCED') {
      if (r.evidenceKind === null || r.evidenceRef === null || r.evidenceDate === null || r.evidenceReviewStatus === 'NOT_REQUIRED') fail('ContactImport_evidence_check');
    } else if (r.evidenceKind !== null || r.evidenceRef !== null || r.evidenceDate !== null || r.evidenceReviewStatus !== 'NOT_REQUIRED') fail('ContactImport_evidence_check');
    const resolved = r.evidenceReviewStatus === 'APPROVED' || r.evidenceReviewStatus === 'REJECTED';
    if (resolved !== (r.reviewedAt !== null && r.reviewedByRole === 'ADMIN' && r.reviewedByUserId !== null)) fail('ContactImport_review_check');
    if (r.evidenceReviewStatus !== 'REJECTED' && r.reviewReasonCode !== null) fail('ContactImport_review_check');
  }
  if (table === 'contactConfirmationRequest') {
    const pending = r.status === 'PENDING';
    if (!/^[0-9a-f]{64}$/.test(r.tokenHash) || r.identityType !== 'EMAIL' || r.channel !== 'EMAIL') fail('ContactConfirmationRequest_rules_check');
    if (!(r.expiresAt > r.createdAt && r.expiresAt.getTime() <= r.createdAt.getTime() + 48 * 3600 * 1000)) fail('ContactConfirmationRequest_rules_check');
    if (pending !== (r.resolvedAt === null) || pending !== (r.resolutionCode === null) || pending !== (r.activeKey !== null)) fail('ContactConfirmationRequest_rules_check');
    if (r.activeKey !== null && r.activeKey !== r.contactId + ':' + r.identityId + ':' + r.channel + ':' + r.purpose) fail('ContactConfirmationRequest_rules_check');
    if ((r.status === 'CONFIRMED') !== (r.consentEventId !== null)) fail('ContactConfirmationRequest_rules_check');
    if (r.origin === 'APPROVED_IMPORT' && r.importId === null) fail('ContactConfirmationRequest_rules_check');
    if (r.origin === 'PUBLIC_SIGNUP' && (r.importId !== null || r.requestedByUserId !== null)) fail('ContactConfirmationRequest_rules_check');
  }
  if (table === 'marketingCampaign') {
    // MarketingCampaign_rules_check
    if (r.name.trim().length < 1 || r.name.length > 120 || r.subject.length > 200) fail('MarketingCampaign_rules_check');
    if (!Array.isArray(r.blocks) || typeof r.filters !== 'object' || r.filters === null || Array.isArray(r.filters)) fail('MarketingCampaign_rules_check');
    if (!['DRAFT', 'CANCELLED'].includes(r.status)) {
      const need = ['confirmedAt', 'confirmedByUserId', 'scheduledAt', 'senderId', 'frozenContent', 'contentHash', 'frozenFilters', 'filtersHash', 'senderSnapshot'];
      if (need.some((k) => r[k] === null || r[k] === undefined)) fail('MarketingCampaign_rules_check');
    }
    if (r.status === 'DRAFT' && ['confirmedAt', 'frozenContent', 'contentHash', 'frozenFilters', 'filtersHash'].some((k) => r[k] !== null)) fail('MarketingCampaign_rules_check');
  }
  if (table === 'marketingCampaignRecipient') {
    // MarketingCampaignRecipient_rules_check
    if (r.identityType !== 'EMAIL' || !/^[0-9a-f]{64}$/.test(r.identityFingerprint) || !/^[0-9a-f]{64}$/.test(r.unsubscribeTokenHash)) fail('MarketingCampaignRecipient_rules_check');
    if (r.attempts < 0 || r.resendCount < 0 || r.resendCount > 5) fail('MarketingCampaignRecipient_rules_check');
    if (r.status === 'SENT' && !r.sentAt) fail('MarketingCampaignRecipient_rules_check');
    if (r.status === 'SENDING' && !r.claimedUntil) fail('MarketingCampaignRecipient_rules_check');
  }
  if (table === 'marketingEmailTemplate') {
    const live = r.status === 'ACTIVE';
    if (live !== (r.activeNameKey !== null) || live !== (r.archivedAt === null)) fail('MarketingEmailTemplate_rules_check');
  }
  if (table === 'marketingSegment') {
    // MarketingSegment_rules_check
    if (r.name.trim().length < 1 || r.name.length > 120 || r.filtersVersion < 1) fail('MarketingSegment_rules_check');
    if (typeof r.filters !== 'object' || r.filters === null || Array.isArray(r.filters)) fail('MarketingSegment_rules_check');
    if (!['ADMIN', 'MARKETING'].includes(r.createdByRole)) fail('MarketingSegment_rules_check');
    if (r.description !== null && r.description.length > 500) fail('MarketingSegment_rules_check');
    const live = r.deletedAt === null;
    if (live !== (r.activeNameKey !== null)) fail('MarketingSegment_rules_check');
    if (r.deletedByUserId !== null && live) fail('MarketingSegment_rules_check');
  }
  if (table === 'contact') {
    if (r.birthDate && r.birthDate < new Date('1900-01-01T00:00:00Z')) fail('Contact_birthDate_min_check');
    if (r.fullName !== null && (r.fullName.trim() === '' || r.fullName.length > 200)) fail('Contact_text_check');
    if (r.city !== null && (r.city.trim() === '' || r.city.length > 120)) fail('Contact_text_check');
    if ((r.fullName === null) !== (r.fullNameTrust === null)) fail('Contact_trust_pairs_check');
    if ((r.city === null) !== (r.cityTrust === null)) fail('Contact_trust_pairs_check');
    if ((r.birthDate === null) !== (r.birthDateTrust === null)) fail('Contact_trust_pairs_check');
    if (r.linkedUserId !== null && (r.linkedAt === null || r.linkMethod === null)) fail('Contact_link_evidence_check');
    if (r.anonymizedAt !== null && (r.fullName || r.city || r.birthDate || r.linkedUserId)) fail('Contact_anonymized_check');
  }
  if (table === 'contactIdentity') {
    const activeEmail = r.type === 'EMAIL' && r.retiredAt === null;
    if (activeEmail !== (r.emailUniqueKey !== null)) fail('ContactIdentity_email_key_check');
    if (r.emailUniqueKey !== null && r.emailUniqueKey !== r.valueNormalized) fail('ContactIdentity_email_key_check');
    const activePrimary = r.isPrimary && r.retiredAt === null;
    if (activePrimary !== (r.primaryKey !== null)) fail('ContactIdentity_primary_key_check');
    if (r.primaryKey !== null && r.primaryKey !== r.type) fail('ContactIdentity_primary_key_check');
    if (r.isPrimary && r.retiredAt !== null) fail('ContactIdentity_primary_key_check');
    if ((r.verifiedAt === null) !== (r.verifiedVia === null)) fail('ContactIdentity_verification_check');
    if (r.verifiedVia !== null && r.type !== 'EMAIL') fail('ContactIdentity_verification_check');
    if (r.anonymizedAt === null) {
      const v: string = r.valueNormalized;
      const okEmail =
        r.type === 'EMAIL' && v === v.trim().toLowerCase() && /^[^\s@]+@[^\s@]+$/.test(v) && v.length <= 254;
      const okPhone = r.type === 'PHONE' && E164.test(v);
      if (!okEmail && !okPhone) fail('ContactIdentity_value_format_check');
    }
    if (r.anonymizedAt !== null && r.retiredAt === null) fail('ContactIdentity_anonymized_check');
  }
  checkConsent(table, r);
  checkOnboarding(table, r);
  if (table === 'contactInteraction') {
    const code = /^[A-Z][A-Z0-9_]{1,63}$/;
    if (r.requestKey.length < 8 || r.requestKey.length > 128) fail('ContactInteraction_structured_check');
    if (!code.test(r.kind) || !code.test(r.sourceChannel) || !code.test(r.outcome)) fail('ContactInteraction_structured_check');
    if (r.appliedFields.length > 16 || r.ignoredFields.length > 16) fail('ContactInteraction_structured_check');
  }
}

const CODE = /^[A-Z][A-Z0-9_]{1,63}$/;

function checkConsent(table: Table, r: Row) {
  const fail = (name: string): never => {
    throw new Error(`CHECK violation: ${name}`);
  };
  if (table === 'consentTextVersion') {
    const hash = createHash('sha256').update(String(r.text), 'utf8').digest('hex');
    if (!(r.version >= 1 && r.text.trim() !== '' && r.text.length <= 4000 && CODE.test(r.purpose) && r.contentHash === hash)) {
      fail('ConsentTextVersion_content_check');
    }
  }
  if (table === 'commercialConsentEvent') {
    const ok = (c: boolean, name: string) => c || fail(name);
    const s = 'CommercialConsentEvent_structured_check';
    ok(CODE.test(r.purpose) && CODE.test(r.sourceChannel) && (r.reasonCode === null || CODE.test(r.reasonCode)), s);
    ok(r.subjectProof === null || ['ACCOUNT_SESSION', 'DOUBLE_OPT_IN'].includes(r.subjectProof), s);
    ok(r.requestKey.length >= 8 && r.requestKey.length <= 128 && /^[0-9a-f]{64}$/.test(r.payloadHash) && r.streamSeq >= 1, s);
    ok(
      (r.channel === 'EMAIL' && r.identityType === 'EMAIL') || (r.channel === 'WHATSAPP' && r.identityType === 'PHONE'),
      'CommercialConsentEvent_channel_identity_check',
    );
    const n = 'CommercialConsentEvent_actor_rules_check';
    ok(!['REQUESTED', 'GRANTED'].includes(r.action) || r.actorType === 'SUBJECT', n);
    ok((r.action === 'GRANTED') === (r.subjectProof !== null), n);
    ok(r.subjectProof !== 'ACCOUNT_SESSION' || (r.userId ?? null) === (r.actorUserId ?? null), n);
    ok(r.action !== 'REVOKED' || ['SUBJECT', 'ADMIN'].includes(r.actorType), n);
    ok(r.action !== 'SUPPRESSION_LIFTED' || r.actorType === 'ADMIN', n);
    ok(r.actorType !== 'SYSTEM' || (r.actorUserId ?? null) === null, n);
    ok(['REQUESTED', 'GRANTED'].includes(r.action) === (r.textVersionId !== null), n);
    ok(!['SUPPRESSED', 'SUPPRESSION_LIFTED'].includes(r.action) || r.reasonCode !== null, n);
    ok(r.anonymizedAt === null || ((r.userId ?? null) === null && (r.actorUserId ?? null) === null), n);
  }
}

const DAY = 24 * 60 * 60 * 1000;

/** CHECK constraints of PendingConsentIntent and GoogleOnboardingTicket (names match the migration SQL). */
function checkOnboarding(table: Table, r: Row) {
  const fail = (name: string): never => {
    throw new Error(`CHECK violation: ${name}`);
  };
  if (table === 'pendingConsentIntent') {
    if (r.channel !== 'EMAIL') fail('PendingConsentIntent_channel_check');
    if (!['REGISTER_PASSWORD', 'REGISTER_GOOGLE'].includes(r.sourceChannel)) fail('PendingConsentIntent_source_check');
    if (!(r.expiresAt > r.createdAt && r.expiresAt.getTime() <= r.createdAt.getTime() + 30 * DAY)) fail('PendingConsentIntent_window_check');
    const pending = r.status === 'PENDING';
    const okState = pending
      ? r.resolvedAt === null && r.resolutionCode === null && r.activeKey !== null
      : r.resolvedAt !== null && r.resolutionCode !== null && r.activeKey === null;
    if (!okState) fail('PendingConsentIntent_state_check');
    if (r.resolutionCode !== null && !CODE.test(r.resolutionCode)) fail('PendingConsentIntent_resolution_check');
    if (r.activeKey !== null && r.activeKey !== `${r.userId}:${r.channel}:${r.purpose}`) fail('PendingConsentIntent_activeKey_check');
  }
  if (table === 'googleOnboardingTicket') {
    if (!/^[0-9a-f]{64}$/.test(r.tokenHash)) fail('GoogleOnboardingTicket_hash_check');
    if (!(r.email === r.email.trim().toLowerCase() && r.email.indexOf('@') > 0)) fail('GoogleOnboardingTicket_email_check');
    if (!(r.expiresAt > r.createdAt && r.expiresAt.getTime() <= r.createdAt.getTime() + 15 * 60 * 1000)) fail('GoogleOnboardingTicket_window_check');
    if ((r.consumedAt === null) !== (r.activeKey !== null)) fail('GoogleOnboardingTicket_open_check');
    if (r.activeKey !== null && r.activeKey !== `${r.tenantId}:${r.email}`) fail('GoogleOnboardingTicket_activeKey_check');
  }
}

const DEFAULTS: Record<string, () => Row> = {
  tenant: () => ({ isActive: true, deletedAt: null }),
  user: () => ({
    email: null, emailVerified: null, firstName: 'N', lastName: 'N', phone: null, role: 'USER', status: 'ACTIVE',
    deletedAt: null, preferences: null,
  }),
  marketingStaffAccount: () => ({}),
  scannerAccount: () => ({}),
  contact: () => ({
    fullName: null, city: null, birthDate: null, fullNameTrust: null, cityTrust: null, birthDateTrust: null,
    linkedUserId: null, linkedAt: null, linkMethod: null, deletedAt: null, anonymizedAt: null,
  }),
  contactIdentity: () => ({
    emailUniqueKey: null, primaryKey: null, isPrimary: false, verifiedAt: null, verifiedVia: null,
    retiredAt: null, anonymizedAt: null, firstSeenAt: new Date(), lastSeenAt: new Date(),
  }),
  consentTextVersion: () => ({ activeFrom: new Date() }),
  userMarketingPreference: () => ({
    emailOptIn: false, emailOptInAt: null, emailOptOutAt: null, emailUnsubscribeToken: null,
    whatsappOptIn: false, whatsappOptInAt: null, whatsappOptOutAt: null, source: 'ACCOUNT',
  }),
  pendingConsentIntent: () => ({ status: 'PENDING', resolutionCode: null, resolvedAt: null, activeKey: null }),
  googleOnboardingTicket: () => ({ consumedAt: null, activeKey: null }),
  auditLog: () => ({ before: null, after: null, metadata: null }),
  marketingSegment: () => ({
    activeNameKey: null, description: null, filtersVersion: 1, visibility: 'TENANT', createdByUserId: null, createdByName: null,
    updatedByUserId: null, deletedByUserId: null, deletedAt: null,
  }),
  marketingEmailTemplate: () => ({ activeNameKey: null, status: 'ACTIVE', currentVersion: 1, createdByUserId: null, createdByName: null, archivedAt: null }),
  marketingEmailTemplateVersion: () => ({ schemaVersion: 1, createdByUserId: null }),
  marketingSender: () => ({ replyTo: null, status: 'ACTIVE', createdByUserId: null }),
  marketingCampaign: () => ({
    objective: null, status: 'DRAFT', createdByUserId: null, createdByName: null, senderId: null, subject: '', preheader: null, schemaVersion: 1, templateId: null,
    templateVersion: null, segmentId: null, filtersVersion: 1, timezone: 'America/Argentina/Buenos_Aires', scheduledAt: null, confirmedAt: null,
    confirmedByUserId: null, confirmedByName: null, frozenContent: null, contentHash: null, frozenFilters: null, filtersHash: null, segmentRef: null,
    senderSnapshot: null, confirmationSummary: null, startedAt: null, preparedAt: null, completedAt: null, cancelRequestedAt: null,
    cancelRequestedByUserId: null, cancelRequestedByRole: null, blockedReason: null, leaseOwner: null, leaseUntil: null, matchingCount: null,
    eligibleCount: null, excludedCount: null, excludedReasons: null, duplicatedFromId: null, archivedAt: null,
  }),
  contactImport: () => ({
    createdByUserId: null, createdByName: null, formatVersion: 1, evidenceKind: null, evidenceRef: null, evidenceDate: null,
    evidenceReviewStatus: 'NOT_REQUIRED', reviewedByUserId: null, reviewedByRole: null, reviewedAt: null, reviewReasonCode: null,
    status: 'PROCESSING', createdCount: 0, matchedCount: 0, duplicateInFileCount: 0, invalidCount: 0, conflictCount: 0,
    suppressedCount: 0, skippedCount: 0, processedRows: 0, issues: [], startedAt: new Date(), lastProgressAt: new Date(), finishedAt: null,
  }),
  contactConfirmationRequest: () => ({
    identityType: 'EMAIL', channel: 'EMAIL', importId: null, requestedByUserId: null, requestedByRole: null, status: 'PENDING',
    activeKey: null, emailQueuedAt: null, consentEventId: null, resolutionCode: null, resolvedAt: null,
  }),
  marketingCampaignRecipient: () => ({
    identityType: 'EMAIL', status: 'PENDING', skipReason: null, failureCode: null, attempts: 0, lastAttemptAt: null, nextAttemptAt: null,
    lastResult: null, providerMessageId: null, claimedUntil: null, sentAt: null, unsubscribedAt: null, resendCount: 0,
    lastResendRequestKey: null, lastResendAt: null,
  }),
  commercialConsentEvent: () => ({
    actorUserId: null, userId: null, subjectProof: null, reasonCode: null, sourceEntityType: null, sourceEntityId: null,
    textVersionId: null, occurredAt: new Date(), anonymizedAt: null,
  }),
  contactInteraction: () => ({
    sourceEntityType: null, sourceEntityId: null, appliedFields: [], ignoredFields: [], payloadHash: null,
    actorUserId: null, occurredAt: new Date(), declaredSource: null, captureBasis: null, evidenceKind: null,
  }),
};

export interface FakeOptions {
  /** Seed of the scheduling jitter (each operation yields 0..3 times). 0 disables it. */
  seed?: number;
  /** Throws on the interaction insert of the next transaction(s) that reach it (rollback tests). */
  failInteractionCreate?: boolean;
}

export function createContactsFakePrisma(options: FakeOptions = {}) {
  const committed = new Map<Table, Map<string, Row>>(TABLES.map((t) => [t, new Map()]));
  const claims = new Map<string, { txId: number; done: Promise<void> }>();
  const locks = new Map<string, Promise<void>>();
  const state = { seq: 0, txSeq: 0, failInteractionCreate: options.failInteractionCreate ?? false, commits: 0, rollbacks: 0 };
  let rng = options.seed ?? 0;
  const rand = () => {
    rng = (rng * 1664525 + 1013904223) % 4294967296;
    return rng / 4294967296;
  };
  const jitter = async () => {
    if (!options.seed) return;
    const n = Math.floor(rand() * 4);
    for (let i = 0; i < n; i += 1) await new Promise<void>((r) => setImmediate(r));
  };

  class Ctx {
    id = ++state.txSeq;
    writes = new Map<Table, Map<string, Row | null>>(TABLES.map((t) => [t, new Map()]));
    claimed = new Set<string>();
    private finish!: () => void;
    done = new Promise<void>((r) => (this.finish = r));
    held: Array<() => void> = [];
    view(table: Table): Row[] {
      const merged = new Map(committed.get(table));
      for (const [id, row] of this.writes.get(table) as Map<string, Row | null>) {
        if (row === null) merged.delete(id);
        else merged.set(id, row);
      }
      return [...merged.values()];
    }
    find(table: Table, id: string): Row | undefined {
      return this.view(table).find((r) => r.id === id);
    }
    /** Like PostgreSQL: a key held by another open transaction makes this one WAIT; then it re-checks (P2002 if committed). */
    async claim(table: Table, r: Row, ignoreId?: string) {
      for (const [key, fields] of uniqueKeys(table, r)) {
        for (let guard = 0; ; guard += 1) {
          const clash = this.view(table).find((o) => o.id !== (ignoreId ?? r.id) && uniqueKeys(table, o).some(([k]) => k === key));
          if (clash) throw p2002(fields);
          const owner = claims.get(key);
          if (!owner || owner.txId === this.id) break;
          if (guard > 50) throw new Error('fake prisma: deadlock');
          await Promise.race([owner.done, new Promise<void>((_, rej) => setTimeout(() => rej(new Error('fake prisma: lock wait timeout')), 3000))]);
        }
        claims.set(key, { txId: this.id, done: this.done });
        this.claimed.add(key);
      }
    }
    /** UPDATE row lock (PostgreSQL READ COMMITTED): wait for a concurrent writer of the row, then the caller re-evaluates its WHERE. */
    async lockRow(table: Table, id: string) {
      const key = `row|${table}|${id}`;
      for (let guard = 0; ; guard += 1) {
        const owner = claims.get(key);
        if (!owner || owner.txId === this.id) break;
        if (guard > 50) throw new Error('fake prisma: deadlock');
        await Promise.race([owner.done, new Promise<void>((_, rej) => setTimeout(() => rej(new Error('fake prisma: lock wait timeout')), 3000))]);
      }
      claims.set(key, { txId: this.id, done: this.done });
      this.claimed.add(key);
    }
    release() {
      this.finish();
      for (const key of this.claimed) if (claims.get(key)?.txId === this.id) claims.delete(key);
      this.claimed.clear();
      this.held.forEach((r) => r());
      this.held = [];
    }
    commit() {
      for (const table of TABLES) {
        for (const [id, row] of this.writes.get(table) as Map<string, Row | null>) {
          const target = committed.get(table) as Map<string, Row>;
          if (row === null) target.delete(id);
          else target.set(id, row);
        }
      }
      state.commits += 1;
      this.release();
    }
    rollback() {
      state.rollbacks += 1;
      this.release();
    }
  }

  function fkCheck(ctx: Ctx, table: Table, r: Row) {
    if (table === 'marketingSegment') {
      if (!ctx.find('tenant', r.tenantId)) throw new Error('FK violation: MarketingSegment -> Tenant');
      // marketing_segment_guard trigger: the referenced users must belong to the tenant of the segment.
      for (const col of ['createdByUserId', 'updatedByUserId', 'deletedByUserId']) {
        if (r[col] === null) continue;
        const u = ctx.find('user', r[col]);
        if (!u || u.tenantId !== r.tenantId) throw new Error(`TRIGGER violation: MarketingSegment.${col} must belong to the tenant`);
      }
    }
    if (table === 'contactIdentity' || table === 'contactInteraction') {
      const c = ctx.find('contact', r.contactId);
      if (!c || c.tenantId !== r.tenantId) throw new Error(`FK violation: ${table} -> Contact (contactId, tenantId)`);
    }
    if (table === 'contact' && !ctx.find('tenant', r.tenantId)) throw new Error('FK violation: Contact -> Tenant');
    if (table === 'contactImport' && !ctx.find('tenant', r.tenantId)) throw new Error('FK violation: ContactImport -> Tenant');
    if (table === 'contactConfirmationRequest') {
      if (!ctx.find('tenant', r.tenantId)) throw new Error('FK violation: ContactConfirmationRequest -> Tenant');
      const c = ctx.find('contact', r.contactId);
      if (!c || c.tenantId !== r.tenantId) throw new Error('FK violation: request -> Contact (contactId, tenantId)');
      const i = ctx.find('contactIdentity', r.identityId);
      if (!i || i.contactId !== r.contactId || i.tenantId !== r.tenantId || i.type !== r.identityType) throw new Error('FK violation: request -> ContactIdentity');
      const v = ctx.find('consentTextVersion', r.textVersionId);
      if (!v || v.tenantId !== r.tenantId || v.channel !== r.channel || v.purpose !== r.purpose) throw new Error('FK violation: request -> ConsentTextVersion');
      if (r.importId !== null) {
        const imp = ctx.find('contactImport', r.importId);
        if (!imp || imp.tenantId !== r.tenantId) throw new Error('FK violation: request -> ContactImport (importId, tenantId)');
      }
    }
    if (table === 'consentTextVersion' && !ctx.find('tenant', r.tenantId)) throw new Error('FK violation: ConsentTextVersion -> Tenant');
    if (table === 'pendingConsentIntent' || table === 'googleOnboardingTicket') {
      if (!ctx.find('tenant', r.tenantId)) throw new Error(`FK violation: ${table} -> Tenant`);
    }
    if (table === 'pendingConsentIntent') {
      if (!ctx.find('user', r.userId)) throw new Error('FK violation: PendingConsentIntent -> User');
      const v = ctx.find('consentTextVersion', r.textVersionId);
      if (!v || v.tenantId !== r.tenantId || v.channel !== r.channel || v.purpose !== r.purpose) {
        throw new Error('FK violation: PendingConsentIntent -> ConsentTextVersion');
      }
    }
    if (table === 'commercialConsentEvent') {
      const c = ctx.find('contact', r.contactId);
      if (!c || c.tenantId !== r.tenantId) throw new Error('FK violation: event -> Contact (contactId, tenantId)');
      const i = ctx.find('contactIdentity', r.identityId);
      if (!i || i.contactId !== r.contactId || i.tenantId !== r.tenantId || i.type !== r.identityType) {
        throw new Error('FK violation: event -> ContactIdentity (id, contactId, tenantId, type)');
      }
      if (r.textVersionId !== null) {
        const v = ctx.find('consentTextVersion', r.textVersionId);
        if (!v || v.tenantId !== r.tenantId || v.channel !== r.channel || v.purpose !== r.purpose) {
          throw new Error('FK violation: event -> ConsentTextVersion');
        }
      }
    }
  }

  /** BEFORE INSERT trigger of the ledger (commercial_consent_event_before_insert). */
  function insertTrigger(ctx: Ctx, table: Table, r: Row) {
    if (table === 'pendingConsentIntent') {
      // pending_consent_intent_guard (INSERT): born PENDING and the user belongs to the tenant.
      if (r.status !== 'PENDING') throw new Error('TRIGGER violation: PendingConsentIntent must be created PENDING');
      const u = ctx.view('user').find((x) => x.id === r.userId);
      if (!u || u.tenantId !== r.tenantId) throw new Error('TRIGGER violation: PendingConsentIntent user does not belong to the tenant');
      return;
    }
    if (table === 'contactImport') {
      const sameTenantUser = (id: string | null, role?: string) => id === null || ctx.view('user').some((u) => u.id === id && u.tenantId === r.tenantId && (role === undefined || u.role === role));
      if (!sameTenantUser(r.createdByUserId ?? null)) throw new Error('TRIGGER violation: ContactImport.createdByUserId must belong to the tenant');
      if (!sameTenantUser(r.reviewedByUserId ?? null, 'ADMIN')) throw new Error('TRIGGER violation: ContactImport.reviewedByUserId must be an ADMIN of the tenant');
      return;
    }
    if (table === 'contactConfirmationRequest') {
      if (r.status !== 'PENDING') throw new Error('TRIGGER violation: ContactConfirmationRequest must be created PENDING');
      if (r.requestedByUserId !== null && !ctx.view('user').some((u) => u.id === r.requestedByUserId && u.tenantId === r.tenantId)) {
        throw new Error('TRIGGER violation: ContactConfirmationRequest.requestedByUserId must belong to the tenant');
      }
      if (r.origin === 'APPROVED_IMPORT') {
        const imp = ctx.view('contactImport').find((x) => x.id === r.importId && x.tenantId === r.tenantId && x.evidenceReviewStatus === 'APPROVED');
        if (!imp) throw new Error('TRIGGER violation: A confirmation request from an import needs an APPROVED evidence review');
      }
      return;
    }
    if (table !== 'commercialConsentEvent') return;
    const fail = (m: string): never => {
      throw new Error(`TRIGGER violation: ${m}`);
    };
    const sameTenantUser = (id: string | null) =>
      id === null ? true : ctx.view('user').some((u) => u.id === id && u.tenantId === r.tenantId);
    if (!sameTenantUser(r.userId ?? null)) fail('userId must belong to the tenant');
    if (!sameTenantUser(r.actorUserId ?? null)) fail('actorUserId must belong to the tenant');
    if (r.actorType === 'ADMIN') {
      const admin = r.actorUserId && ctx.view('user').find((u) => u.id === r.actorUserId && u.tenantId === r.tenantId && u.role === 'ADMIN');
      if (!admin) fail('An ADMIN actor must be an ADMIN user of the tenant');
    }
    if (r.subjectProof === 'ACCOUNT_SESSION') {
      const user =
        r.userId && r.actorUserId &&
        ctx.view('user').find((u) => u.id === r.userId && u.tenantId === r.tenantId && !['MARKETING', 'SCANNER'].includes(u.role));
      if (!user) fail('ACCOUNT_SESSION proof needs a consumer account of the tenant');
    }
    const stream = ctx
      .view('commercialConsentEvent')
      .filter((e) => e.tenantId === r.tenantId && e.contactId === r.contactId && e.channel === r.channel);
    const last = stream.reduce((m, e) => Math.max(m, e.streamSeq), 0);
    if (stream.length > 0 && r.streamSeq <= last) fail('streamSeq must be greater than the last one of the stream');
    if (r.action === 'GRANTED') {
      const inForce = stream.some(
        (s) => s.action === 'SUPPRESSED' && !stream.some((l) => l.action === 'SUPPRESSION_LIFTED' && l.streamSeq > s.streamSeq),
      );
      if (inForce) fail('GRANTED cannot be recorded while a suppression is in force');
    }
  }

  /** BEFORE UPDATE/DELETE triggers: text versions are immutable; the ledger only admits authorized anonymization. */
  function updateGuard(table: Table, before: Row, after: Row) {
    if (table === 'marketingEmailTemplateVersion') throw new Error('TRIGGER violation: MarketingEmailTemplateVersion is immutable');
    if (table === 'marketingCampaign') {
      if (after.tenantId !== before.tenantId) throw new Error('TRIGGER violation: MarketingCampaign.tenantId is immutable');
      const frozen = ['frozenContent', 'contentHash', 'frozenFilters', 'filtersHash', 'senderSnapshot', 'segmentRef', 'confirmedAt', 'confirmedByUserId'];
      if (before.status !== 'DRAFT' && after.status !== 'DRAFT' && frozen.some((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]))) {
        throw new Error('TRIGGER violation: MarketingCampaign frozen content is immutable once confirmed');
      }
      if (after.status === 'DRAFT' && before.startedAt !== null) throw new Error('TRIGGER violation: MarketingCampaign cannot return to DRAFT after it started');
    }
    if (table === 'marketingCampaignRecipient') {
      for (const k of ['campaignId', 'contactId', 'identityId', 'tenantId', 'unsubscribeTokenHash', 'identityFingerprint', 'messageKey']) {
        if (before[k] !== after[k]) throw new Error('TRIGGER violation: MarketingCampaignRecipient identity and keys are immutable');
      }
      if (before.status === 'SENT' && after.status !== 'SENT') throw new Error('TRIGGER violation: A recipient accepted by the provider cannot change status');
    }
    if (table === 'contactImport') {
      const same = (k: string) => JSON.stringify(before[k] ?? null) === JSON.stringify(after[k] ?? null);
      const immutable = ['tenantId', 'createdByUserId', 'createdByRole', 'format', 'formatVersion', 'fileSha256', 'confirmKey', 'columnMapping', 'declaredSource', 'captureBasis', 'evidenceKind', 'evidenceRef', 'evidenceDate', 'totalRows', 'startedAt', 'createdAt'];
      if (!immutable.every(same)) throw new Error('TRIGGER violation: ContactImport provenance, evidence and file digest are immutable');
      if (['APPROVED', 'REJECTED'].includes(before.evidenceReviewStatus) && !['evidenceReviewStatus', 'reviewedAt', 'reviewedByUserId', 'reviewReasonCode'].every(same)) throw new Error('TRIGGER violation: ContactImport evidence review is final');
      if (before.evidenceReviewStatus === 'NOT_REQUIRED' && after.evidenceReviewStatus !== 'NOT_REQUIRED') throw new Error('TRIGGER violation: ContactImport without evidence cannot enter a review');
      const counters = ['status', 'processedRows', 'createdCount', 'matchedCount', 'duplicateInFileCount', 'invalidCount', 'conflictCount', 'suppressedCount', 'skippedCount', 'issues'];
      if (['COMPLETED', 'PARTIAL'].includes(before.status) && !counters.every(same)) throw new Error('TRIGGER violation: A finished ContactImport is immutable');
      if (before.status === 'PROCESSING' && after.status === 'PROCESSING' && after.processedRows < before.processedRows) throw new Error('TRIGGER violation: ContactImport progress cannot go backwards');
    }
    if (table === 'contactConfirmationRequest') {
      if (before.status !== 'PENDING') throw new Error('TRIGGER violation: ContactConfirmationRequest is already resolved (immutable)');
      for (const k of ['tenantId', 'contactId', 'identityId', 'identityType', 'channel', 'purpose', 'textVersionId', 'origin', 'importId', 'requestedByUserId', 'tokenHash', 'createdAt']) {
        if (String(before[k] ?? null) !== String(after[k] ?? null)) throw new Error('TRIGGER violation: ContactConfirmationRequest keys, token hash and expiry are immutable');
      }
      if (before.expiresAt.getTime() !== after.expiresAt.getTime()) throw new Error('TRIGGER violation: ContactConfirmationRequest keys, token hash and expiry are immutable');
    }
    if (table === 'consentTextVersion') throw new Error('TRIGGER violation: ConsentTextVersion is immutable (UPDATE not allowed)');
    if (table === 'pendingConsentIntent') {
      if (before.status !== 'PENDING') throw new Error('TRIGGER violation: PendingConsentIntent is already resolved (immutable)');
      for (const k of ['tenantId', 'userId', 'channel', 'purpose', 'textVersionId', 'sourceChannel', 'createdAt', 'expiresAt']) {
        if (String(before[k]) !== String(after[k])) throw new Error('TRIGGER violation: PendingConsentIntent: only the resolution may change');
      }
    }
    if (table === 'googleOnboardingTicket') {
      if (before.consumedAt !== null) throw new Error('TRIGGER violation: GoogleOnboardingTicket is already consumed (immutable)');
      for (const k of ['tenantId', 'email', 'tokenHash', 'createdAt', 'expiresAt']) {
        if (String(before[k]) !== String(after[k])) throw new Error('TRIGGER violation: GoogleOnboardingTicket: only consumption may change');
      }
    }
    if (table !== 'commercialConsentEvent') return;
    const strip = (r: Row) => {
      const { anonymizedAt, userId, actorUserId, ...rest } = r;
      void anonymizedAt;
      void userId;
      void actorUserId;
      return JSON.stringify(rest);
    };
    const changed = (a: unknown, b: unknown) => (a ?? null) !== (b ?? null);
    if (
      strip(before) !== strip(after) ||
      (before.anonymizedAt !== null && changed(after.anonymizedAt, before.anonymizedAt)) ||
      (after.userId !== null && changed(after.userId, before.userId)) ||
      (after.actorUserId !== null && changed(after.actorUserId, before.actorUserId))
    ) {
      throw new Error('TRIGGER violation: CommercialConsentEvent is append-only (only anonymization is allowed)');
    }
  }

  function model(ctx: Ctx, table: Table) {
    const clone = (r: Row) => structuredClone(r);
    return {
      findFirst: async ({ where }: Row = {}) => {
        await jitter();
        const found = ctx.view(table).find((r) => matches(r, where));
        return found ? clone(found) : null;
      },
      findUnique: async ({ where }: Row = {}) => {
        await jitter();
        const found = ctx.view(table).find((r) => matches(r, where));
        return found ? clone(found) : null;
      },
      findMany: async ({ where, take, skip, orderBy }: Row = {}) => {
        await jitter();
        let rows = ctx.view(table).filter((r) => matches(r, where));
        const orders: Row[] = orderBy ? (Array.isArray(orderBy) ? orderBy : [orderBy]) : [];
        if (orders.length > 0) {
          const key = (x: unknown) => (x instanceof Date ? x.getTime() : x);
          rows = [...rows].sort((x, y) => {
            for (const o of orders) {
              const [f, d] = Object.entries(o)[0] as [string, string];
              const [p, q] = [key(x[f]), key(y[f])] as [any, any];
              if (p === q) continue;
              if (p == null) return 1;
              if (q == null) return -1;
              return (p < q ? -1 : 1) * (d === 'desc' ? -1 : 1);
            }
            return 0;
          });
        }
        rows = rows.slice(skip ?? 0);
        return rows.slice(0, take ?? rows.length).map(clone);
      },
      create: async ({ data }: Row) => {
        await jitter();
        if (table === 'contactInteraction' && state.failInteractionCreate) throw new Error('injected interaction failure');
        const row: Row = { ...DEFAULTS[table](), ...normalizeData(data) };
        row.id = row.id ?? `${table}-${++state.seq}`;
        row.createdAt = row.createdAt ?? new Date();
        row.updatedAt = new Date();
        fkCheck(ctx, table, row);
        checkRow(table, row);
        insertTrigger(ctx, table, row);
        await ctx.claim(table, row);
        (ctx.writes.get(table) as Map<string, Row | null>).set(row.id, row);
        return clone(row);
      },
      update: async ({ where, data }: Row) => {
        await jitter();
        const current = ctx.find(table, where.id);
        if (!current) throw new Error(`update: ${table} ${where.id} not found`);
        const next: Row = { ...current, ...normalizeData(data), updatedAt: current.updatedAt };
        updateGuard(table, current, next);
        next.updatedAt = new Date();
        fkCheck(ctx, table, next);
        checkRow(table, next);
        await ctx.claim(table, next, current.id);
        (ctx.writes.get(table) as Map<string, Row | null>).set(next.id, next);
        return clone(next);
      },
      updateMany: async ({ where, data }: Row) => {
        await jitter();
        let count = 0;
        for (const candidate of ctx.view(table).filter((r) => matches(r, where))) {
          // Like PostgreSQL: lock the row, then re-check the WHERE against the latest committed version (a concurrent winner makes this a no-op).
          await ctx.lockRow(table, candidate.id);
          const current = ctx.find(table, candidate.id);
          if (!current || !matches(current, where)) continue;
          const next: Row = { ...current, ...normalizeData(data), updatedAt: current.updatedAt };
          updateGuard(table, current, next);
          next.updatedAt = new Date();
          fkCheck(ctx, table, next);
          checkRow(table, next);
          await ctx.claim(table, next, current.id);
          (ctx.writes.get(table) as Map<string, Row | null>).set(next.id, next);
          count += 1;
        }
        return { count };
      },
      /** createMany({ data, skipDuplicates }): a unique violation skips the row when asked, else it throws like PostgreSQL. */
      createMany: async ({ data, skipDuplicates }: Row) => {
        let count = 0;
        for (const d of data as Row[]) {
          try {
            await (model(ctx, table) as Row).create({ data: d });
            count += 1;
          } catch (e) {
            if (skipDuplicates && e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue;
            throw e;
          }
        }
        return { count };
      },
      deleteMany: async ({ where }: Row = {}) => {
        if (table !== 'googleOnboardingTicket') throw new Error('fake prisma: deleteMany only for the transient ticket table');
        const rows = ctx.view(table).filter((r) => matches(r, where));
        for (const r of rows) (ctx.writes.get(table) as Map<string, Row | null>).set(r.id, null);
        return { count: rows.length };
      },
      count: async ({ where }: Row = {}) => ctx.view(table).filter((r) => matches(r, where)).length,
      delete: async () => {
        if (table === 'consentTextVersion' || table === 'commercialConsentEvent' || table === 'contactImport' || table === 'contactConfirmationRequest') {
          throw new Error(`TRIGGER violation: ${table} is append-only (DELETE not allowed)`);
        }
        throw new Error('fake prisma: delete not supported');
      },
    };
  }

  function client(ctx: Ctx) {
    const c: Row = {};
    for (const t of TABLES) c[t] = model(ctx, t);
    c.$queryRaw = async (_strings: unknown, ...values: unknown[]) => {
      await jitter();
      const key = String(values[0]);
      const previous = locks.get(key) ?? Promise.resolve();
      let release!: () => void;
      const mine = new Promise<void>((r) => (release = r));
      locks.set(key, previous.then(() => mine));
      await previous;
      ctx.held.push(release);
      return [];
    };
    return c;
  }

  const prisma: Row = {
    ...client(new Ctx()),
    $transaction: async (fn: (tx: Row) => Promise<unknown>) => {
      const ctx = new Ctx();
      try {
        const result = await fn(client(ctx));
        ctx.commit();
        return result;
      } catch (error) {
        ctx.rollback();
        throw error;
      }
    },
  };
  // Non-transactional calls autocommit.
  for (const t of TABLES) {
    for (const op of ['create', 'update', 'delete', 'updateMany', 'deleteMany', 'createMany'] as const) {
      const direct = prisma[t][op];
      prisma[t][op] = async (args: Row) => {
        const ctx = new Ctx();
        try {
          const r = await (model(ctx, t) as Row)[op](args);
          ctx.commit();
          return r;
        } catch (e) {
          ctx.rollback();
          throw e;
        } finally {
          void direct;
        }
      };
    }
  }

  const rows = (table: Table) => [...(committed.get(table) as Map<string, Row>).values()].map((r) => structuredClone(r));
  /** Seeds a committed row directly (fixtures). */
  const seed = (table: Table, data: Row) => {
    const row: Row = { ...DEFAULTS[table](), ...data };
    row.id = row.id ?? `${table}-${++state.seq}`;
    row.createdAt = row.createdAt ?? new Date();
    row.updatedAt = new Date();
    checkRow(table, row);
    (committed.get(table) as Map<string, Row>).set(row.id, row);
    return structuredClone(row);
  };
  const snapshot = () => JSON.stringify(TABLES.map((t) => rows(t)));
  return { prisma, state, rows, seed, snapshot };
}
