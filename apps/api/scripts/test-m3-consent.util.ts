/**
 * M3-S4 — Consent intents, confirmation, reconfirmation, revocation, opt-out compatibility, ADMIN text management, audit and
 * "Completá tu perfil", with an in-memory Prisma (NOT PostgreSQL).
 * Run: pnpm --filter api run test:m3-consent
 * Real-database behaviour (row locks, triggers, CHECKs) is NOT executed here: M3 integration QA (NO EJECUTADO).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ContactsLinkService } from '../src/modules/contacts/contacts-link.service';
import { ConsentOptOutService } from '../src/modules/consent/consent-opt-out.service';
import { ConsentTextService } from '../src/modules/consent/consent-text.service';
import { ConsentService } from '../src/modules/consent/consent.service';
import { ConsentDomainError } from '../src/modules/consent/consent.util';
import { MarketingPreferencesService } from '../src/modules/marketing-preferences/marketing-preferences.service';
import { ConsumerConsentService } from '../src/modules/consumer-profile/consumer-consent.service';
import { ConsumerContactSyncService } from '../src/modules/consumer-profile/consumer-contact-sync.service';
import { ConsumerContextService } from '../src/modules/consumer-profile/consumer-context.service';
import { recordRegistrationIntent } from '../src/modules/consumer-profile/consent-intent.util';
import { ProfileCompletionService } from '../src/modules/consumer-profile/profile-completion.service';
import { createContactsFakePrisma } from './contacts-fake-prisma.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
async function codeOf(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return 'NO_ERROR';
  } catch (e) {
    if (e instanceof ConsentDomainError) return e.code;
    const r = (e as { getResponse?: () => unknown }).getResponse?.();
    return (r && typeof r === 'object' ? (r as { code?: string }).code : undefined) ?? (e as Error).message;
  }
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const VERIFIED = new Date('2026-11-01T10:00:00Z');
const T1 = 't1';
const TEXT_1 = 'Acepto recibir por correo electrónico novedades, promociones, descuentos y recomendaciones de Yo Te Invito.';
const TEXT_2 = 'Acepto recibir por correo electrónico las novedades de Yo Te Invito (versión 2).';
const claim = (id: string, tenantId = T1) => ({ id, tenantId });
const TOKEN = 'a'.repeat(64);

/** Proxy of the fake prisma whose transactions fail at a given model/operation (to prove atomic rollbacks). */
function failing(db: ReturnType<typeof createContactsFakePrisma>, model: string, op: string) {
  return {
    ...db.prisma,
    $transaction: (fn: (tx: Record<string, unknown>) => Promise<unknown>) =>
      (db.prisma as { $transaction: (f: unknown) => Promise<unknown> }).$transaction((tx: Record<string, unknown>) =>
        fn({ ...tx, [model]: { ...(tx[model] as object), [op]: async () => { throw new Error(`injected ${model}.${op} failure`); } } }),
      ),
  };
}

function setup(seed = 0, prismaOverride?: (db: ReturnType<typeof createContactsFakePrisma>) => unknown) {
  const db = createContactsFakePrisma({ seed });
  db.seed('tenant', { id: T1 });
  db.seed('tenant', { id: 't2' });
  const user = (id: string, over: Record<string, unknown> = {}) =>
    db.seed('user', {
      id, tenantId: T1, role: 'USER', status: 'ACTIVE', email: `${id}@example.com`, emailVerified: VERIFIED, firstName: 'Ana', lastName: 'Pérez',
      phone: '+5491123456789', preferences: { city: 'Bariloche', dateOfBirth: '1990-05-10' }, ...over,
    });
  user('admin', { role: 'ADMIN' });
  user('ana');
  user('bob');
  user('mkt', { role: 'MARKETING' });
  user('unverified', { emailVerified: null });
  db.seed('marketingStaffAccount', { id: 'msa', userId: 'mkt' });
  const prisma = (prismaOverride ? prismaOverride(db) : db.prisma) as never;
  const consent = new ConsentService(prisma);
  const texts = new ConsentTextService(prisma);
  const optOut = new ConsentOptOutService(prisma, consent);
  const link = new ContactsLinkService(prisma);
  const sync = new ConsumerContactSyncService(link, prisma);
  const ctx = new ConsumerContextService(prisma);
  const consumer = new ConsumerConsentService(prisma, consent, optOut, sync);
  const completion = new ProfileCompletionService(prisma);
  const prefs = new MarketingPreferencesService(prisma, optOut);
  return { db, prisma, consent, texts, optOut, sync, ctx, consumer, completion, prefs };
}
type S = ReturnType<typeof setup>;
const publish = (s: S, text = TEXT_1) => s.texts.register({ tenantId: T1, channel: 'EMAIL', text, actorUserId: 'admin' });
const account = (s: S, id: string) => s.ctx.resolve(claim(id));
const events = (s: S) => s.db.rows('commercialConsentEvent').sort((a, b) => a.streamSeq - b.streamSeq);
const intentOf = (s: S, userId: string) => s.db.rows('pendingConsentIntent').filter((i) => i.userId === userId).sort((a, b) => a.createdAt - b.createdAt).pop();
async function seedIntent(s: S, userId: string, textVersionId: string, now = new Date()) {
  await (s.db.prisma as { $transaction: (f: unknown) => Promise<unknown> }).$transaction((tx: never) =>
    recordRegistrationIntent(tx, { tenantId: T1, userId, textVersionId, sourceChannel: 'REGISTER_PASSWORD', now }),
  );
}
const legacyRow = (s: S, userId: string) => s.db.rows('userMarketingPreference').find((r) => r.userId === userId);
function seedLegacy(s: S, userId: string, over: Record<string, unknown> = {}) {
  return s.db.seed('userMarketingPreference', { tenantId: T1, userId, emailOptIn: true, emailOptInAt: new Date('2026-01-01T00:00:00Z'), emailUnsubscribeToken: TOKEN, ...over });
}

async function main() {
  // ============================================================ A. ADMIN text management + audit
  {
    const s = setup();
    const v1 = await publish(s);
    const audit = s.db.rows('auditLog');
    assert(audit.length === 1 && audit[0].action === 'CONSENT_TEXT_PUBLISHED' && audit[0].actorId === 'admin' && audit[0].entityId === v1.id, 'texts: publishing is audited with actor, action and reference');
    assert(!JSON.stringify(audit).includes('promociones') && JSON.stringify(audit).includes(v1.contentHash), 'texts: the audit keeps the hash, not the text');
    assert((await codeOf(() => s.texts.register({ tenantId: T1, channel: 'EMAIL', text: 'x', actorUserId: 'mkt' }))) === 'ACTOR_NOT_ALLOWED', 'texts: MARKETING cannot publish');
    assert((await codeOf(() => s.texts.register({ tenantId: T1, channel: 'EMAIL', text: 'x', actorUserId: 'ana' }))) === 'ACTOR_NOT_ALLOWED', 'texts: a consumer cannot publish');
    assert((await codeOf(() => s.texts.list(T1, 'mkt'))) === 'ACTOR_NOT_ALLOWED' && (await codeOf(() => s.texts.list(T1, 'ana'))) === 'ACTOR_NOT_ALLOWED', 'texts: MARKETING and consumers cannot list');
    await sleep(2);
    const v2 = await publish(s, TEXT_2);
    const list = await s.texts.list(T1, 'admin');
    assert(list.length === 2 && list[0].id === v2.id && list[0].current && !list[1].current && list[0].publishedAt, 'texts: list shows versions, the one in force and its publication date');
    assert(list[1].text === TEXT_1, 'texts: an older version keeps its exact text (never edited)');
    let rejected = false;
    try { await (s.db.prisma as { consentTextVersion: { update: (a: unknown) => Promise<unknown> } }).consentTextVersion.update({ where: { id: v1.id }, data: { text: 'changed' } }); } catch { rejected = true; }
    assert(rejected, 'texts: a published version cannot be modified (immutable)');
    assert((await codeOf(() => s.texts.list('t2', 'admin'))) === 'ACTOR_TENANT_MISMATCH', 'texts: an ADMIN of another tenant cannot manage this tenant');
    const bad = setup(0, (db) => failing(db, 'auditLog', 'create'));
    assert((await codeOf(() => publish(bad))) === 'injected auditLog.create failure', 'texts: a failing audit makes the publication fail...');
    assert(bad.db.rows('consentTextVersion').length === 0, 'texts: ...and the version is rolled back (same transaction)');
  }

  // ============================================================ B. Audit of administrative ledger actions
  {
    const s = setup();
    const v = await publish(s);
    await s.sync.ensureLinked(await account(s, 'ana'));
    await s.consumer.grant(await account(s, 'ana'), v.id);
    const contact = s.db.rows('contact').find((c) => c.linkedUserId === 'ana');
    const base = { tenantId: T1, contactId: contact?.id, channel: 'EMAIL' };
    await s.consent.suppress({ ...base, sourceChannel: 'ADMIN_TOOL', requestKey: 'req-suppress-1', actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'LEGAL_REQUEST' });
    await s.consent.liftSuppression({ ...base, sourceChannel: 'ADMIN_TOOL', requestKey: 'req-lift-0001', actorUserId: 'admin', reasonCode: 'SUPPRESSION_ERROR' });
    await s.consent.revokeConsent({ ...base, sourceChannel: 'ADMIN_TOOL', requestKey: 'req-revoke-1', actorType: 'ADMIN', actorUserId: 'admin' }, { tolerateNothingToRevoke: true });
    const acts = s.db.rows('auditLog').map((a) => a.action);
    assert(acts.includes('CONSENT_SUPPRESSED') && acts.includes('CONSENT_SUPPRESSION_LIFTED'), 'audit: suppression and lifting by ADMIN are audited');
    const meta = JSON.stringify(s.db.rows('auditLog').filter((a) => a.action !== 'CONSENT_TEXT_PUBLISHED'));
    assert(!meta.includes('ana@example.com') && !meta.includes('Pérez') && !meta.includes('+5491123456789'), 'audit: no personal data in the audit records');
    await s.consumer.revoke(await account(s, 'ana'));
    const before = s.db.rows('auditLog').length;
    assert(before === s.db.rows('auditLog').length && !s.db.rows('auditLog').some((a) => a.actorId === 'ana'), 'audit: the holder\'s own revocation is not an administrative action');
    for (const op of [
      () => s.consent.suppress({ ...base, sourceChannel: 'MKT', requestKey: 'req-mkt-sup1', actorType: 'ADMIN', actorUserId: 'mkt', reasonCode: 'LEGAL_REQUEST' }),
      () => s.consent.liftSuppression({ ...base, sourceChannel: 'MKT', requestKey: 'req-mkt-lift', actorUserId: 'mkt', reasonCode: 'SUPPRESSION_ERROR' }),
      () => s.consent.revokeConsent({ ...base, sourceChannel: 'MKT', requestKey: 'req-mkt-rev1', actorType: 'ADMIN', actorUserId: 'mkt' }),
    ]) assert((await codeOf(op)) === 'ACTOR_NOT_ALLOWED', 'audit: MARKETING cannot suppress, lift or revoke');
    const bad = setup(0, (db) => failing(db, 'auditLog', 'create'));
    const nv = await bad.texts.register({ tenantId: T1, channel: 'EMAIL', text: TEXT_1, actorUserId: 'admin' }).catch(() => null);
    assert(nv === null, 'audit: (setup) the failing-audit environment rejects ADMIN actions');
  }
  {
    // A failing audit rolls the ledger event back (same transaction).
    const ok = setup();
    await publish(ok);
    await ok.sync.ensureLinked(await account(ok, 'ana'));
    const contactId = ok.db.rows('contact').find((c) => c.linkedUserId === 'ana')?.id;
    const proxy = failing(ok.db, 'auditLog', 'create');
    const bad = new ConsentService(proxy as never);
    const n = events(ok).length;
    const r = await codeOf(() => bad.suppress({ tenantId: T1, contactId, channel: 'EMAIL', sourceChannel: 'ADMIN_TOOL', requestKey: 'req-supp-fail', actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'LEGAL_REQUEST' }));
    assert(r === 'injected auditLog.create failure' && events(ok).length === n, 'audit: an audit failure reverts the ledger operation (no SUPPRESSED event remains)');
  }

  // ============================================================ C. Intent confirmation
  {
    const s = setup();
    const v = await publish(s);
    await seedIntent(s, 'ana', v.id);
    assert(events(s).length === 0, 'intent: an intent alone creates no consent event');
    const st0 = await s.consumer.getState(await account(s, 'ana'));
    assert(st0.status === 'NOT_GRANTED' && st0.pendingIntent?.confirmable === true && st0.canGrant, 'intent: the state shows a confirmable pending intent and NOT_GRANTED');
    const r = await s.consumer.confirmIntent(await account(s, 'ana'));
    assert(r.status === 'CONFIRMED', 'intent: explicit confirmation from an authenticated, verified account');
    const ev = events(s);
    assert(ev.length === 1 && ev[0].action === 'GRANTED' && ev[0].subjectProof === 'ACCOUNT_SESSION' && ev[0].actorUserId === 'ana' && ev[0].textVersionId === v.id, 'intent: ONE GRANTED event with ACCOUNT_SESSION proof, actor from the session and the exact text version');
    assert(intentOf(s, 'ana')?.status === 'CONFIRMED' && intentOf(s, 'ana')?.activeKey === null, 'intent: consumed in the same transaction');
    assert(!legacyRow(s, 'ana') || legacyRow(s, 'ana')?.emailOptIn === false, 'intent: a GRANTED never switches the legacy emailOptIn on');
    assert((await s.consumer.confirmIntent(await account(s, 'ana'))).status === 'NO_INTENT', 'intent: it cannot be confirmed twice');
    const st1 = await s.consumer.getState(await account(s, 'ana'));
    assert(st1.status === 'GRANTED' && st1.grantedCurrentText && st1.pendingIntent === null, 'intent: the state now shows the consent in force');
    const keys = JSON.stringify(events(s));
    assert(!/ipAddress|userAgent|"ip"/.test(keys), 'intent: no IP or user agent is collected as commercial evidence');
  }
  {
    const s = setup();
    const v = await publish(s);
    const old = new Date(Date.now() - 31 * 86_400_000);
    await seedIntent(s, 'ana', v.id, old); // created 31 days ago: expired yesterday
    const st = await s.consumer.getState(await account(s, 'ana'));
    assert(st.pendingIntent === null, 'expiry: an expired intent is not offered');
    assert((await s.consumer.confirmIntent(await account(s, 'ana'))).status === 'EXPIRED' && events(s).length === 0, 'expiry: an expired intent can never become a consent');
    assert(intentOf(s, 'ana')?.status === 'EXPIRED', 'expiry: it is resolved as EXPIRED');
  }
  {
    const s = setup();
    const v = await publish(s);
    await seedIntent(s, 'ana', v.id);
    await sleep(2);
    await publish(s, TEXT_2);
    const st = await s.consumer.getState(await account(s, 'ana'));
    assert(st.pendingIntent?.confirmable === false, 'text: a superseded text makes the intent not confirmable');
    assert((await s.consumer.confirmIntent(await account(s, 'ana'))).status === 'TEXT_CHANGED' && events(s).length === 0, 'text: confirming with a new text version is refused (the holder must accept the new wording)');
    assert(intentOf(s, 'ana')?.status === 'INVALIDATED', 'text: the old intent is invalidated');
  }
  {
    const s = setup();
    const v = await publish(s);
    await seedIntent(s, 'unverified', v.id);
    assert((await s.consumer.confirmIntent(await account(s, 'unverified'))).status === 'UNAVAILABLE' && events(s).length === 0, 'verification: an unverified account cannot confirm anything');
    assert((await s.consumer.getState(await account(s, 'unverified'))).canGrant === false, 'verification: nor grant');
    await seedIntent(s, 'bob', v.id);
    seedLegacy(s, 'bob', { emailOptIn: false, emailOptOutAt: new Date(Date.now() + 1000), emailUnsubscribeToken: 'b'.repeat(64) });
    assert((await s.consumer.confirmIntent(await account(s, 'bob'))).status === 'INVALIDATED' && events(s).length === 0, 'baja: an opt-out recorded after the intent prevents its confirmation');
  }

  // ============================================================ D. Opt-out compatibility (one direction: bajas only)
  {
    const s = setup();
    const v = await publish(s);
    seedLegacy(s, 'ana');
    await s.consumer.grant(await account(s, 'ana'), v.id);
    await seedIntent(s, 'ana', v.id);
    const res = await s.consumer.revoke(await account(s, 'ana'));
    assert(res.status === 'REVOKED', 'revoke: voluntary revocation');
    assert(events(s).at(-1)?.action === 'REVOKED' && events(s).at(-1)?.actorType === 'SUBJECT', 'revoke: REVOKED event in the ledger');
    const lr = legacyRow(s, 'ana');
    assert(lr?.emailOptIn === false && lr?.emailOptOutAt instanceof Date, 'revoke: legacy emailOptIn=false in the same operation');
    assert(intentOf(s, 'ana')?.status === 'INVALIDATED', 'revoke: pending intents are invalidated');
    assert((await s.consumer.confirmIntent(await account(s, 'ana'))).status === 'NO_INTENT', 'revoke: an older intent cannot reactivate the consent');
    const st = await s.consumer.getState(await account(s, 'ana'));
    assert(st.status === 'REVOKED', 'revoke: effective state REVOKED');
    // A new explicit consent after a voluntary revocation is allowed (M2.1) and still does not touch emailOptIn.
    const g = await s.consumer.grant(await account(s, 'ana'), v.id);
    assert(g.status === 'GRANTED' && legacyRow(s, 'ana')?.emailOptIn === false, 'revoke: a new explicit grant is allowed and never re-enables emailOptIn');
  }
  {
    const s = setup(0, (db) => failing(db, 'userMarketingPreference', 'update'));
    const v = await publish(s);
    seedLegacy(s, 'ana');
    await s.consumer.grant(await account(s, 'ana'), v.id);
    const n = events(s).length;
    let failed = false;
    try { await s.consumer.revoke(await account(s, 'ana')); } catch { failed = true; }
    assert(failed && events(s).length === n && legacyRow(s, 'ana')?.emailOptIn === true, 'atomic: if the legacy write fails the ledger revocation is rolled back too');
    assert(intentOf(s, 'ana') === undefined, 'atomic: nothing else changed');
  }
  {
    const s = setup();
    const v = await publish(s);
    seedLegacy(s, 'ana', { emailOptIn: false, emailOptOutAt: new Date('2026-06-01T00:00:00Z'), emailUnsubscribeToken: null });
    await s.consumer.grant(await account(s, 'ana'), v.id); // legacy flag is already false but a NEW grant exists
    seedLegacy(s, 'bob', { emailUnsubscribeToken: 'c'.repeat(64) });
    // token for bob (opted in, no contact yet): no session, no contact
    const before = s.db.rows('contact').length;
    const r = await s.prefs.unsubscribeByToken('c'.repeat(64));
    assert(r.alreadyUnsubscribed === false && legacyRow(s, 'bob')?.emailOptIn === false && legacyRow(s, 'bob')?.source === 'UNSUBSCRIBE', 'token: legacy unsubscribe still works without a session');
    assert(s.db.rows('contact').length === before && events(s).length === 1, 'token: for a user without contact nothing else is created (the legacy row is the evidence)');
    assert(!!legacyRow(s, 'bob')?.emailOptOutAt, 'token: the opt-out date stays in the legacy row so a future link does not ignore it');
  }
  {
    const s = setup();
    const v = await publish(s);
    await s.consumer.grant(await account(s, 'ana'), v.id);
    s.db.seed('userMarketingPreference', { tenantId: T1, userId: 'ana', emailOptIn: false, emailUnsubscribeToken: 'd'.repeat(64) });
    await seedIntent(s, 'ana', v.id);
    const r = await s.prefs.unsubscribeByToken('d'.repeat(64));
    assert(r.alreadyUnsubscribed === true, 'token: the answer keeps the legacy semantics (already unsubscribed)');
    assert(events(s).at(-1)?.action === 'REVOKED', 'token: with emailOptIn already false but a NEW grant in the ledger, the grant is revoked');
    assert(events(s).at(-1)?.actorType === 'SUBJECT' && events(s).at(-1)?.sourceChannel === 'UNSUBSCRIBE_TOKEN' && events(s).at(-1)?.actorUserId === 'ana', 'token: authorization evidence is the validated token (holder = token owner), no simulated session');
    assert(intentOf(s, 'ana')?.status === 'INVALIDATED', 'token: pending intents invalidated');
    assert((await s.prefs.unsubscribeByToken('e'.repeat(64)).catch((e) => (e as Error).name)) === 'NotFoundException', 'token: an unknown token is rejected');
    assert((await s.prefs.unsubscribeByToken('short').catch((e) => (e as Error).name)) === 'NotFoundException', 'token: a malformed token is rejected');
  }
  {
    const s = setup();
    const v = await publish(s);
    seedLegacy(s, 'ana', { emailUnsubscribeToken: 'f'.repeat(64) });
    await s.consumer.grant(await account(s, 'ana'), v.id);
    await seedIntent(s, 'bob', v.id);
    const out = await s.prefs.patchMine(T1, 'ana', { emailOptIn: false } as never);
    assert(out.emailOptIn === false && events(s).at(-1)?.action === 'REVOKED', 'prefs: opting out in the legacy preferences also revokes the ledger');
    const n = events(s).length;
    const refused = await s.prefs.patchMine(T1, 'bob', { emailOptIn: true } as never).then(() => null, (e: any) => e);
    assert(refused?.getStatus?.() === 409 && refused?.getResponse?.()?.code === 'LEGACY_OPT_IN_DISABLED' && !legacyRow(s, 'bob'), 'prefs (D-MKT-51): a legacy opt-IN is refused with a structured code and writes nothing');
    assert(events(s).length === n && intentOf(s, 'bob')?.status === 'PENDING', 'prefs: opting IN in the legacy preferences writes nothing in the ledger and does not confirm intents');
    const repeat = await s.prefs.patchMine(T1, 'ana2', { emailOptIn: true } as never).then(() => null, (e: any) => e);
    assert(repeat?.getResponse?.()?.code === 'LEGACY_OPT_IN_DISABLED', 'prefs: an account with no legacy opt-in cannot activate it either');
    const ev = events(s).filter((e) => e.userId === 'bob');
    assert(ev.length === 0, 'prefs: a legacy opt-in is never converted into a consent');
    await s.prefs.patchMine(T1, 'bob', { emailOptIn: false } as never);
    assert(intentOf(s, 'bob')?.status === 'INVALIDATED' && legacyRow(s, 'bob')?.emailOptIn === false, 'prefs: an opt-out without contact invalidates the intents and keeps the legacy evidence');
  }

  {
    // An opt-out is honoured even when the ledger cannot take the event (deleted contact).
    const s = setup();
    const v = await publish(s);
    seedLegacy(s, 'ana', { emailUnsubscribeToken: '9'.repeat(64) });
    await s.consumer.grant(await account(s, 'ana'), v.id);
    await seedIntent(s, 'ana', v.id);
    const c = s.db.rows('contact').find((x) => x.linkedUserId === 'ana');
    await s.db.prisma.contact.update({ where: { id: c?.id }, data: { deletedAt: new Date() } });
    const r = await s.prefs.unsubscribeByToken('9'.repeat(64));
    assert(r.alreadyUnsubscribed === false && legacyRow(s, 'ana')?.emailOptIn === false, 'robust: the token opt-out still works when the contact is unavailable in the ledger');
    assert(intentOf(s, 'ana')?.status === 'INVALIDATED', 'robust: pending intents are still invalidated');
  }

  // ============================================================ E. Reconfirmation (explicit, never pre-checked, never imported)
  {
    const s = setup();
    const v = await publish(s);
    seedLegacy(s, 'ana');
    const st = await s.consumer.getState(await account(s, 'ana'));
    assert(st.legacyOptIn === true && st.status === 'NOT_GRANTED' && st.grantedCurrentText === false, 'reconfirm: a legacy opt-in is informational only; the box is NOT pre-checked and nothing is imported');
    assert(events(s).length === 0, 'reconfirm: no ledger event without the explicit act');
    assert((await s.consumer.grant(await account(s, 'ana'), 'wrong-version')).status === 'TEXT_CHANGED', 'reconfirm: only the current text can be accepted');
    const g = await s.consumer.grant(await account(s, 'ana'), v.id);
    assert(g.status === 'GRANTED' && events(s).length === 1, 'reconfirm: explicit grant recorded');
    const lr = legacyRow(s, 'ana');
    assert(lr?.emailOptIn === true && String(lr?.emailOptInAt) === String(new Date('2026-01-01T00:00:00Z')), 'reconfirm: the legacy history is preserved untouched');
    assert((await s.consumer.grant(await account(s, 'ana'), v.id)).status === 'ALREADY_GRANTED' && events(s).length === 1, 'reconfirm: a repeated click does not duplicate the consent');
    const none = setup();
    const nv = await publish(none);
    await none.consumer.grant(await account(none, 'bob'), nv.id);
    assert(none.db.rows('userMarketingPreference').length === 0, 'reconfirm: with no legacy row, granting creates none (no emailOptIn=true anywhere)');
  }
  {
    // Administrative suppression is never lifted by a new consent.
    const s = setup();
    const v = await publish(s);
    await s.sync.ensureLinked(await account(s, 'ana'));
    const contactId = s.db.rows('contact').find((c) => c.linkedUserId === 'ana')?.id;
    await s.consent.suppress({ tenantId: T1, contactId, channel: 'EMAIL', sourceChannel: 'ADMIN_TOOL', requestKey: 'req-supp-0001', actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'LEGAL_REQUEST' });
    assert((await s.consumer.grant(await account(s, 'ana'), v.id)).status === 'UNAVAILABLE', 'suppression: a new consent cannot lift an administrative suppression');
    const st = await s.consumer.getState(await account(s, 'ana'));
    assert(st.canGrant === false && st.status === 'NOT_GRANTED', 'suppression: the holder only sees that granting is unavailable (no reason disclosed)');
    await seedIntent(s, 'ana', v.id).catch(() => undefined);
    assert((await s.consumer.confirmIntent(await account(s, 'ana'))).status !== 'CONFIRMED', 'suppression: an intent cannot be confirmed under a suppression');
  }

  // ============================================================ F. Concurrency: confirm vs revoke vs double confirm
  for (const seed of [2, 5, 9, 14, 21, 33, 48, 77]) {
    const s = setup(seed);
    const v = await publish(s);
    seedLegacy(s, 'ana');
    await seedIntent(s, 'ana', v.id);
    const a = await account(s, 'ana');
    await Promise.all([s.consumer.confirmIntent(a), s.consumer.revoke(a), s.consumer.confirmIntent(a)]);
    const intent = intentOf(s, 'ana');
    const granted = events(s).filter((e) => e.action === 'GRANTED');
    const st = await s.consumer.getState(await account(s, 'ana'));
    assert(granted.length <= 1, `concurrency(seed ${seed}): never two grants from one intent`);
    assert(!(intent?.status === 'CONFIRMED' && granted.length === 0), `concurrency(seed ${seed}): a CONFIRMED intent always has its GRANTED event`);
    assert(!(granted.length === 1 && intent?.status !== 'CONFIRMED'), `concurrency(seed ${seed}): a GRANTED from an intent always consumed it`);
    assert(st.status !== 'GRANTED', `concurrency(seed ${seed}): after a revocation raced with the confirmation the final state is never GRANTED`);
    assert(legacyRow(s, 'ana')?.emailOptIn === false, `concurrency(seed ${seed}): the legacy opt-out stands`);
  }

  // ============================================================ G. "Completá tu perfil"
  {
    const s = setup();
    const now = new Date('2026-12-02T12:00:00Z');
    const full = s.completion.getStatus(await account(s, 'ana'), now);
    assert(full.percent === 100 && full.complete && full.missing.length === 0 && !full.reminder.visible, 'profile: a complete profile is 100% and hides the reminder');
    assert(full.age !== null && full.age >= 35, 'profile: the age is computed on the fly');
    assert(!JSON.stringify(s.db.rows('user')).includes('"age"'), 'profile: the age is never persisted');
    s.db.seed('user', { id: 'part', tenantId: T1, email: 'part@example.com', emailVerified: VERIFIED, firstName: 'P', lastName: 'Q', phone: null, preferences: { city: 'Bariloche' } });
    const part = s.completion.getStatus(await account(s, 'part'), now);
    assert(part.percent === 60 && part.missing.join() === 'phone,dateOfBirth' && part.reminder.visible && part.age === null, 'profile: pending fields, percentage and visible reminder');
    s.db.seed('user', { id: 'badphone', tenantId: T1, email: 'bp@example.com', emailVerified: VERIFIED, firstName: 'P', lastName: 'Q', phone: '(0294) 4-15-x', preferences: { city: 'Bariloche', dateOfBirth: '1990-05-10' } });
    assert(s.completion.getStatus(await account(s, 'badphone'), now).missing.join() === 'phone', 'profile: an invalid legacy phone counts as pending (valid data is never asked again)');
    // The commercial consent is not part of the percentage.
    const v = await publish(s);
    const withConsent = await s.consumer.grant(await account(s, 'part'), v.id);
    const same = s.completion.getStatus(await account(s, 'part'), now);
    assert(withConsent.status === 'GRANTED' && same.percent === 60, 'profile: granting (or declining) the consent does not change the percentage');
    const noConsent = s.completion.getStatus(await account(s, 'ana'), now);
    assert(noConsent.percent === 100, 'profile: a user who declines communications can have a 100% profile');
    // Snooze
    const sn = await s.completion.snooze(await account(s, 'part'), now);
    assert(new Date(sn.snoozedUntil).getTime() - now.getTime() === 7 * 86_400_000, 'snooze: "Ahora no" postpones the reminder seven days');
    const after = s.completion.getStatus(await account(s, 'part'), new Date(now.getTime() + 86_400_000));
    assert(!after.reminder.visible && after.reminder.snoozedUntil === sn.snoozedUntil && after.missing.length === 2, 'snooze: hidden during the period, the profile is still incomplete');
    const later = s.completion.getStatus(await account(s, 'part'), new Date(now.getTime() + 8 * 86_400_000));
    assert(later.reminder.visible, 'snooze: the reminder returns after seven days');
    assert((s.db.rows('user').find((u) => u.id === 'part')?.preferences as { city: string }).city === 'Bariloche', 'snooze: other preferences are preserved');
    assert(s.db.rows('user').find((u) => u.id === 'part')?.status === 'ACTIVE', 'profile: an incomplete profile never blocks or suspends the account');
    s.db.seed('user', { id: 'kid', tenantId: T1, email: 'kid@example.com', emailVerified: VERIFIED, firstName: 'K', lastName: 'D', phone: '+5491123456789', preferences: { city: 'Bariloche', dateOfBirth: '2015-01-01' } });
    const kid = s.completion.getStatus(await account(s, 'kid'), now);
    assert(kid.age === 11 && kid.complete && s.db.rows('user').find((u) => u.id === 'kid')?.status === 'ACTIVE', 'profile: a young existing account is not suspended or blocked (excluded from communications by eligibility only)');
  }

  // ============================================================ H. Exclusions and static guarantees
  {
    const s = setup();
    for (const id of ['mkt']) assert((await codeOf(() => account(s, id))) === 'FORBIDDEN', 'exclusion: MARKETING staff has no consumer consent or profile context');
    const root = join(__dirname, '..', 'src');
    const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []));
    const read = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const newCode = ['consumer-profile', 'consent'].flatMap((m) => walk(join(root, 'modules', m))).concat(join(root, 'modules', 'marketing-preferences', 'legacy-opt-out.util.ts'));
    assert(newCode.every((f) => !/emailOptIn:\s*true|whatsappOptIn:\s*true/.test(read(f))), 'static: no new code ever writes emailOptIn/whatsappOptIn = true');
    const controllers = ['consumer-profile', 'consent'].flatMap((m) => walk(join(root, 'modules', m))).filter((f) => f.endsWith('.controller.ts'));
    const routes = controllers.flatMap((f) => [...read(f).matchAll(/@(?:Get|Post|Put|Patch|Delete)\(([^)]*)\)/g)].map((m) => m[1]));
    assert(routes.every((r) => !/contact|event|ledger/i.test(r)), 'static: no endpoint reads contacts or ledger events');
    const me = read(join(root, 'modules', 'consumer-profile', 'me-consumer-profile.controller.ts'));
    assert(/NotStaffAccountGuard/.test(me) && /JwtOrDevAuthGuard/.test(me), 'static: consumer endpoints sit behind authentication and the staff exclusion guard');
    assert(!/@Param|@Query|tenantId\s*:\s*string\s*[,)]/.test(me.replace(/type Authn[^;]+;/, '')), 'static: no id or tenant is accepted from the client in the consumer endpoints');
    const admin = read(join(root, 'modules', 'consent', 'consent-text-admin.controller.ts'));
    assert(/RequireRole\(Role\.ADMIN\)/.test(admin) && !/Marketing/i.test(admin), 'static: text administration is ADMIN-only (MARKETING excluded)');
    const worker = walk(join(root, 'modules', 'admin-campaigns')).filter((f) => /CommercialEligibility|ConsentService|consent\//.test(readFileSync(f, 'utf8')));
    assert(worker.length === 0, 'static: the campaign worker and audiences do not use the new ledger (no audience activated)');
    const app = readFileSync(join(root, 'app.module.ts'), 'utf8');
    assert(/ConsentModule/.test(app), 'static: ConsentModule is registered with its first consumers');
  }

  console.log('\nALL M3 CONSENT TESTS PASSED (in-memory Prisma; PostgreSQL NOT executed)');
}

main().catch((e) => {
  console.error('FAIL (unexpected):', e);
  process.exit(1);
});
