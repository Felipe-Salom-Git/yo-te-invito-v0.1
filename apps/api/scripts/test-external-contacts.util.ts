/**
 * M5.2-S2 — External contacts: manual capture, controlled correction, identity change, imports (validate / confirm / resume / review),
 * history, quotas, tenant isolation and the commercial objective. In-memory Prisma (NOT PostgreSQL), limiter in memory (NOT Redis),
 * no HTTP, no SMTP, no browser. Run: pnpm --filter api run test:external-contacts
 */
import { MemoryRateLimitStore } from '../src/common/rate-limit/memory-rate-limit.store';
import { RateLimiterService } from '../src/common/rate-limit/rate-limiter.service';
import { ContactsCaptureService } from '../src/modules/contacts/contacts-capture.service';
import { MarketingAudit } from '../src/modules/marketing-contacts/marketing-audit';
import { ContactImportHistoryService } from '../src/modules/marketing-external-contacts/contact-import-history.service';
import { ContactImportService } from '../src/modules/marketing-external-contacts/contact-import.service';
import { ExternalContactError } from '../src/modules/marketing-external-contacts/external-contact-errors';
import { ExternalContactLookupService } from '../src/modules/marketing-external-contacts/external-contact-lookup.service';
import type { ImportLimits } from '../src/modules/marketing-external-contacts/external-contacts.config';
import { ExternalContactsService } from '../src/modules/marketing-external-contacts/external-contacts.service';
import { ADMIN, MKT, MKT2, OTHER_ADMIN, OTHER_MKT, campaignFixture } from './marketing-campaigns-fixture.util';
import { base } from './consent-fixture.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
async function code(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return 'NO_ERROR';
  } catch (e) {
    if (e instanceof ExternalContactError) return e.code;
    const r = (e as { response?: { code?: string } }).response;
    return r?.code ? r.code : `OTHER:${(e as Error).message}`;
  }
}
let n = 0;
const sk = () => `submission-key-${String(++n).padStart(10, '0')}`;
const file = (text: string, name = 'contactos.csv') => ({ buffer: Buffer.from(text, 'utf8'), originalname: name, size: Buffer.byteLength(text) });
const MAP = { email: 0, firstName: 1, lastName: 2, phone: 3, city: 4 };
const PROV = { declaredSource: 'EVENT_REGISTRATION', captureBasis: 'NO_COMMUNICATION_BASIS' };
const EVID = { declaredSource: 'WEB_FORM', captureBasis: 'PRIOR_REQUEST_EVIDENCED', evidenceKind: 'SIGNUP_FORM_RECORD', evidenceRef: 'form-2026-03', evidenceDate: '2026-03-01' };
const opts = (o: unknown) => JSON.stringify(o);
const LIMITS: ImportLimits = { maxBytes: 2 * 1024 * 1024, maxRows: 2000, perHourPerUser: 5, tenantRowsPerDay: 10_000 };

async function build(limits: Partial<ImportLimits> = {}, store?: MemoryRateLimitStore) {
  const f = await campaignFixture();
  const prisma = f.s.db.prisma as never;
  const limiter = new RateLimiterService(store ?? new MemoryRateLimitStore());
  const audit = new MarketingAudit(prisma);
  const capture = new ContactsCaptureService(prisma);
  const lookup = new ExternalContactLookupService(prisma);
  const config = { limits: () => ({ ...LIMITS, ...limits }) } as never;
  return {
    f,
    db: f.s.db,
    capture,
    ext: new ExternalContactsService(prisma, capture, lookup, limiter, audit),
    imp: new ContactImportService(prisma, capture, lookup, limiter, audit, config),
    hist: new ContactImportHistoryService(prisma, limiter, audit),
    lookup,
  };
}
type Ctx = Awaited<ReturnType<typeof build>>;
const contactByEmail = (c: Ctx, email: string, tenantId = 't1') => {
  const id = c.db.rows('contactIdentity').find((i) => i.emailUniqueKey === email && i.tenantId === tenantId);
  return id ? c.db.rows('contact').find((x) => x.id === id.contactId) : undefined;
};
const consentEvents = (c: Ctx) => c.db.rows('commercialConsentEvent').length;

async function main() {
  // ============================================================ A. manual capture
  {
    const c = await build();
    const before = consentEvents(c);
    const r = await c.ext.createManual(MKT, { submissionKey: sk(), email: ' Nuevo@Example.COM ', firstName: 'Nora', lastName: 'Gómez', phone: '11 5555 0001', city: 'Rosario', declaredSource: 'IN_PERSON', sourceReference: 'feria-2026' });
    assert(r.outcome === 'CREATED' && r.contactId !== null, 'a manual contact is created');
    const contact = contactByEmail(c, 'nuevo@example.com');
    assert(Boolean(contact) && contact?.fullName === 'Nora Gómez' && contact?.fullNameTrust === 'CAPTURED' && contact?.city === 'Rosario', 'email is normalized, data kept with CAPTURED provenance');
    assert(contact?.birthDate === null && contact?.birthDateTrust === null, 'no birth date is collected or invented');
    const identities = c.db.rows('contactIdentity').filter((i) => i.contactId === contact?.id);
    assert(identities.length === 2 && identities.every((i) => i.verifiedAt === null), 'identities are NOT verified');
    const inter = c.db.rows('contactInteraction').find((i) => i.contactId === contact?.id);
    assert(inter?.sourceChannel === 'MARKETING_MANUAL' && inter?.kind === 'MARKETING_MANUAL_CAPTURE' && inter?.actorUserId === 'mkt', 'the interaction records channel, kind and the responsible person');
    assert(inter?.declaredSource === 'IN_PERSON' && inter?.captureBasis === 'NO_COMMUNICATION_BASIS' && inter?.evidenceKind === null, 'provenance: declared source and NO communication basis (an employee never claims the holder asked)');
    assert(inter?.sourceEntityType === 'ExternalReference' && inter?.sourceEntityId === 'feria-2026', 'the structured source reference is kept');
    assert(consentEvents(c) === before && c.db.rows('contactConfirmationRequest').length === 0, 'loading a contact creates NO consent event and NO confirmation request');
    const audit = c.db.rows('auditLog').find((l) => l.action === 'MARKETING_CONTACT_CREATED');
    assert(audit?.actorId === 'mkt' && audit?.tenantId === 't1' && !/nuevo@|Nora|Gómez|Rosario/.test(JSON.stringify(audit)), 'the audit has actor, tenant and structured data, never personal values');

    const key = sk();
    const input = { submissionKey: key, email: 'idem@example.com', declaredSource: 'OTHER' as const };
    const a = await c.ext.createManual(MKT, input);
    const b = await c.ext.createManual(MKT, input);
    assert(a.contactId === b.contactId && b.replayed === true && c.db.rows('contact').filter((x) => x.fullName === null && x.tenantId === 't1').length >= 1, 'the same submission is idempotent (replay)');
    assert(c.db.rows('auditLog').filter((l) => l.action === 'MARKETING_CONTACT_CREATED').length === 2, 'a replay does not audit twice');

    const lead = await c.ext.createManual(MKT, { submissionKey: sk(), email: 'lead@example.com', firstName: 'Lea', city: 'Córdoba', declaredSource: 'OTHER' });
    assert(lead.outcome === 'MATCHED' && lead.contactId === 'c-lead', 'an existing unverified contact is matched by email, not duplicated');
    const leadRow = c.db.rows('contact').find((x) => x.id === 'c-lead');
    assert(leadRow?.fullName === 'Ana Pérez' || leadRow?.fullName === 'Lea', 'fills only what was empty');

    const restricted = await c.ext.createManual(MKT, { submissionKey: sk(), email: 'ana@example.com', firstName: 'Intrusa', city: 'Nowhere', declaredSource: 'OTHER' });
    const ana = c.db.rows('contact').find((x) => x.id === 'c-ana');
    assert(restricted.outcome === 'MATCHED_RESTRICTED' && ana?.fullName === 'Ana Pérez' && ana?.fullNameTrust === 'ACCOUNT' && ana?.city !== 'Nowhere', 'a registered user\'s verified data is never overwritten');
    assert(restricted.ignoredFields.length > 0, 'the ignored fields are reported');

    const emailsBefore = c.db.rows('contactIdentity').length;
    assert((await code(() => c.ext.createManual(MKT, { submissionKey: sk(), email: 'not-an-email', declaredSource: 'OTHER' }))) === 'INVALID_INPUT', 'an invalid email is rejected');
    assert((await code(() => c.ext.createManual(MKT, { submissionKey: sk(), email: 'ok@example.com', phone: '12', declaredSource: 'OTHER' }))) === 'INVALID_INPUT', 'an invalid phone is rejected (never silently dropped)');
    assert(c.db.rows('contactIdentity').length === emailsBefore, 'rejected requests write nothing');

    // Suppressed / unavailable contacts are never touched.
    await c.f.s.consent.suppress(base({ contactId: 'c-lead', actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'ADMIN_DO_NOT_CONTACT' }) as never);
    const interactionsBefore = c.db.rows('contactInteraction').length;
    const sup = await c.ext.createManual(MKT, { submissionKey: sk(), email: 'lead@example.com', firstName: 'Otra', declaredSource: 'OTHER' });
    assert(sup.outcome === 'SKIPPED_SUPPRESSED' && c.db.rows('contactInteraction').length === interactionsBefore, 'a suppressed contact is not touched nor reactivated');
    c.db.seed('contact', { id: 'c-gone', tenantId: 't1', deletedAt: new Date() });
    c.db.seed('contactIdentity', { id: 'i-gone', tenantId: 't1', contactId: 'c-gone', type: 'EMAIL', valueNormalized: 'gone@example.com', emailUniqueKey: 'gone@example.com', isPrimary: true, primaryKey: 'EMAIL' });
    const gone = await c.ext.createManual(MKT, { submissionKey: sk(), email: 'gone@example.com', declaredSource: 'OTHER' });
    assert(gone.outcome === 'SKIPPED_UNAVAILABLE' && gone.contactId === null, 'a deleted contact is never reused');

    // Tenant isolation: the same address in another tenant is another contact.
    const other = await c.ext.createManual(OTHER_MKT, { submissionKey: sk(), email: 'nuevo@example.com', declaredSource: 'OTHER' });
    assert(other.outcome === 'CREATED' && other.contactId !== r.contactId, 'the same email in another tenant is a separate contact');
    assert(consentEvents(c) === before + 1, 'only the suppression above wrote to the ledger');
    assert((await code(() => c.ext.createManual(ADMIN, { submissionKey: sk(), email: 'byadmin@example.com', declaredSource: 'OTHER' }))) === 'NO_ERROR', 'ADMIN can also load a contact (matrix: contacts are not campaigns)');
  }

  // ============================================================ B. controlled correction
  {
    const c = await build();
    const created = await c.ext.createManual(MKT, { submissionKey: sk(), email: 'fix@example.com', firstName: 'Jhon', lastName: 'Smyth', city: 'Rosaro', declaredSource: 'OTHER' });
    const id = created.contactId as string;
    const k = sk();
    const fixed = await c.ext.correct(MKT, id, { submissionKey: k, firstName: 'John', lastName: 'Smith', city: 'Rosario' });
    const row = c.db.rows('contact').find((x) => x.id === id);
    assert(fixed.appliedFields.join() === 'fullName,city' && row?.fullName === 'John Smith' && row?.city === 'Rosario', 'name and city of an external contact are corrected without creating a duplicate');
    assert(c.db.rows('contact').filter((x) => x.fullName === 'John Smith').length === 1, 'no duplicate contact was created to fix a typo');
    assert((await c.ext.correct(MKT, id, { submissionKey: k, firstName: 'John', lastName: 'Smith', city: 'Rosario' })).replayed === true, 'the same correction is idempotent');
    assert((await code(() => c.ext.correct(MKT, id, { submissionKey: k, firstName: 'Other' }))) === 'INVALID_INPUT', 'reusing a key with another payload is rejected');
    assert((await code(() => c.ext.correct(MKT, id, { submissionKey: sk(), city: 'Rosario' }))) === 'NOTHING_TO_UPDATE', 'a no-op correction is reported');
    const cleared = await c.ext.correct(MKT, id, { submissionKey: sk(), city: null });
    assert(cleared.appliedFields.join() === 'city' && c.db.rows('contact').find((x) => x.id === id)?.city === null, 'a city can be cleared');
    const log = c.db.rows('auditLog').filter((l) => l.action === 'MARKETING_CONTACT_UPDATED');
    assert(log.length === 2 && !/John|Smith|Rosario/.test(JSON.stringify(log)), 'corrections are audited with field names only');
    const interaction = c.db.rows('contactInteraction').filter((i) => i.contactId === id && i.kind === 'MARKETING_CORRECTION');
    assert(interaction.length === 2 && interaction.every((i) => i.actorUserId === 'mkt'), 'the history keeps every correction (append-only)');

    assert((await code(() => c.ext.correct(MKT, 'c-ana', { submissionKey: sk(), firstName: 'X' }))) === 'CONTACT_NOT_EDITABLE', 'a registered user\'s contact cannot be edited');
    assert((await code(() => c.ext.correct(MKT, 'c-bob', { submissionKey: sk(), city: 'X' }))) === 'CONTACT_NOT_EDITABLE', 'a contact with a verified identity cannot be edited');
    c.db.seed('contact', { id: 'c-subj', tenantId: 't1', fullName: 'Dato Titular', fullNameTrust: 'SUBJECT_DECLARED', birthDate: new Date('1990-01-01T00:00:00Z'), birthDateTrust: 'SUBJECT_DECLARED' });
    c.db.seed('contactIdentity', { id: 'i-subj', tenantId: 't1', contactId: 'c-subj', type: 'EMAIL', valueNormalized: 'subj@example.com', emailUniqueKey: 'subj@example.com', isPrimary: true, primaryKey: 'EMAIL' });
    assert((await code(() => c.ext.correct(MKT, 'c-subj', { submissionKey: sk(), fullName: 'Cambiado' }))) === 'CONTACT_NOT_EDITABLE', 'data declared or confirmed by the holder is not editable');
    assert(c.db.rows('contact').find((x) => x.id === 'c-subj')?.fullName === 'Dato Titular', 'the holder\'s data is intact');
    assert((await code(() => c.ext.correct(OTHER_MKT, id, { submissionKey: sk(), city: 'X' }))) === 'CONTACT_NOT_FOUND', 'another tenant gets a uniform not-found');
    assert(c.db.rows('contact').find((x) => x.id === 'c-ana')?.birthDate !== null && c.db.rows('contact').find((x) => x.id === id)?.birthDate === null, 'the birth date is never touched by corrections');
  }

  // ============================================================ C. identity change
  {
    const c = await build();
    const created = await c.ext.createManual(MKT, { submissionKey: sk(), email: 'typo@exmple.com', phone: '11 5555 0002', declaredSource: 'OTHER' });
    const id = created.contactId as string;
    const emailIdentity = c.db.rows('contactIdentity').find((i) => i.contactId === id && i.type === 'EMAIL');
    const phoneIdentity = c.db.rows('contactIdentity').find((i) => i.contactId === id && i.type === 'PHONE');
    const v = c.f.v;
    c.db.seed('contactConfirmationRequest', {
      id: 'req-old', tenantId: 't1', contactId: id, identityId: emailIdentity?.id, purpose: 'COMMERCIAL_PROMOTIONS', textVersionId: v.id, origin: 'PUBLIC_SIGNUP',
      tokenHash: 'a'.repeat(64), activeKey: `${id}:${emailIdentity?.id}:EMAIL:COMMERCIAL_PROMOTIONS`, createdAt: new Date(), expiresAt: new Date(Date.now() + 3600_000),
    });
    const events = consentEvents(c);
    const k = sk();
    const done = await c.ext.changeIdentity(MKT, id, { submissionKey: k, identityId: emailIdentity?.id as string, newValue: ' Typo@Example.com ' });
    const ids = c.db.rows('contactIdentity').filter((i) => i.contactId === id && i.type === 'EMAIL');
    const oldI = ids.find((i) => i.id === emailIdentity?.id);
    const newI = ids.find((i) => i.id !== emailIdentity?.id);
    assert(done.identityType === 'EMAIL' && oldI?.retiredAt !== null && oldI?.emailUniqueKey === null && oldI?.valueNormalized === 'typo@exmple.com', 'the old identity is RETIRED, not edited (history kept)');
    assert(newI?.valueNormalized === 'typo@example.com' && newI?.emailUniqueKey === 'typo@example.com' && newI?.isPrimary === true && newI?.verifiedAt === null, 'the new identity is normalized, primary and unverified');
    assert(c.db.rows('contactConfirmationRequest').find((r) => r.id === 'req-old')?.status === 'INVALIDATED', 'the pending confirmation of the old address is invalidated');
    assert(consentEvents(c) === events, 'no consent is created nor moved');
    assert((await c.ext.changeIdentity(MKT, id, { submissionKey: k, identityId: emailIdentity?.id as string, newValue: 'typo@example.com' })).replayed === true, 'the same change is idempotent');
    assert((await code(() => c.ext.changeIdentity(MKT, id, { submissionKey: sk(), identityId: emailIdentity?.id as string, newValue: 'otra@example.com' }))) === 'IDENTITY_NOT_EDITABLE', 'a retired identity cannot be changed again');
    assert((await code(() => c.ext.changeIdentity(MKT, id, { submissionKey: sk(), identityId: newI?.id as string, newValue: 'lead@example.com' }))) === 'IDENTITY_IN_USE', 'an address that belongs to another contact is a conflict: contacts are never merged');
    assert((await code(() => c.ext.changeIdentity(MKT, id, { submissionKey: sk(), identityId: newI?.id as string, newValue: 'typo@example.com' }))) === 'NOTHING_TO_UPDATE', 'the same value changes nothing');
    assert((await code(() => c.ext.changeIdentity(MKT, id, { submissionKey: sk(), identityId: newI?.id as string, newValue: 'typo@exmple.com' }))) === 'IDENTITY_PREVIOUSLY_USED', 'a previously used value is not silently reactivated');
    assert((await code(() => c.ext.changeIdentity(MKT, id, { submissionKey: sk(), identityId: newI?.id as string, newValue: 'bad' }))) === 'INVALID_INPUT', 'an invalid new value is rejected');
    const ph = await c.ext.changeIdentity(MKT, id, { submissionKey: sk(), identityId: phoneIdentity?.id as string, newValue: '11 5555 0003' });
    assert(ph.identityType === 'PHONE' && c.db.rows('contactIdentity').some((i) => i.contactId === id && i.valueNormalized === '+541155550003' && i.retiredAt === null), 'a phone is changed by retiring and creating (E.164)');
    assert((await code(() => c.ext.changeIdentity(MKT, 'c-bob', { submissionKey: sk(), identityId: 'i-bob', newValue: 'bob2@example.com' }))) === 'IDENTITY_NOT_EDITABLE', 'a verified identity of a registered user cannot be changed');
    // An identity with ANY consent history (confirmed, revoked, suppressed) can never be moved: it would evade the record.
    const withHistory = await c.ext.createManual(MKT, { submissionKey: sk(), email: 'hist@example.com', declaredSource: 'OTHER' });
    const hid = c.db.rows('contactIdentity').find((i) => i.contactId === withHistory.contactId && i.type === 'EMAIL');
    c.db.seed('commercialConsentEvent', { id: 'ev-h', tenantId: 't1', contactId: withHistory.contactId, identityId: hid?.id, identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action: 'REVOKED', actorType: 'SUBJECT', sourceChannel: 'TEST_SEED', requestKey: 'seed-history-0001', payloadHash: 'a'.repeat(64), streamSeq: 1, subjectProof: null });
    assert((await code(() => c.ext.changeIdentity(MKT, withHistory.contactId as string, { submissionKey: sk(), identityId: hid?.id as string, newValue: 'escape@example.com' }))) === 'IDENTITY_NOT_EDITABLE', 'a revoked/confirmed/suppressed address cannot be swapped to evade it');
    assert((await code(() => c.ext.changeIdentity(OTHER_MKT, id, { submissionKey: sk(), identityId: newI?.id as string, newValue: 'x@example.com' }))) === 'CONTACT_NOT_FOUND', 'another tenant gets not-found');
  }

  // ============================================================ D. imports
  {
    const c = await build();
    const events = consentEvents(c);
    c.f.s.db.seed('contact', { id: 'c-sup', tenantId: 't1' });
    c.db.seed('contactIdentity', { id: 'i-sup', tenantId: 't1', contactId: 'c-sup', type: 'EMAIL', valueNormalized: 'sup@example.com', emailUniqueKey: 'sup@example.com', isPrimary: true, primaryKey: 'EMAIL' });
    await c.f.s.consent.suppress(base({ contactId: 'c-sup', actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'HARD_BOUNCE' }) as never).catch(() => c.f.s.consent.suppress(base({ contactId: 'c-sup', actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'ADMIN_DO_NOT_CONTACT' }) as never));
    const csv = [
      'email,nombre,apellido,telefono,ciudad',
      'nueva1@example.com,Nina,Uno,11 5555 1001,Rosario',
      'lead@example.com,,,,Salta',
      'ana@example.com,Otra,Persona,,',
      'bob@example.com,,,,',
      'sup@example.com,Sup,Press,,',
      'malo,Mal,Mail,,',
      'NUEVA1@example.com,Dup,Licada,,',
      'formula@example.com,"=HYPERLINK(""x"")",X,,',
      ',,,,',
    ].join('\r\n');
    const snap = () => JSON.stringify(['contact', 'contactIdentity', 'contactInteraction', 'contactImport', 'commercialConsentEvent'].map((t) => c.db.rows(t as never)));

    const headers = await c.imp.validate(MKT, file(csv), '{}');
    assert(headers.stage === 'NEEDS_MAPPING' && headers.counts === null && JSON.stringify(headers.suggestedMapping) === JSON.stringify({ email: 0, firstName: 1, lastName: 2, phone: 3, city: 4 }), 'step 1: the file is read and a column mapping is SUGGESTED (not imposed)');
    const before = snap();
    const preview = await c.imp.validate(MKT, file(csv), opts({ mapping: MAP, provenance: PROV }));
    assert(snap() === before, 'validate writes nothing to contacts, identities, interactions, imports or the ledger');
    const pc = preview.counts;
    assert(preview.stage === 'PREVIEW' && pc?.totalRows === 8, 'empty rows are not counted');
    assert(pc?.created === 1 && pc?.matched === 2 && pc?.conflict === 1 && pc?.suppressed === 1 && pc?.invalid === 2 && pc?.duplicateInFile === 1 && pc?.skipped === 0, 'the preview separates new, existing, conflicts, suppressed, invalid and duplicates');
    assert(preview.clean === false, 'a file with problems is never «clean»');
    assert(!/nueva1|lead@|ana@|bob@|sup@|Nina|HYPERLINK|Press/.test(JSON.stringify(preview.issues)), 'the preview issues carry no personal values');
    assert(c.db.rows('auditLog').some((l) => l.action === 'MARKETING_IMPORT_VALIDATED' && !/nueva1|lead@/.test(JSON.stringify(l))), 'the validation is audited without personal data');
    assert((await code(() => c.imp.validate(ADMIN, file(csv), '{}'))) === 'FORBIDDEN_ROLE', 'ADMIN cannot import (supervises only)');
    assert((await code(() => c.imp.validate(MKT, undefined, '{}'))) === 'FILE_REQUIRED', 'a file is required');
    assert((await code(() => c.imp.validate(MKT, file(csv), opts({ mapping: { email: 9 } })))) === 'MAPPING_INVALID', 'a mapping beyond the columns is rejected');
    assert((await code(() => c.imp.validate(MKT, file(csv), '{not json'))) === 'OPTIONS_INVALID', 'malformed options are rejected');
    assert((await code(() => c.imp.confirm(MKT, file(csv), opts({ mapping: MAP, provenance: { declaredSource: 'WEB_FORM', captureBasis: 'PRIOR_REQUEST_EVIDENCED' } })))) === 'EVIDENCE_REQUIRED', 'a prior-request claim without evidence is rejected');

    const contactsBefore = c.db.rows('contact').length;
    const done = await c.imp.confirm(MKT, file(csv), opts({ mapping: MAP, provenance: PROV }));
    assert(done.status === 'PARTIAL' && done.complete === false, 'an import with problems is PARTIAL, never presented as fully successful');
    assert(Object.entries(pc as object).every(([k, v]) => (done.counts as Record<string, number>)[k] === v), 'the real run reproduces the previewed counts (same rules)');
    assert(done.processedRows === 8 && done.evidenceReviewStatus === 'NOT_REQUIRED', 'every row was processed; no evidence is involved');
    assert(c.db.rows('contact').length === contactsBefore + 1, 'only the new contact was created (existing ones matched, nobody was merged)');
    const nina = contactByEmail(c, 'nueva1@example.com');
    const ninaInter = c.db.rows('contactInteraction').find((i) => i.contactId === nina?.id);
    assert(nina?.fullName === 'Nina Uno' && ninaInter?.sourceChannel === 'MARKETING_IMPORT' && ninaInter?.sourceEntityType === 'ContactImport' && ninaInter?.sourceEntityId === done.id, 'provenance of each contact points to the import that incorporated it');
    assert(ninaInter?.declaredSource === 'EVENT_REGISTRATION' && ninaInter?.captureBasis === 'NO_COMMUNICATION_BASIS', 'declared source and basis are kept per event');
    assert(c.db.rows('contactInteraction').filter((i) => i.contactId === 'c-sup').length === 0, 'a suppressed contact is not touched by the import');
    assert(c.db.rows('contact').find((x) => x.id === 'c-ana')?.fullName === 'Ana Pérez', 'a registered user\'s data is not overwritten by an import');
    assert(consentEvents(c) === events + 1, 'the import wrote NO consent event (only the suppression of the fixture)');
    assert(c.db.rows('contactConfirmationRequest').length === 0, 'an import creates no confirmation request');
    const row = c.db.rows('contactImport')[0];
    assert(row.fileSha256.length === 64 && row.confirmKey.length === 64 && !/example\.com|Nina|HYPERLINK/.test(JSON.stringify(row)), 'the import row keeps hashes and counters, never the file nor personal values ');
    assert(!/nueva1|lead@|ana@|Nina/.test(JSON.stringify(c.db.rows('auditLog'))), 'no audit record contains personal values');
    assert(done.issues?.length === 5 && done.issues.every((i) => typeof i.row === 'number' && i.code), 'row-level issues are codes and row numbers');

    const again = await c.imp.confirm(MKT, file(csv), opts({ mapping: MAP, provenance: PROV }));
    assert(again.id === done.id && c.db.rows('contactImport').length === 1 && c.db.rows('contact').length === contactsBefore + 1, 'confirming the same file with the same choices is a replay (no duplicates, no second import)');
    const changed = await c.imp.confirm(MKT, file(csv), opts({ mapping: MAP, provenance: { declaredSource: 'IN_PERSON', captureBasis: 'NO_COMMUNICATION_BASIS' } }));
    assert(changed.id !== done.id, 'the same file with another declared source is another import (the file hash alone is not the key)');
    assert(c.db.rows('contact').length === contactsBefore + 1, 'and it still does not duplicate contacts');

    // clean import → COMPLETED
    const clean = await c.imp.confirm(MKT, file('email,nombre\nlimpia1@example.com,Lu\nlimpia2@example.com,Li\n'), opts({ mapping: { email: 0, firstName: 1 }, provenance: PROV }));
    assert(clean.status === 'COMPLETED' && clean.complete === true && clean.counts.created === 2, 'a fully incorporated import is COMPLETED');

    // history and visibility
    const list = await c.hist.list(MKT2, { owner: 'all', page: 1, limit: 20 });
    assert(list.total === 3 && list.items.every((i) => !('issues' in i)), 'the team sees summaries (counts and provenance) without row-level issues');
    assert((await c.hist.get(MKT2, done.id)).issues === null, 'another MARKETING user does not see the row-level codes of someone else\'s import');
    assert(((await c.hist.get(ADMIN, done.id)).issues ?? []).length === 5 && ((await c.hist.get(MKT, done.id)).issues ?? []).length === 5, 'the owner and ADMIN do');
    assert((await c.hist.list(MKT, { owner: 'mine', page: 1, limit: 1 })).items.length === 1, 'pagination and the «mine» filter work');
    assert((await code(() => c.hist.get(OTHER_MKT, done.id))) === 'IMPORT_NOT_FOUND', 'another tenant cannot read an import');
    assert((await c.hist.list(OTHER_MKT, { owner: 'all', page: 1, limit: 20 })).total === 0, 'the history is tenant-scoped');
    const otherImport = await c.imp.confirm(OTHER_MKT, file(csv), opts({ mapping: MAP, provenance: PROV }));
    assert(otherImport.counts.created === 4 && otherImport.counts.conflict === 1 && contactByEmail(c, 'nueva1@example.com', 't2') !== undefined, 'the same file in another tenant creates that tenant\'s own contacts');
  }

  // ============================================================ E. evidence review (ADMIN)
  {
    const c = await build();
    const csv = 'email,nombre\nev1@example.com,Eva\nev2@example.com,Eve\n';
    const events = consentEvents(c);
    const imp = await c.imp.confirm(MKT, file(csv), opts({ mapping: { email: 0, firstName: 1 }, provenance: EVID }));
    assert(imp.evidenceReviewStatus === 'PENDING' && imp.evidenceKind === 'SIGNUP_FORM_RECORD' && imp.evidenceRef === 'form-2026-03' && imp.evidenceDate === '2026-03-01', 'evidence is a structured reference awaiting ADMIN review');
    const inter = c.db.rows('contactInteraction').filter((i) => i.sourceEntityId === imp.id);
    assert(inter.length === 2 && inter.every((i) => i.captureBasis === 'PRIOR_REQUEST_EVIDENCED' && i.evidenceKind === 'SIGNUP_FORM_RECORD'), 'each contact\'s provenance records the declared basis and the evidence kind');
    assert((await code(() => c.hist.review(MKT, imp.id, { decision: 'APPROVED' }))) === 'FORBIDDEN_ROLE', 'MARKETING cannot approve evidence (not even its own)');
    const approved = await c.hist.review(ADMIN, imp.id, { decision: 'APPROVED' });
    assert(approved.evidenceReviewStatus === 'APPROVED' && approved.reviewedAt !== null, 'ADMIN approves the evidence');
    assert(consentEvents(c) === events && c.db.rows('contactConfirmationRequest').length === 0, 'approving evidence is NOT consent: nothing is granted nor requested');
    assert((await code(() => c.hist.review(ADMIN, imp.id, { decision: 'REJECTED' }))) === 'IMPORT_ALREADY_REVIEWED', 'the decision is final');
    assert((await code(() => c.hist.review(OTHER_ADMIN, imp.id, { decision: 'APPROVED' }))) === 'IMPORT_NOT_FOUND', 'another tenant\'s ADMIN cannot review it');
    const plain = await c.imp.confirm(MKT, file('email\nnoev@example.com\n'), opts({ mapping: { email: 0 }, provenance: PROV }));
    assert((await code(() => c.hist.review(ADMIN, plain.id, { decision: 'APPROVED' }))) === 'IMPORT_NOT_REVIEWABLE', 'an import without evidence has nothing to review');
    const rej = await c.imp.confirm(MKT, file('email\nrej@example.com\n'), opts({ mapping: { email: 0 }, provenance: EVID }));
    const rejected = await c.hist.review(ADMIN, rej.id, { decision: 'REJECTED', reasonCode: 'NOT_VERIFIABLE' });
    assert(rejected.evidenceReviewStatus === 'REJECTED', 'ADMIN can reject the evidence');
    assert(c.db.rows('auditLog').filter((l) => l.action === 'MARKETING_IMPORT_EVIDENCE_REVIEWED').length === 2, 'reviews are audited');
  }

  // ============================================================ F. quotas, concurrency, resume
  {
    const c = await build({ perHourPerUser: 2 });
    const mk = (i: number) => file(`email\nq${i}@example.com\n`);
    await c.imp.confirm(MKT, mk(1), opts({ mapping: { email: 0 }, provenance: PROV }));
    await c.imp.confirm(MKT, mk(2), opts({ mapping: { email: 0 }, provenance: PROV }));
    assert((await code(() => c.imp.confirm(MKT, mk(3), opts({ mapping: { email: 0 }, provenance: PROV })))) === 'TOO_MANY_REQUESTS', 'the hourly import limit per user is enforced');
    assert((await code(() => c.imp.confirm(MKT, mk(1), opts({ mapping: { email: 0 }, provenance: PROV })))) === 'NO_ERROR', 'a replay is not charged against the quota');
    assert((await code(() => c.imp.confirm(MKT2, mk(3), opts({ mapping: { email: 0 }, provenance: PROV })))) === 'NO_ERROR', 'the limit is per user');

    const r = await build({ maxRows: 2, perHourPerUser: 1 });
    assert((await code(() => r.imp.confirm(MKT, file('email\na@b.com\nb@b.com\nc@b.com\n'), opts({ mapping: { email: 0 }, provenance: PROV })))) === 'ROW_LIMIT_EXCEEDED', 'the row limit is enforced');
    assert((await code(() => r.imp.confirm(MKT, file('email,x\n"abierta\n'), opts({ mapping: { email: 0 }, provenance: PROV })))) === 'FILE_MALFORMED', 'a malformed file is rejected');
    assert((await code(() => r.imp.confirm(MKT, file('email\nok@example.com\n'), opts({ mapping: { email: 0 }, provenance: PROV })))) === 'NO_ERROR', 'rejected files give the quota back');

    const t = await build({ tenantRowsPerDay: 3 });
    assert((await code(() => t.imp.confirm(MKT, file('email\na@b.com\nb@b.com\n'), opts({ mapping: { email: 0 }, provenance: PROV })))) === 'NO_ERROR', 'within the tenant ceiling');
    assert((await code(() => t.imp.confirm(MKT2, file('email\nc@b.com\nd@b.com\n'), opts({ mapping: { email: 0 }, provenance: PROV })))) === 'TOO_MANY_REQUESTS', 'the tenant cumulative ceiling is enforced across users');

    const big = await build({ maxBytes: 2048 });
    assert((await code(() => big.imp.confirm(MKT, file('email\n' + 'x'.repeat(4000)), opts({ mapping: { email: 0 }, provenance: PROV })))) === 'FILE_TOO_LARGE', 'the size limit is enforced');

    const down = await build({}, undefined);
    const noRedis = new ContactImportService(down.f.s.db.prisma as never, down.capture, down.lookup, new RateLimiterService(null), new MarketingAudit(down.f.s.db.prisma as never), { limits: () => LIMITS } as never);
    assert((await code(() => noRedis.confirm(MKT, file('email\nr@example.com\n'), opts({ mapping: { email: 0 }, provenance: PROV })))) === 'RATE_LIMITER_UNAVAILABLE', 'without a limiter the import is blocked (fail closed)');
    assert(down.db.rows('contact').filter((x) => x.tenantId === 't1').length === 3, 'and nothing was written');

    // a fresh import in progress blocks another; a stale one does not
    const p = await build();
    p.db.seed('contactImport', { id: 'busy', tenantId: 't1', createdByUserId: 'mkt2', createdByRole: 'MARKETING', format: 'CSV', fileSha256: 'b'.repeat(64), confirmKey: 'c'.repeat(64), columnMapping: {}, declaredSource: 'OTHER', captureBasis: 'NO_COMMUNICATION_BASIS', totalRows: 1, lastProgressAt: new Date() });
    assert((await code(() => p.imp.confirm(MKT, file('email\nz@example.com\n'), opts({ mapping: { email: 0 }, provenance: PROV })))) === 'IMPORT_IN_PROGRESS', 'one import at a time per tenant');
    p.db.seed('contactImport', { id: 'busy', tenantId: 't1', createdByUserId: 'mkt2', createdByRole: 'MARKETING', format: 'CSV', fileSha256: 'b'.repeat(64), confirmKey: 'c'.repeat(64), columnMapping: {}, declaredSource: 'OTHER', captureBasis: 'NO_COMMUNICATION_BASIS', totalRows: 1, lastProgressAt: new Date(Date.now() - 10 * 60_000) });
    assert((await code(() => p.imp.confirm(MKT, file('email\nz@example.com\n'), opts({ mapping: { email: 0 }, provenance: PROV })))) === 'NO_ERROR', 'an abandoned import no longer blocks the tenant');

    // interruption and resume
    const x = await build();
    const text = 'email,nombre\n' + Array.from({ length: 6 }, (_, i) => `res${i}@example.com,N${i}`).join('\n') + '\n';
    const real = x.capture.capture.bind(x.capture);
    let calls = 0;
    (x.capture as unknown as { capture: unknown }).capture = async (input: never) => {
      calls += 1;
      if (calls === 4) throw new Error('simulated crash');
      return real(input);
    };
    assert((await code(() => x.imp.confirm(MKT, file(text), opts({ mapping: { email: 0, firstName: 1 }, provenance: PROV })))).startsWith('OTHER:'), 'an unexpected failure surfaces');
    const failed = x.db.rows('contactImport')[0];
    assert(failed.status === 'FAILED' && failed.finishedAt !== null && x.db.rows('contact').filter((c2) => c2.tenantId === 't1').length === 3 + 3, 'the interrupted import is FAILED and the rows already captured are kept');
    (x.capture as unknown as { capture: unknown }).capture = real;
    const resumed = await x.imp.confirm(MKT, file(text), opts({ mapping: { email: 0, firstName: 1 }, provenance: PROV }));
    assert(resumed.id === failed.id && resumed.status === 'COMPLETED' && resumed.counts.created === 6 && x.db.rows('contactImport').length === 1, 'the same confirmation resumes the import and recomputes the exact totals');
    assert(x.db.rows('contact').filter((c2) => c2.tenantId === 't1').length === 3 + 6, 'resuming creates no duplicate contacts');

    // concurrency: two confirmations of the same import
    const y = await build();
    const same = file('email\n' + Array.from({ length: 40 }, (_, i) => `par${i}@example.com`).join('\n') + '\n');
    const results = await Promise.all([
      code(() => y.imp.confirm(MKT, same, opts({ mapping: { email: 0 }, provenance: PROV }))),
      code(() => y.imp.confirm(MKT, same, opts({ mapping: { email: 0 }, provenance: PROV }))),
    ]);
    assert(results.includes('NO_ERROR') && y.db.rows('contactImport').length === 1, 'two simultaneous confirmations produce a single import');
    assert(y.db.rows('contact').filter((c2) => c2.tenantId === 't1').length === 3 + 40, 'and no contact is duplicated');
  }

  // ============================================================ G. commercial objective (backend)
  {
    const f = await campaignFixture();
    const old = await f.campaigns.create(MKT, { name: 'Antigua' });
    assert((old as { objective: unknown }).objective === null, 'a campaign without objective stays unclassified (no retroactive classification)');
    const withObj = await f.campaigns.create(MKT, { name: 'Captación', objective: 'CAPTACION' });
    assert((withObj as { objective: unknown }).objective === 'CAPTACION', 'a campaign is created with an objective');
    const updated = await f.campaigns.update(MKT, withObj.id, { objective: 'FIDELIZACION' });
    assert((updated as { objective: unknown }).objective === 'FIDELIZACION', 'the objective can be changed on a draft');
    const cleared = await f.campaigns.update(MKT, withObj.id, { objective: null });
    assert((cleared as { objective: unknown }).objective === null, 'the objective can be cleared');
    await f.campaigns.update(MKT, withObj.id, { objective: 'PROMOCION' });
    const copy = await f.campaigns.duplicate(MKT2, withObj.id);
    assert((copy as { objective: unknown }).objective === 'PROMOCION', 'duplicating copies the objective');
    const onlyPromo = await f.campaigns.list(MKT, { objective: 'PROMOCION', owner: 'all', sort: 'createdAt', direction: 'desc', page: 1, limit: 20 } as never);
    assert(onlyPromo.items.length === 2 && onlyPromo.items.every((i: { objective: unknown }) => i.objective === 'PROMOCION'), 'the list filters by objective');
    const none = await f.campaigns.list(MKT, { objective: 'NONE', owner: 'all', sort: 'createdAt', direction: 'desc', page: 1, limit: 20 } as never);
    assert(none.items.length === 1 && (none.items[0] as { name: string }).name === 'Antigua', 'the list can show the unclassified campaigns');
  }

  console.log('\nALL EXTERNAL CONTACTS TESTS PASSED (in-memory Prisma and limiter; PostgreSQL, Redis, HTTP and browser NOT executed)');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
