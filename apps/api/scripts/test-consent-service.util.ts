/**
 * M2.1-S3 — ConsentService / ConsentTextService with an in-memory Prisma (NOT PostgreSQL).
 * Run: pnpm --filter api run test:consent-service
 * Real-database behaviour (CHECK, triggers, FKs, row locks) is NOT executed here: M2.1 integration QA.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  deriveEffectiveConsent,
  type ConsentAction,
  type ConsentEventFacts,
} from '@yo-te-invito/shared';
import { ConsentService } from '../src/modules/consent/consent.service';
import { ConsentTextService } from '../src/modules/consent/consent-text.service';
import { ConsentDomainError, hashConsentText } from '../src/modules/consent/consent.util';
import { createContactsFakePrisma } from './contacts-fake-prisma.util';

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
    return e instanceof ConsentDomainError ? e.code : `OTHER:${(e as Error).message}`;
  }
}
async function raises(fn: () => Promise<unknown>, fragment: string): Promise<boolean> {
  try {
    await fn();
    return false;
  } catch (e) {
    return (e as Error).message.includes(fragment);
  }
}

type Db = ReturnType<typeof createContactsFakePrisma>;
const VERIFIED = new Date('2026-11-01T10:00:00Z');
let n = 0;
const key = () => `req-${String(++n).padStart(8, '0')}`;

function setup(seed = 0) {
  const db = createContactsFakePrisma({ seed });
  db.seed('tenant', { id: 't1' });
  db.seed('tenant', { id: 't2' });
  const user = (id: string, role: string, tenantId = 't1', extra: Record<string, unknown> = {}) =>
    db.seed('user', { id, tenantId, role, email: `${id}@example.com`, emailVerified: VERIFIED, ...extra });
  user('admin', 'ADMIN');
  user('mkt', 'MARKETING');
  user('scan', 'SCANNER');
  user('ana', 'USER');
  user('bob', 'USER');
  user('other-admin', 'ADMIN', 't2');
  user('other-ana', 'USER', 't2');
  db.seed('marketingStaffAccount', { id: 'msa1', userId: 'mkt' });

  // Ana's contact: linked account, verified primary email. Bob's contact: same shape (another person).
  const mk = (contactId: string, userId: string | null, identityId: string, email: string, verified: boolean, tenantId = 't1') => {
    db.seed('contact', {
      id: contactId, tenantId, fullName: 'Ana Pérez', fullNameTrust: 'ACCOUNT', birthDate: new Date('1990-05-10T00:00:00Z'), birthDateTrust: 'ACCOUNT',
      ...(userId ? { linkedUserId: userId, linkedAt: VERIFIED, linkMethod: 'VERIFIED_EMAIL' } : {}),
    });
    db.seed('contactIdentity', {
      id: identityId, tenantId, contactId, type: 'EMAIL', valueNormalized: email, emailUniqueKey: email, isPrimary: true, primaryKey: 'EMAIL',
      ...(verified ? { verifiedAt: VERIFIED, verifiedVia: 'ACCOUNT_EMAIL' } : {}),
    });
  };
  mk('c-ana', 'ana', 'i-ana', 'ana@example.com', true);
  mk('c-bob', 'bob', 'i-bob', 'bob@example.com', true);
  mk('c-lead', null, 'i-lead', 'lead@example.com', false);
  mk('c-other', 'other-ana', 'i-other', 'ana@example.com', true, 't2');
  db.seed('contactIdentity', { id: 'p-ana', tenantId: 't1', contactId: 'c-ana', type: 'PHONE', valueNormalized: '+5491155550000', isPrimary: true, primaryKey: 'PHONE' });

  const consent = new ConsentService(db.prisma as never);
  const text = new ConsentTextService(db.prisma as never);
  return { db, consent, text };
}

const events = (db: Db) => db.rows('commercialConsentEvent').sort((a, b) => a.streamSeq - b.streamSeq);
const stream = (db: Db, contactId: string) => events(db).filter((e) => e.contactId === contactId && e.channel === 'EMAIL');

async function withText(s: ReturnType<typeof setup>) {
  const v1 = await s.text.register({ tenantId: 't1', channel: 'EMAIL', text: 'Acepto recibir promociones por email de Yo Te Invito.', actorUserId: 'admin' });
  return v1;
}

const req = (textVersionId: string, over: Record<string, unknown> = {}) => ({
  tenantId: 't1', contactId: 'c-ana', channel: 'EMAIL', sourceChannel: 'ACCOUNT_PROFILE', requestKey: key(), textVersionId, ...over,
});
const grant = (textVersionId: string, over: Record<string, unknown> = {}) => ({
  tenantId: 't1', contactId: 'c-ana', channel: 'EMAIL', sourceChannel: 'ACCOUNT_PROFILE', requestKey: key(), textVersionId,
  proof: 'ACCOUNT_SESSION', actorUserId: 'ana', ...over,
});
const base = (over: Record<string, unknown> = {}) => ({ tenantId: 't1', contactId: 'c-ana', channel: 'EMAIL', sourceChannel: 'ACCOUNT_PROFILE', requestKey: key(), ...over });

async function main() {
  // ============================================================ A. Pure derivation
  {
    const ev = (id: string, identityId: string, action: ConsentAction, streamSeq: number): ConsentEventFacts => ({
      id, identityId, action, streamSeq, occurredAt: new Date(2026, 0, streamSeq), subjectProof: action === 'GRANTED' ? 'ACCOUNT_SESSION' : null, textVersionId: null,
    });
    assert(deriveEffectiveConsent([], 'i1').consent === 'NOT_GRANTED', 'derive: empty stream is not granted');
    assert(deriveEffectiveConsent([ev('1', 'i1', 'REQUESTED', 1)], 'i1').pendingRequest, 'derive: a request is pending');
    assert(deriveEffectiveConsent([ev('1', 'i1', 'REQUESTED', 1)], 'i1').consent === 'NOT_GRANTED', 'derive: a pending request never grants');
    assert(deriveEffectiveConsent([ev('1', 'i1', 'REQUESTED', 1), ev('2', 'i1', 'GRANTED', 2)], 'i1').consent === 'GRANTED', 'derive: grant after request');
    assert(deriveEffectiveConsent([ev('1', 'i1', 'GRANTED', 1), ev('2', 'i1', 'REQUESTED', 2)], 'i1').consent === 'GRANTED', 'derive: a later request does not undo an existing grant');
    assert(deriveEffectiveConsent([ev('1', 'i1', 'GRANTED', 1), ev('2', 'i1', 'REVOKED', 2)], 'i1').consent === 'REVOKED', 'derive: revocation');
    assert(deriveEffectiveConsent([ev('1', 'i1', 'GRANTED', 1), ev('2', 'i1', 'REVOKED', 2), ev('3', 'i1', 'GRANTED', 3)], 'i1').consent === 'GRANTED', 'derive: explicit re-grant after a voluntary revocation');
    assert(deriveEffectiveConsent([ev('1', 'i1', 'GRANTED', 1)], 'i2').consent === 'NOT_GRANTED', 'derive: a grant of another identity does not apply');
    assert(deriveEffectiveConsent([ev('1', 'i1', 'GRANTED', 1)], null).consent === 'NOT_GRANTED', 'derive: no identity, no consent');
    const sup = [ev('1', 'i1', 'GRANTED', 1), ev('2', 'i1', 'SUPPRESSED', 2)];
    assert(deriveEffectiveConsent(sup, 'i1').suppressed && deriveEffectiveConsent(sup, 'i1').consent === 'NOT_GRANTED', 'derive: suppression in force wins over a grant');
    const lifted = [...sup, ev('3', 'i1', 'SUPPRESSION_LIFTED', 3)];
    const afterLift = deriveEffectiveConsent(lifted, 'i1');
    assert(!afterLift.suppressed && afterLift.consent === 'NOT_GRANTED' && afterLift.voidedBySuppression, 'derive: lifting a suppression does not revive an older grant');
    assert(deriveEffectiveConsent([...lifted, ev('4', 'i1', 'GRANTED', 4)], 'i1').consent === 'GRANTED', 'derive: a new explicit grant after the lift is effective');
    const supOther = [ev('1', 'i1', 'GRANTED', 1), ev('2', 'i2', 'SUPPRESSED', 2)];
    assert(deriveEffectiveConsent(supOther, 'i1').suppressed, 'derive: suppression is per contact and channel (all identities)');
    const shuffled = [ev('2', 'i1', 'REVOKED', 2), ev('1', 'i1', 'GRANTED', 1)];
    assert(deriveEffectiveConsent(shuffled, 'i1').consent === 'REVOKED', 'derive: order comes from streamSeq, not from input order');
    assert(deriveEffectiveConsent([ev('1', 'i1', 'REQUESTED', 1), ev('2', 'i1', 'REQUEST_INVALIDATED', 2)], 'i1').pendingRequest === false, 'derive: an invalidated request is no longer pending');
  }

  // ============================================================ B. Text versions
  {
    const s = setup();
    const v1 = await withText(s);
    assert(v1.version === 1 && v1.contentHash === hashConsentText('Acepto recibir promociones por email de Yo Te Invito.'), 'text v1 stored with its sha-256');
    const v2 = await s.text.register({ tenantId: 't1', channel: 'EMAIL', text: 'Nueva redacción.', actorUserId: 'admin' });
    assert(v2.version === 2 && v2.id !== v1.id, 'a new wording is a new version');
    const rows = s.db.rows('consentTextVersion');
    assert(rows.find((r) => r.id === v1.id)?.text === 'Acepto recibir promociones por email de Yo Te Invito.', 'the old text is untouched by the new version');
    assert(await code(() => s.text.register({ tenantId: 't1', channel: 'EMAIL', text: 'x', actorUserId: 'mkt' })) === 'ACTOR_NOT_ALLOWED', 'MARKETING cannot register texts');
    assert(await code(() => s.text.register({ tenantId: 't1', channel: 'EMAIL', text: 'x', actorUserId: 'ana' })) === 'ACTOR_NOT_ALLOWED', 'a consumer cannot register texts');
    assert(await code(() => s.text.register({ tenantId: 't1', channel: 'EMAIL', text: 'x', actorUserId: 'other-admin' })) === 'ACTOR_TENANT_MISMATCH', 'an ADMIN of another tenant cannot register texts');
    assert(await code(() => s.text.register({ tenantId: 't1', channel: 'EMAIL', text: '   ', actorUserId: 'admin' })) === 'INVALID_INPUT', 'an empty text is rejected');
    assert(await raises(() => (s.db.prisma as any).consentTextVersion.update({ where: { id: v1.id }, data: { text: 'otro' } }), 'immutable'), 'DB defense: UPDATE of a text version is rejected');
    assert(await raises(() => (s.db.prisma as any).consentTextVersion.delete({ where: { id: v1.id } }), 'append-only'), 'DB defense: DELETE of a text version is rejected');
    assert(await raises(() => (s.db.prisma as any).consentTextVersion.create({ data: { tenantId: 't1', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', version: 9, text: 'a', contentHash: 'f'.repeat(64) } }), 'ConsentTextVersion_content_check'), 'DB defense: a wrong hash is rejected');
    const par = await Promise.all([1, 2, 3].map((i) => s.text.register({ tenantId: 't1', channel: 'EMAIL', text: `Texto concurrente ${i}`, actorUserId: 'admin' })));
    assert(new Set(par.map((p) => p.version)).size === 3, 'concurrent registrations get distinct versions');
  }

  // ============================================================ C. Request (double opt-in contract: pending only)
  {
    const s = setup();
    const v = await withText(s);
    const r1 = await s.consent.requestConsent(req(v.id));
    assert(r1.status === 'OK' && r1.action === 'REQUESTED' && !r1.replayed, 'request creates a REQUESTED event');
    let st = await s.consent.getEffectiveState('t1', 'c-ana', 'EMAIL');
    assert(st.pendingRequest && st.consent === 'NOT_GRANTED', 'a pending request is NOT consent');
    const k = key();
    const a = await s.consent.requestConsent(req(v.id, { requestKey: k }));
    const a2 = await s.consent.requestConsent(req(v.id, { requestKey: k }));
    assert(a.status === 'OK' && a2.status === 'OK' && a2.replayed && a.eventId === a2.eventId, 'same requestKey, same request: replay without a new event');
    assert(await code(() => s.consent.requestConsent(req(v.id, { requestKey: k, contactId: 'c-bob' }))) === 'IDEMPOTENCY_CONFLICT', 'same requestKey with another request: conflict');
    const acts = stream(s.db, 'c-ana').map((e) => e.action);
    assert(acts.join(',') === 'REQUESTED,REQUEST_INVALIDATED,REQUESTED', 'a new request invalidates the previous pending one');
    assert(stream(s.db, 'c-ana').map((e) => e.streamSeq).join(',') === '1,2,3', 'streamSeq is consecutive');
    assert(await code(() => s.consent.requestConsent(req(v.id, { channel: 'WHATSAPP' }))) === 'CHANNEL_UNAVAILABLE', 'WhatsApp consent cannot be requested (no provider)');
    assert(await code(() => s.consent.requestConsent(req('nope'))) === 'TEXT_VERSION_NOT_FOUND', 'unknown text version');
    assert(await code(() => s.consent.requestConsent(req(v.id, { purpose: 'OTHER_PURPOSE' }))) === 'TEXT_VERSION_NOT_FOUND', 'a text of another purpose does not apply');
    const t2v = await s.text.register({ tenantId: 't2', channel: 'EMAIL', text: 'Texto del otro tenant', actorUserId: 'other-admin' });
    assert(await code(() => s.consent.requestConsent(req(t2v.id))) === 'TEXT_VERSION_NOT_FOUND', 'a text version of another tenant is rejected');
    assert(await code(() => s.consent.requestConsent(req(v.id, { contactId: 'c-lead' }))) === 'NO_ERROR', 'a contact without account can request (pending)');
    st = await s.consent.getEffectiveState('t1', 'c-lead', 'EMAIL');
    assert(st.pendingRequest && st.consent === 'NOT_GRANTED', 'an unverified contact stays pending, never granted');
    assert(await code(() => s.consent.requestConsent({ ...req(v.id), ip: '1.2.3.4' })) === 'INVALID_INPUT', 'no IP can be supplied');
    assert(await code(() => s.consent.requestConsent({ ...req(v.id), userAgent: 'x' })) === 'INVALID_INPUT', 'no user agent can be supplied');
    assert(await code(() => s.consent.requestConsent({ ...req(v.id), actorType: 'ADMIN' })) === 'INVALID_INPUT', 'the actor of a request cannot be chosen');
  }

  // ============================================================ D. Grant: only the holder, with proof
  {
    const s = setup();
    const v = await withText(s);
    assert(await code(() => s.consent.grantConsent(grant(v.id, { proof: 'DOUBLE_OPT_IN' }))) === 'PROOF_NOT_SUPPORTED', 'DOUBLE_OPT_IN grant is rejected until the confirmation flow exists');
    assert(await code(() => s.consent.grantConsent(grant(v.id, { actorUserId: null }))) === 'SUBJECT_PROOF_REQUIRED', 'a grant needs the authenticated account');
    assert(await code(() => s.consent.grantConsent(grant(v.id, { actorUserId: 'admin' }))) === 'ACTOR_NOT_ALLOWED', 'ADMIN cannot grant on behalf of a contact');
    assert(await code(() => s.consent.grantConsent(grant(v.id, { actorUserId: 'mkt' }))) === 'ACTOR_NOT_ALLOWED', 'MARKETING cannot grant');
    assert(await code(() => s.consent.grantConsent(grant(v.id, { actorUserId: 'scan' }))) === 'ACTOR_NOT_ALLOWED', 'SCANNER cannot grant');
    assert(await code(() => s.consent.grantConsent(grant(v.id, { actorUserId: 'bob' }))) === 'ACTOR_NOT_ALLOWED', 'another account cannot grant for Ana\'s contact');
    assert(await code(() => s.consent.grantConsent(grant(v.id, { actorUserId: 'other-ana' }))) === 'ACTOR_TENANT_MISMATCH', 'an account of another tenant cannot grant');
    assert(await code(() => s.consent.grantConsent(grant(v.id, { contactId: 'c-lead', actorUserId: 'ana' }))) === 'ACTOR_NOT_ALLOWED', 'an unlinked contact cannot be granted through an account');
    s.db.seed('contact', { id: 'c-unv', tenantId: 't1', linkedUserId: 'bob2', linkedAt: VERIFIED, linkMethod: 'VERIFIED_EMAIL' });
    s.db.seed('user', { id: 'bob2', tenantId: 't1', role: 'USER', email: 'bob2@example.com', emailVerified: VERIFIED });
    s.db.seed('contactIdentity', { id: 'i-unv', tenantId: 't1', contactId: 'c-unv', type: 'EMAIL', valueNormalized: 'bob2@example.com', emailUniqueKey: 'bob2@example.com', isPrimary: true, primaryKey: 'EMAIL' });
    assert(await code(() => s.consent.grantConsent(grant(v.id, { contactId: 'c-unv', actorUserId: 'bob2' }))) === 'IDENTITY_NOT_VERIFIED', 'an unverified identity cannot be granted');
    // A staff-role account that (wrongly) holds a verified linked contact still cannot grant: the role itself is excluded.
    s.db.seed('user', { id: 'mkt2', tenantId: 't1', role: 'MARKETING', email: 'mkt2@example.com', emailVerified: VERIFIED });
    s.db.seed('contact', { id: 'c-mkt2', tenantId: 't1', linkedUserId: 'mkt2', linkedAt: VERIFIED, linkMethod: 'VERIFIED_EMAIL' });
    s.db.seed('contactIdentity', { id: 'i-mkt2', tenantId: 't1', contactId: 'c-mkt2', type: 'EMAIL', valueNormalized: 'mkt2@example.com', emailUniqueKey: 'mkt2@example.com', isPrimary: true, primaryKey: 'EMAIL', verifiedAt: VERIFIED, verifiedVia: 'ACCOUNT_EMAIL' });
    assert(await code(() => s.consent.grantConsent(grant(v.id, { contactId: 'c-mkt2', actorUserId: 'mkt2' }))) === 'ACTOR_NOT_ALLOWED', 'a MARKETING-role account cannot grant even if it holds a linked contact');
    s.db.seed('user', { id: 'sc2', tenantId: 't1', role: 'SCANNER', email: 'sc2@example.com', emailVerified: VERIFIED });
    s.db.seed('contact', { id: 'c-sc2', tenantId: 't1', linkedUserId: 'sc2', linkedAt: VERIFIED, linkMethod: 'VERIFIED_EMAIL' });
    s.db.seed('contactIdentity', { id: 'i-sc2', tenantId: 't1', contactId: 'c-sc2', type: 'EMAIL', valueNormalized: 'sc2@example.com', emailUniqueKey: 'sc2@example.com', isPrimary: true, primaryKey: 'EMAIL', verifiedAt: VERIFIED, verifiedVia: 'ACCOUNT_EMAIL' });
    assert(await code(() => s.consent.grantConsent(grant(v.id, { contactId: 'c-sc2', actorUserId: 'sc2' }))) === 'ACTOR_NOT_ALLOWED', 'a SCANNER-role account cannot grant even if it holds a linked contact');
    assert(await code(() => s.consent.grantConsent(grant(v.id, { channel: 'WHATSAPP' }))) === 'CHANNEL_UNAVAILABLE', 'WhatsApp cannot be granted');
    assert(events(s.db).length === 0, 'no rejected attempt left an event behind');

    const g = await s.consent.grantConsent(grant(v.id));
    assert(g.status === 'OK' && g.action === 'GRANTED', 'the holder grants with an account session');
    const row = events(s.db)[0];
    assert(row.actorType === 'SUBJECT' && row.subjectProof === 'ACCOUNT_SESSION' && row.userId === 'ana' && row.actorUserId === 'ana' && row.textVersionId === v.id && row.identityId === 'i-ana' && row.purpose === 'COMMERCIAL_PROMOTIONS', 'the event carries the minimum evidence');
    const evidenceKeys = Object.keys(row);
    assert(!evidenceKeys.some((k) => /ip|agent|token|email|phone|payload$/i.test(k) && k !== 'payloadHash'), 'the event has no IP, user agent, token, email or phone fields');
    let st = await s.consent.getEffectiveState('t1', 'c-ana', 'EMAIL');
    assert(st.consent === 'GRANTED' && st.grantEvent?.subjectProof === 'ACCOUNT_SESSION' && st.identityId === 'i-ana', 'effective state is GRANTED with its evidence');
    const again = await s.consent.grantConsent(grant(v.id));
    assert(again.status === 'NOOP' && events(s.db).length === 1, 'granting the same text again is a no-op');
    const v2 = await s.text.register({ tenantId: 't1', channel: 'EMAIL', text: 'Texto actualizado.', actorUserId: 'admin' });
    assert((await s.consent.grantConsent(grant(v2.id))).status === 'OK' && events(s.db).length === 2, 'accepting a new text version is recorded');
    assert(events(s.db)[0].textVersionId === v.id, 'the first grant still points to the text that was accepted');
    // DB-level defenses (even if a bug in the service allowed it)
    const raw = (s.db.prisma as any).commercialConsentEvent;
    const hash = 'a'.repeat(64);
    const baseRow = { tenantId: 't1', contactId: 'c-bob', identityId: 'i-bob', identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', sourceChannel: 'FORGED', payloadHash: hash, streamSeq: 1 };
    assert(await raises(() => raw.create({ data: { ...baseRow, requestKey: key(), action: 'GRANTED', actorType: 'ADMIN', actorUserId: 'admin', subjectProof: 'ACCOUNT_SESSION', textVersionId: v.id } }), 'actor_rules_check'), 'DB defense: ADMIN cannot grant');
    assert(await raises(() => raw.create({ data: { ...baseRow, requestKey: key(), action: 'GRANTED', actorType: 'SYSTEM', subjectProof: 'ACCOUNT_SESSION', textVersionId: v.id } }), 'actor_rules_check'), 'DB defense: SYSTEM cannot grant');
    assert(await raises(() => raw.create({ data: { ...baseRow, requestKey: key(), action: 'GRANTED', actorType: 'SUBJECT', subjectProof: null, textVersionId: v.id } }), 'actor_rules_check'), 'DB defense: a grant without proof is rejected');
    assert(await raises(() => raw.create({ data: { ...baseRow, requestKey: key(), action: 'GRANTED', actorType: 'SUBJECT', subjectProof: 'ACCOUNT_SESSION', userId: 'mkt', actorUserId: 'mkt', textVersionId: v.id } }), 'consumer account'), 'DB defense: a MARKETING account cannot be the proof');
    assert(await raises(() => raw.create({ data: { ...baseRow, requestKey: key(), action: 'GRANTED', actorType: 'SUBJECT', subjectProof: 'ACCOUNT_SESSION', userId: 'other-ana', actorUserId: 'other-ana', textVersionId: v.id } }), 'belong to the tenant'), 'DB defense: a user of another tenant is rejected');
    assert(await raises(() => raw.create({ data: { ...baseRow, contactId: 'c-bob', identityId: 'i-ana', requestKey: key(), action: 'REVOKED', actorType: 'SUBJECT' } }), 'FK violation'), 'DB defense: the identity of ANOTHER contact is rejected');
    assert(await raises(() => raw.create({ data: { ...baseRow, requestKey: key(), identityType: 'PHONE', action: 'REVOKED', actorType: 'SUBJECT' } }), 'violation'), 'DB defense: channel and identity type must agree');
    assert(await raises(() => raw.create({ data: { ...baseRow, contactId: 'c-other', identityId: 'i-other', requestKey: key(), action: 'REVOKED', actorType: 'SUBJECT' } }), 'FK violation'), 'DB defense: a contact of another tenant is rejected');
    assert(await raises(() => raw.create({ data: { ...baseRow, requestKey: key(), action: 'REVOKED', actorType: 'SUBJECT', ip: '1.1.1.1' } }), 'ip').then((r) => !r), 'the ledger row shape ignores unknown evidence (no ip column modelled)');
    st = await s.consent.getEffectiveState('t1', 'c-ana', 'EMAIL');
    assert(st.consent === 'GRANTED', 'the forged attempts left the state untouched');
  }

  // ============================================================ E. Revocation (voluntary)
  {
    const s = setup();
    const v = await withText(s);
    assert(await code(() => s.consent.revokeConsent(base({ actorType: 'SUBJECT' }))) === 'NOTHING_TO_REVOKE', 'nothing to revoke without consent or request');
    await s.consent.grantConsent(grant(v.id));
    assert(await code(() => s.consent.revokeConsent(base({ actorType: 'ADMIN', actorUserId: 'mkt' }))) === 'ACTOR_NOT_ALLOWED', 'MARKETING cannot revoke');
    assert(await code(() => s.consent.revokeConsent(base({ actorType: 'ADMIN', actorUserId: null }))) === 'ACTOR_NOT_ALLOWED', 'an ADMIN revocation needs the admin user');
    assert(await code(() => s.consent.revokeConsent(base({ actorType: 'SUBJECT', actorUserId: 'bob' }))) === 'ACTOR_NOT_ALLOWED', 'another account cannot revoke');
    assert(await code(() => s.consent.revokeConsent(base({ actorType: 'SYSTEM' }))) === 'INVALID_INPUT', 'SYSTEM cannot revoke');
    const r = await s.consent.revokeConsent(base({ actorType: 'SUBJECT', actorUserId: 'ana' }));
    assert(r.status === 'OK' && r.action === 'REVOKED', 'the holder revokes');
    let st = await s.consent.getEffectiveState('t1', 'c-ana', 'EMAIL');
    assert(st.consent === 'REVOKED' && !st.suppressed, 'revocation is not a suppression');
    assert((await s.consent.revokeConsent(base({ actorType: 'SUBJECT' }))).status === 'NOOP', 'revoking twice is a no-op');
    assert((await s.consent.grantConsent(grant(v.id))).status === 'OK', 'a voluntary revocation can be followed by a new explicit grant');
    st = await s.consent.getEffectiveState('t1', 'c-ana', 'EMAIL');
    assert(st.consent === 'GRANTED', 'consent is effective again after the explicit re-grant');
    const rr = await s.consent.revokeConsent(base({ actorType: 'ADMIN', actorUserId: 'admin' }));
    assert(rr.status === 'OK' && stream(s.db, 'c-ana').at(-1)?.actorType === 'ADMIN', 'an ADMIN may record a revocation (never a grant)');
    // pending request can be withdrawn
    await s.consent.requestConsent(req(v.id, { contactId: 'c-lead' }));
    assert((await s.consent.revokeConsent(base({ contactId: 'c-lead', actorType: 'SUBJECT' }))).status === 'OK', 'a pending request can be withdrawn');
    assert(!(await s.consent.getEffectiveState('t1', 'c-lead', 'EMAIL')).pendingRequest, 'the withdrawn request is no longer pending');
  }

  // ============================================================ F. Suppression and lifting
  {
    const s = setup();
    const v = await withText(s);
    await s.consent.grantConsent(grant(v.id));
    assert(await code(() => s.consent.suppress(base({ actorType: 'ADMIN', actorUserId: 'mkt', reasonCode: 'ADMIN_DO_NOT_CONTACT' }))) === 'ACTOR_NOT_ALLOWED', 'MARKETING cannot suppress');
    assert(await code(() => s.consent.suppress(base({ actorType: 'MARKETING', reasonCode: 'ADMIN_DO_NOT_CONTACT' }))) === 'INVALID_INPUT', 'MARKETING is not an actor type');
    assert(await code(() => s.consent.suppress(base({ actorType: 'SYSTEM', actorUserId: 'admin', reasonCode: 'HARD_BOUNCE' }))) === 'ACTOR_NOT_ALLOWED', 'SYSTEM carries no user');
    assert(await code(() => s.consent.suppress(base({ actorType: 'SUBJECT', actorUserId: 'ana', reasonCode: 'HARD_BOUNCE' }))) === 'ACTOR_NOT_ALLOWED', 'a holder cannot file operational suppressions');
    assert(await code(() => s.consent.suppress(base({ actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'free text' }))) === 'INVALID_INPUT', 'the reason is a structured code');
    const sp = await s.consent.suppress(base({ actorType: 'SYSTEM', reasonCode: 'HARD_BOUNCE' }));
    assert(sp.status === 'OK' && sp.action === 'SUPPRESSED', 'the system suppresses after a hard bounce');
    assert((await s.consent.suppress(base({ actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'ADMIN_DO_NOT_CONTACT' }))).status === 'NOOP', 'suppressing twice is a no-op');
    let st = await s.consent.getEffectiveState('t1', 'c-ana', 'EMAIL');
    assert(st.suppressed && st.consent === 'NOT_GRANTED', 'a suppression in force voids the effective consent');
    assert(await code(() => s.consent.grantConsent(grant(v.id))) === 'SUPPRESSED', 'a new grant does NOT lift a suppression');
    assert(await code(() => s.consent.requestConsent(req(v.id))) === 'SUPPRESSED', 'a new commercial interaction does not reopen a suppressed contact');
    assert(await code(() => s.consent.liftSuppression(base({ actorUserId: 'mkt', reasonCode: 'SUPPRESSION_ERROR' }))) === 'ACTOR_NOT_ALLOWED', 'MARKETING cannot lift a suppression');
    assert(await code(() => s.consent.liftSuppression(base({ actorUserId: 'ana', reasonCode: 'SUPPRESSION_ERROR' }))) === 'ACTOR_NOT_ALLOWED', 'the holder cannot lift an administrative suppression');
    assert(await code(() => s.consent.liftSuppression(base({ actorUserId: 'other-admin', reasonCode: 'SUPPRESSION_ERROR' }))) === 'ACTOR_TENANT_MISMATCH', 'an ADMIN of another tenant cannot lift it');
    assert(await code(() => s.consent.liftSuppression(base({ actorUserId: 'admin', reasonCode: 'whatever' }))) === 'INVALID_INPUT', 'the lift reason is a structured code');
    const lift = await s.consent.liftSuppression(base({ actorUserId: 'admin', reasonCode: 'SUPPRESSION_ERROR' }));
    assert(lift.status === 'OK' && lift.action === 'SUPPRESSION_LIFTED', 'an ADMIN lifts the suppression');
    st = await s.consent.getEffectiveState('t1', 'c-ana', 'EMAIL');
    assert(!st.suppressed && st.consent === 'NOT_GRANTED' && st.voidedBySuppression, 'lifting grants NOTHING: the old grant stays void');
    assert(await code(() => s.consent.liftSuppression(base({ actorUserId: 'admin', reasonCode: 'SUPPRESSION_ERROR' }))) === 'NO_SUPPRESSION_TO_LIFT', 'nothing to lift once lifted');
    assert((await s.consent.grantConsent(grant(v.id))).status === 'OK', 'a new explicit grant is needed after the lift');
    assert((await s.consent.getEffectiveState('t1', 'c-ana', 'EMAIL')).consent === 'GRANTED', 'consent is effective only after that new grant');
    // DB defense: GRANTED while suppressed
    await s.consent.suppress(base({ actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'LEGAL_REQUEST' }));
    const last = stream(s.db, 'c-ana').at(-1)?.streamSeq ?? 0;
    assert(await raises(() => (s.db.prisma as any).commercialConsentEvent.create({ data: { tenantId: 't1', contactId: 'c-ana', identityId: 'i-ana', identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action: 'GRANTED', actorType: 'SUBJECT', subjectProof: 'ACCOUNT_SESSION', userId: 'ana', actorUserId: 'ana', textVersionId: v.id, sourceChannel: 'FORGED', requestKey: key(), payloadHash: 'b'.repeat(64), streamSeq: last + 1 } }), 'suppression is in force'), 'DB defense: GRANTED cannot be inserted under a suppression');
    assert(await raises(() => (s.db.prisma as any).commercialConsentEvent.create({ data: { tenantId: 't1', contactId: 'c-ana', identityId: 'i-ana', identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action: 'SUPPRESSION_LIFTED', actorType: 'SUBJECT', reasonCode: 'SUPPRESSION_ERROR', sourceChannel: 'FORGED', requestKey: key(), payloadHash: 'b'.repeat(64), streamSeq: last + 1 } }), 'actor_rules_check'), 'DB defense: only ADMIN can lift');
    assert(await raises(() => (s.db.prisma as any).commercialConsentEvent.create({ data: { tenantId: 't1', contactId: 'c-ana', identityId: 'i-ana', identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action: 'SUPPRESSION_LIFTED', actorType: 'ADMIN', actorUserId: 'mkt', reasonCode: 'SUPPRESSION_ERROR', sourceChannel: 'FORGED', requestKey: key(), payloadHash: 'b'.repeat(64), streamSeq: last + 1 } }), 'ADMIN user'), 'DB defense: a MARKETING user cannot pose as ADMIN');
    assert(await raises(() => (s.db.prisma as any).commercialConsentEvent.create({ data: { tenantId: 't1', contactId: 'c-ana', identityId: 'i-ana', identityType: 'EMAIL', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', action: 'REVOKED', actorType: 'SUBJECT', sourceChannel: 'FORGED', requestKey: key(), payloadHash: 'b'.repeat(64), streamSeq: 1 } }), 'greater than the last'), 'DB defense: streamSeq only grows');
    // suppression is per contact and channel, revocation is not
    s.db.seed('contactIdentity', { id: 'i-ana-2', tenantId: 't1', contactId: 'c-ana', type: 'EMAIL', valueNormalized: 'ana2@example.com', emailUniqueKey: 'ana2@example.com', retiredAt: null, verifiedAt: VERIFIED, verifiedVia: 'ACCOUNT_EMAIL' });
    assert((await s.consent.getEffectiveState('t1', 'c-ana', 'EMAIL', 'i-ana-2')).suppressed, 'a suppression covers every identity of the contact on that channel');
  }

  // ============================================================ G. Isolation and unavailable contacts
  {
    const s = setup();
    const v = await withText(s);
    assert(await code(() => s.consent.requestConsent(req(v.id, { tenantId: 't2' }))) === 'CONTACT_NOT_FOUND', 'a contact of tenant t1 is invisible from t2');
    assert(await code(() => s.consent.requestConsent(req(v.id, { tenantId: 'nope' }))) === 'TENANT_NOT_FOUND', 'unknown tenant');
    assert(await code(() => s.consent.requestConsent(req(v.id, { identityId: 'i-bob' }))) === 'IDENTITY_NOT_FOUND', 'the identity of another contact is rejected');
    assert(await code(() => s.consent.requestConsent(req(v.id, { identityId: 'p-ana' }))) === 'IDENTITY_NOT_FOUND', 'a phone identity does not serve the EMAIL channel');
    const cross = await s.consent.getEffectiveState('t2', 'c-ana', 'EMAIL');
    assert(cross.consent === 'NOT_GRANTED' && cross.identityId === null && !cross.pendingRequest, 'reading with another tenant reveals nothing');
    await s.consent.grantConsent(grant(v.id));
    const cross2 = await s.consent.getEffectiveState('t2', 'c-ana', 'EMAIL', 'i-ana');
    assert(cross2.consent === 'NOT_GRANTED', 'an identity of t1 does not resolve in t2');
    await (s.db.prisma as any).contact.update({ where: { id: 'c-bob' }, data: { deletedAt: new Date() } });
    assert(await code(() => s.consent.requestConsent(req(v.id, { contactId: 'c-bob' }))) === 'CONTACT_UNAVAILABLE', 'a deleted contact is unavailable');
    s.db.seed('contact', { id: 'c-anon', tenantId: 't1', anonymizedAt: new Date() });
    assert(await code(() => s.consent.suppress(base({ contactId: 'c-anon', actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'LEGAL_REQUEST' }))) === 'CONTACT_UNAVAILABLE', 'an anonymized contact is unavailable');
  }

  // ============================================================ H. Append-only, anonymization-ready
  {
    const s = setup();
    const v = await withText(s);
    await s.consent.grantConsent(grant(v.id));
    const id = events(s.db)[0].id;
    const raw = (s.db.prisma as any).commercialConsentEvent;
    assert(await raises(() => raw.update({ where: { id }, data: { action: 'REVOKED' } }), 'append-only'), 'UPDATE of the action is rejected');
    assert(await raises(() => raw.update({ where: { id }, data: { textVersionId: null } }), 'append-only'), 'UPDATE of the text version is rejected');
    assert(await raises(() => raw.update({ where: { id }, data: { userId: 'bob' } }), 'append-only'), 'a person reference cannot be re-pointed');
    assert(await raises(() => raw.delete({ where: { id } }), 'append-only'), 'DELETE is rejected');
    assert(await raises(() => raw.update({ where: { id }, data: { anonymizedAt: new Date() } }), 'actor_rules_check'), 'anonymizing without removing person references violates the CHECK');
    await raw.update({ where: { id }, data: { anonymizedAt: new Date(), userId: null, actorUserId: null } });
    const anon = events(s.db)[0];
    assert(anon.anonymizedAt !== null && anon.userId === null && anon.actorUserId === null, 'authorized anonymization is possible (removes person references only)');
    assert(anon.action === 'GRANTED' && anon.textVersionId === v.id, 'anonymization keeps the non-personal history');
    assert(await raises(() => raw.update({ where: { id }, data: { anonymizedAt: null } }), 'append-only'), 'an anonymization cannot be undone');
    assert((await s.consent.getEffectiveState('t1', 'c-ana', 'EMAIL')).consent === 'GRANTED', 'the anonymized event keeps its effect on the state');
  }

  // ============================================================ I. Concurrency (seeded interleavings)
  {
    let checked = 0;
    for (let seed = 1; seed <= 25; seed += 1) {
      const s = setup(seed);
      const v = await withText(s);
      const results = await Promise.allSettled([
        s.consent.grantConsent(grant(v.id)),
        s.consent.grantConsent(grant(v.id)),
        s.consent.suppress(base({ actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'ADMIN_DO_NOT_CONTACT' })),
        s.consent.requestConsent(req(v.id)),
      ]);
      const unexpected = results.filter((r) => r.status === 'rejected' && !(r.reason instanceof ConsentDomainError));
      const ev = stream(s.db, 'c-ana');
      const seqs = ev.map((e) => e.streamSeq);
      const consecutive = seqs.every((q, i) => q === i + 1);
      const grantAfterSuppression = ev.some((g) => g.action === 'GRANTED' && ev.some((x) => x.action === 'SUPPRESSED' && x.streamSeq < g.streamSeq));
      const grants = ev.filter((e) => e.action === 'GRANTED').length;
      const st = deriveEffectiveConsent(ev as unknown as ConsentEventFacts[], 'i-ana');
      const coherent = ev.some((e) => e.action === 'SUPPRESSED') ? st.consent !== 'GRANTED' : true;
      if (unexpected.length === 0 && consecutive && !grantAfterSuppression && grants <= 1 && coherent) checked += 1;
      else {
        console.error('seed', seed, { unexpected, seqs, grantAfterSuppression, grants, coherent, actions: ev.map((e) => e.action) });
      }
    }
    assert(checked === 25, 'concurrency: 25 interleavings keep a consecutive stream, one grant at most and no grant under a suppression');
    const s = setup(7);
    const v = await withText(s);
    const k = key();
    const same = await Promise.all([1, 2, 3, 4].map(() => s.consent.requestConsent(req(v.id, { requestKey: k }))));
    assert(same.every((r) => r.status === 'OK') && new Set(same.map((r) => (r as { eventId: string }).eventId)).size === 1 && stream(s.db, 'c-ana').length === 1, 'concurrency: the same requestKey in parallel yields exactly one event');
    const parallel = await Promise.all([1, 2, 3, 4, 5, 6].map(() => s.consent.requestConsent(req(v.id, { contactId: 'c-lead' }))));
    const seqs = stream(s.db, 'c-lead').map((e) => e.streamSeq);
    assert(parallel.length === 6 && seqs.every((q, i) => q === i + 1) && new Set(seqs).size === seqs.length, 'concurrency: parallel requests keep a deterministic, gap-free order');
    assert(stream(s.db, 'c-lead').filter((e) => e.action === 'REQUESTED').length === 6 && stream(s.db, 'c-lead').filter((e) => e.action === 'REQUEST_INVALIDATED').length === 5, 'concurrency: only the last request stays pending');
  }

  // ============================================================ J. Atomicity and static guarantees
  {
    const s = setup();
    const v = await withText(s);
    const before = s.db.snapshot();
    assert(await code(() => s.consent.grantConsent(grant(v.id, { actorUserId: 'bob' }))) !== 'NO_ERROR' && s.db.snapshot() === before, 'a rejected operation changes nothing');
    const src = (f: string) => readFileSync(join(__dirname, '..', 'src', 'modules', 'consent', f), 'utf8');
    const service = src('consent.service.ts') + src('consent-text.service.ts');
    assert(!/@(Controller|Get|Post|Patch|Put|Delete)\(/.test(service), 'no controller or route decorators (internal services)');
    assert(!/ipAddress|userAgent|ip_?hash|\bheaders\b|req\.ip|socket/i.test(service), 'the services never touch IP, user agent or request headers');
    assert(!/userMarketingPreference|adminCampaign/i.test(service), 'the consent services do not read or write UserMarketingPreference or campaigns');
    assert(!/deleteMany|\.delete\(|\.upsert\(/.test(service), 'the services never delete or upsert ledger rows');
    assert(!/commercialConsentEvent\.update/.test(service), 'the services never update ledger rows');
    // No existing flow consumes the consent services in M2.1
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
    });
    const consumers = walk(join(__dirname, '..', 'src')).filter((p) => !p.includes(`${join('modules', 'consent')}`) && /modules[\\/]consent|ConsentService|ConsentModule/.test(readFileSync(p, 'utf8')));
    assert(consumers.length === 0, 'no existing module imports the consent services (D-MKT-24)');
    const appModule = readFileSync(join(__dirname, '..', 'src', 'app.module.ts'), 'utf8');
    assert(!/Consent/.test(appModule), 'ConsentModule is not registered in AppModule');
  }

  console.log('\nALL CONSENT SERVICE TESTS PASSED (in-memory Prisma; PostgreSQL NOT executed)');
}

main().catch((e) => {
  console.error('FAIL (unexpected):', e);
  process.exit(1);
});
