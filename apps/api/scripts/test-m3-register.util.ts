/**
 * M3-S2 — Consumer registration, consent intents and Google onboarding, with an in-memory Prisma (NOT PostgreSQL).
 * Run: pnpm --filter api run test:m3-register
 * Real-database behaviour (CHECK, triggers, FKs, row locks) is NOT executed here: M3 integration QA (NO EJECUTADO).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { authRegisterRequestSchema, googleOnboardingCompleteRequestSchema } from '@yo-te-invito/shared';
import { validateConsumerProfile } from '@yo-te-invito/shared/consumer-profile';
import { AuthService } from '../src/auth/auth.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { GoogleOnboardingService, hashOnboardingTicket } from '../src/auth/auth-google-onboarding.service';
import { ConsentTextService } from '../src/modules/consent/consent-text.service';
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
    const r = (e as { getResponse?: () => unknown }).getResponse?.();
    const c = r && typeof r === 'object' ? (r as { code?: string }).code : undefined;
    return c ?? `OTHER:${(e as Error).message}`;
  }
}
async function detailsOf(fn: () => Promise<unknown>): Promise<Array<{ field: string; code: string }>> {
  try {
    await fn();
    return [];
  } catch (e) {
    const r = (e as { getResponse?: () => unknown }).getResponse?.() as { details?: Array<{ field: string; code: string }> };
    return Array.isArray(r?.details) ? r.details : [];
  }
}

const REF = '2026-12-02';
const TENANT = 'tenant-demo';
const legalStub = {
  getSignupRequirements: async () => ({ canProceed: true, required: [], missingRequiredDocuments: [] }),
  assertSignupAcceptanceComplete: () => undefined,
  persistSignupAcceptances: async () => undefined,
};

function build(seed = 0) {
  const db = createContactsFakePrisma({ seed });
  db.seed('tenant', { id: TENANT });
  db.seed('tenant', { id: 'tenant-b' });
  db.seed('user', { id: 'admin', tenantId: TENANT, role: 'ADMIN', email: 'admin@example.com', emailVerified: new Date() });
  const onboarding = new GoogleOnboardingService(db.prisma as never, legalStub as never);
  const sent: string[] = [];
  const auth = new AuthService(
    db.prisma as never,
    {} as never,
    { enqueueTemplate: async (m: { to: string }) => void sent.push(m.to) } as never,
    { createProfileForRegistration: async () => undefined } as never,
    legalStub as never,
    {} as never,
    onboarding,
  );
  (auth as unknown as { issueAndSendVerificationEmail: () => Promise<void> }).issueAndSendVerificationEmail = async () => undefined;
  const text = new ConsentTextService(db.prisma as never);
  return { db, auth, onboarding, text, sent };
}

const body = (over: Record<string, unknown> = {}) => ({
  email: 'ana@example.com',
  password: 'secret1',
  firstName: 'Ana',
  lastName: 'Pérez',
  city: 'Bariloche',
  phone: '+54 9 11 2345 6789',
  dateOfBirth: '1990-05-10',
  profileType: 'USER',
  ...over,
});

async function main() {
  // ============================================================ A. Shared contract (same rules for web and API)
  {
    const ok = validateConsumerProfile(
      { firstName: ' Ana ', lastName: 'Pérez', phone: '+54 9 11 2345 6789', city: ' Bariloche ', dateOfBirth: '1990-05-10' },
      { requireAll: true, enforceMinAge: true, referenceDate: REF },
    );
    assert(ok.ok && ok.value.phone === '+5491123456789' && ok.value.firstName === 'Ana' && ok.value.city === 'Bariloche', 'contract: normalizes name, city and phone to E.164');
    const national = validateConsumerProfile({ phone: '11 2345 6789' }, { requireAll: false, enforceMinAge: false });
    assert(national.ok && national.value.phone === '+541123456789', 'contract: a national number uses the explicit default country (AR)');
    const age = (dateOfBirth: string, referenceDate = REF) =>
      validateConsumerProfile({ dateOfBirth }, { requireAll: false, enforceMinAge: true, referenceDate });
    assert(age('2008-12-02').ok, 'contract: exactly 18 today is accepted');
    assert(!age('2008-12-03').ok, 'contract: 17 years and 364 days is rejected');
    assert(!age('2008-02-29', '2026-02-28').ok && age('2008-02-29', '2026-03-01').ok, 'contract: a 29-feb birth turns 18 on 1-mar in a non-leap year');
    for (const bad of ['2030-01-01', '2023-02-30', '1899-12-31', '1990-5-1', 'hoy', '']) {
      assert(!age(bad).ok, `contract: invalid birth date "${bad}" is rejected`);
    }
    const free = validateConsumerProfile({ dateOfBirth: '2015-01-01' }, { requireAll: false, enforceMinAge: false, referenceDate: REF });
    assert(free.ok, 'contract: editing an existing profile never enforces the age (accounts are not blocked by age)');
    for (const bad of ['123', 'abc', '+54 11', '']) {
      assert(!validateConsumerProfile({ phone: bad }, { requireAll: false, enforceMinAge: false }).ok, `contract: invalid phone "${bad}" is rejected`);
    }
    const missing = validateConsumerProfile({}, { requireAll: true, enforceMinAge: true });
    assert(!missing.ok && missing.errors.length === 5, 'contract: every personal field is mandatory for a new consumer');
  }

  // ============================================================ B. Request schemas
  {
    assert(authRegisterRequestSchema.safeParse(body()).success, 'schema: complete consumer registration is valid');
    for (const field of ['phone', 'dateOfBirth', 'city']) {
      assert(!authRegisterRequestSchema.safeParse(body({ [field]: undefined })).success, `schema: ${field} is mandatory for consumers`);
    }
    assert(
      authRegisterRequestSchema.safeParse({ email: 'g@example.com', password: 'secret1', firstName: 'G', lastName: 'L', profileType: 'GASTRO' }).success,
      'schema: GASTRO sign-up keeps its previous shape (no new mandatory fields)',
    );
    assert(
      !authRegisterRequestSchema.safeParse({ email: 'g@example.com', password: 'secret1', firstName: 'G', lastName: 'L', profileType: 'GASTRO', commercialConsent: { email: { textVersionId: 'x' } } }).success,
      'schema: commercial consent intent only applies to consumers',
    );
    assert(!authRegisterRequestSchema.safeParse(body({ commercialConsent: { whatsapp: { textVersionId: 'x' } } })).success, 'schema: no WhatsApp intent can be sent');
    const t = 'a'.repeat(64);
    const g = { ticket: t, firstName: 'A', lastName: 'B', phone: '1', city: 'c', dateOfBirth: '1990-01-01', signupLegalAcceptance: { documentVersionIds: ['v1'] } };
    assert(googleOnboardingCompleteRequestSchema.safeParse(g).success, 'schema: Google onboarding body is valid');
    assert(!googleOnboardingCompleteRequestSchema.safeParse({ ...g, email: 'victim@example.com' }).success, 'schema: the identity (email) can never come from the body');
    assert(!googleOnboardingCompleteRequestSchema.safeParse({ ...g, password: 'x' }).success, 'schema: no password is accepted in the Google onboarding');
    assert(!googleOnboardingCompleteRequestSchema.safeParse({ ...g, ticket: 'short' }).success, 'schema: malformed tickets are rejected');
  }

  // ============================================================ C. Password registration (AuthService.register)
  {
    const s = build();
    const res = await s.auth.register(body() as never, { ipAddress: '1.1.1.1' });
    const user = s.db.rows('user').find((u) => u.email === 'ana@example.com');
    assert(res.emailVerificationRequired === true && !!user, 'register: consumer created');
    assert(user?.phone === '+5491123456789', 'register: phone stored normalized (E.164)');
    const prefs = user?.preferences as Record<string, unknown>;
    assert(prefs.dateOfBirth === '1990-05-10' && prefs.city === 'Bariloche' && !('age' in prefs), 'register: birth date and city stored; the age is never persisted');
    assert(user?.emailVerified === null && user?.role === 'USER', 'register: the account starts unverified');
    assert(s.db.rows('contact').length === 0 && s.db.rows('contactIdentity').length === 0, 'register: no Contact is created or linked before the email is verified');
    assert(s.db.rows('commercialConsentEvent').length === 0 && s.db.rows('pendingConsentIntent').length === 0, 'register: no consent and no intent without the checkbox');
    assert(s.db.rows('userMarketingPreference').length === 0, 'register: legacy marketing preferences untouched');

    const dup = await codeOf(() => s.auth.register(body() as never, { ipAddress: '1.1.1.2' }));
    assert(dup === 'EMAIL_ALREADY_EXISTS', 'register: duplicated email keeps the previous behaviour');

    const missing = await detailsOf(() => s.auth.register(body({ email: 'b@example.com', phone: undefined, dateOfBirth: undefined }) as never, { ipAddress: '2.2.2.2' }));
    assert(missing.some((f) => f.field === 'phone' && f.code === 'REQUIRED') && missing.some((f) => f.field === 'dateOfBirth'), 'register: missing phone and birth date are reported per field');
    const minor = await detailsOf(() => s.auth.register(body({ email: 'm@example.com', dateOfBirth: '2012-01-01' }) as never, { ipAddress: '2.2.2.3' }));
    assert(minor.some((f) => f.field === 'dateOfBirth' && f.code === 'UNDER_MIN_AGE'), 'register: a minor is rejected by the BACKEND');
    assert(!s.db.rows('user').some((u) => u.email === 'm@example.com'), 'register: nothing is created for a rejected registration');
    const badPhone = await detailsOf(() => s.auth.register(body({ email: 'p@example.com', phone: '12' }) as never, { ipAddress: '2.2.2.4' }));
    assert(badPhone.some((f) => f.field === 'phone' && f.code === 'PHONE_INVALID'), 'register: invalid phone rejected with a clear code');

    assert((await codeOf(() => s.auth.register(body({ email: 't@example.com', tenantId: 'tenant-b' }) as never, { ipAddress: '3.3.3.3' }))) === 'TENANT_NOT_ALLOWED', 'register: a tenantId different from the server default is rejected');
    assert((await codeOf(() => s.auth.register(body({ email: 't2@example.com', tenantId: TENANT }) as never, { ipAddress: '3.3.3.4' }))) === 'NO_ERROR', 'register: the default tenant id is accepted');
    assert(s.db.rows('user').every((u) => u.tenantId === TENANT), 'register: every user belongs to the server tenant');

    const gastro = build();
    const g = await codeOf(() => gastro.auth.register({ email: 'g@example.com', password: 'secret1', firstName: 'G', lastName: 'L', profileType: 'GASTRO' } as never, { ipAddress: '4.4.4.4' }));
    assert(g === 'NO_ERROR', `register: GASTRO (${g}) sign-up is unchanged (no phone or birth date required)`);
  }

  // ============================================================ D. Consent intent
  {
    const s = build();
    const v1 = await s.text.register({ tenantId: TENANT, channel: 'EMAIL', text: 'Acepto recibir por correo electrónico novedades, promociones, descuentos y recomendaciones de Yo Te Invito.', actorUserId: 'admin' });
    const res = await s.auth.register(body({ commercialConsent: { email: { textVersionId: v1.id } } }) as never, { ipAddress: '5.5.5.5' });
    const intents = s.db.rows('pendingConsentIntent');
    assert(res.commercialConsentIntent === 'RECORDED' && intents.length === 1, 'intent: the checkbox records ONE intent');
    assert(intents[0].status === 'PENDING' && intents[0].channel === 'EMAIL' && intents[0].sourceChannel === 'REGISTER_PASSWORD', 'intent: pending, EMAIL, password sign-up');
    const days = (intents[0].expiresAt.getTime() - intents[0].createdAt.getTime()) / 86_400_000;
    assert(Math.abs(days - 30) < 0.001, 'intent: valid for 30 days');
    assert(s.db.rows('commercialConsentEvent').length === 0, 'intent: NO consent event (never GRANTED during sign-up)');
    assert(s.db.rows('contact').length === 0, 'intent: no Contact either');

    const stale = await s.text.register({ tenantId: TENANT, channel: 'EMAIL', text: 'Texto nuevo para recibir novedades por correo electrónico.', actorUserId: 'admin' });
    const r2 = await s.auth.register(body({ email: 'late@example.com', commercialConsent: { email: { textVersionId: v1.id } } }) as never, { ipAddress: '5.5.5.6' });
    assert(r2.commercialConsentIntent === 'NOT_RECORDED' && s.db.rows('user').some((u) => u.email === 'late@example.com'), 'intent: a superseded text is NOT recorded but the account is still created');
    const r3 = await s.auth.register(body({ email: 'ok@example.com', commercialConsent: { email: { textVersionId: stale.id } } }) as never, { ipAddress: '5.5.5.7' });
    assert(r3.commercialConsentIntent === 'RECORDED', 'intent: the current text is recorded');
    const r4 = await s.auth.register(body({ email: 'none@example.com' }) as never, { ipAddress: '5.5.5.8' });
    assert(r4.commercialConsentIntent === undefined && s.db.rows('pendingConsentIntent').length === 2, 'intent: no checkbox, no intent');
    const unknown = await s.auth.register(body({ email: 'unk@example.com', commercialConsent: { email: { textVersionId: 'does-not-exist' } } }) as never, { ipAddress: '5.5.5.9' });
    assert(unknown.commercialConsentIntent === 'NOT_RECORDED', 'intent: an unknown text version never creates an intent');
  }

  // ---- the real global filter keeps the field errors (a non-array `details` would be dropped)
  {
    const s = build();
    let sent: Record<string, unknown> = {};
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status: () => ({ json: (b: Record<string, unknown>) => void (sent = b) }) }),
        getRequest: () => ({ url: '/auth/register' }),
      }),
    };
    try {
      await s.auth.register(body({ email: 'f@example.com', dateOfBirth: '2012-01-01', phone: '12' }) as never, { ipAddress: '1.2.3.4' });
    } catch (e) {
      new AllExceptionsFilter().catch(e, host as never);
    }
    const details = sent.details as Array<{ field: string; code: string; message: string }>;
    assert(sent.statusCode === 400 && sent.code === 'PROFILE_INVALID' && Array.isArray(details), 'filter: the HTTP answer is 400 PROFILE_INVALID with an array of field errors');
    assert(details.some((d) => d.field === 'dateOfBirth' && d.code === 'UNDER_MIN_AGE' && d.message.includes('18')) && details.some((d) => d.field === 'phone'), 'filter: the field errors reach the client with clear messages');
  }

  // ============================================================ E. Anti-abuse
  {
    const s = build();
    let last = 'NO_ERROR';
    for (let i = 0; i < 31; i += 1) last = await codeOf(() => s.auth.register(body({ email: `u${i}@example.com`, dateOfBirth: '2012-01-01' }) as never, { ipAddress: '9.9.9.9' }));
    assert(last === 'TOO_MANY_REQUESTS', 'abuse: registration is rate limited per IP (even failed attempts count)');
    const s2 = build();
    let e = 'NO_ERROR';
    for (let i = 0; i < 6; i += 1) e = await codeOf(() => s2.auth.register(body({ dateOfBirth: '2012-01-01' }) as never, { ipAddress: `8.8.8.${i}` }));
    assert(e === 'TOO_MANY_REQUESTS', 'abuse: registration is rate limited per email');
  }

  // ============================================================ F. Google onboarding tickets
  {
    const s = build();
    const profile = { firstName: 'Gabi', lastName: 'Gómez', phone: '+54 9 11 2345 6789', city: 'Bariloche', dateOfBirth: '1992-03-04', signupLegalAcceptance: { documentVersionIds: ['v1'], context: 'SIGNUP' } };
    const NOW = new Date('2026-12-02T12:00:00Z');
    const t1 = await s.onboarding.issueTicket(TENANT, 'Gabi@Example.com', NOW);
    const stored = s.db.rows('googleOnboardingTicket');
    assert(/^[0-9a-f]{64}$/.test(t1) && stored.length === 1, 'ticket: 256-bit random hex issued');
    assert(stored[0].tokenHash === hashOnboardingTicket(t1) && !JSON.stringify(stored).includes(t1), 'ticket: only the HASH is stored');
    assert(stored[0].email === 'gabi@example.com' && stored[0].tenantId === TENANT, 'ticket: bound to tenant and normalized verified email');
    assert(stored[0].expiresAt.getTime() - NOW.getTime() === 15 * 60_000, 'ticket: valid for 15 minutes');
    assert(s.db.rows('user').length === 1, 'ticket: issuing creates NO user');

    const t2 = await s.onboarding.issueTicket(TENANT, 'gabi@example.com', new Date(NOW.getTime() + 1000));
    assert(s.db.rows('googleOnboardingTicket').filter((t) => t.consumedAt === null).length === 1, 'ticket: a new ticket invalidates the previous open one');
    assert((await codeOf(() => s.onboarding.complete({ ...profile, ticket: t1 }, {}, NOW))) === 'ONBOARDING_TICKET_INVALID', 'ticket: the replaced ticket is dead');

    const under = await detailsOf(() => s.onboarding.complete({ ...profile, ticket: t2, dateOfBirth: '2012-01-01' }, {}, NOW));
    assert(under.some((f) => f.field === 'dateOfBirth' && f.code === 'UNDER_MIN_AGE'), 'google: a minor is rejected by the backend');
    assert(s.db.rows('user').length === 1 && s.db.rows('googleOnboardingTicket').some((t) => t.consumedAt === null), 'google: a rejected form creates nothing and keeps the ticket usable');

    assert((await codeOf(() => s.onboarding.complete({ ...profile, ticket: t2 }, {}, new Date(NOW.getTime() + 16 * 60_000)))) === 'ONBOARDING_TICKET_INVALID', 'google: an expired ticket is rejected');
    assert((await codeOf(() => s.onboarding.complete({ ...profile, ticket: t2, email: 'victim@example.com' }, {}, NOW))) === 'ONBOARDING_TICKET_INVALID', 'google: a body carrying an email is rejected (identity only from the ticket)');
    assert((await codeOf(() => s.onboarding.complete({ ...profile, ticket: 'f'.repeat(64) }, {}, NOW))) === 'ONBOARDING_TICKET_INVALID', 'google: an unknown ticket gets the same generic answer');

    const done = await s.onboarding.complete({ ...profile, ticket: t2 }, { ipAddress: '7.7.7.7' }, NOW);
    const created = s.db.rows('user').find((u) => u.email === 'gabi@example.com');
    assert(done.completed === true && !!created, 'google: the account is created on completion');
    assert(created?.passwordHash === undefined || created?.passwordHash === null, 'google: no password');
    assert(created?.emailVerified !== null && created?.role === 'USER' && created?.phone === '+5491123456789', 'google: verified email, USER role, normalized phone');
    assert((created?.preferences as Record<string, unknown>).dateOfBirth === '1992-03-04', 'google: birth date stored');
    assert(s.db.rows('googleOnboardingTicket').every((t) => t.consumedAt !== null), 'google: the ticket is consumed');
    assert((await codeOf(() => s.onboarding.complete({ ...profile, ticket: t2 }, {}, NOW))) === 'ONBOARDING_TICKET_INVALID', 'google: replay of a consumed ticket is rejected');
    assert(s.db.rows('commercialConsentEvent').length === 0, 'google: no consent created');
  }

  // ---- existing account / tenant / intent / concurrency
  {
    const s = build();
    const NOW = new Date('2026-12-02T12:00:00Z');
    const profile = { firstName: 'Gabi', lastName: 'Gómez', phone: '+54 9 11 2345 6789', city: 'Bariloche', dateOfBirth: '1992-03-04', signupLegalAcceptance: { documentVersionIds: ['v1'], context: 'SIGNUP' } };
    s.db.seed('user', { id: 'old', tenantId: TENANT, email: 'old@example.com', firstName: 'Original', role: 'USER', emailVerified: new Date() });
    const t = await s.onboarding.issueTicket(TENANT, 'old@example.com', NOW);
    assert((await codeOf(() => s.onboarding.complete({ ...profile, ticket: t }, {}, NOW))) === 'ONBOARDING_UNAVAILABLE', 'google: an existing account is never overwritten (409)');
    const old = s.db.rows('user').find((u) => u.id === 'old');
    assert(old?.firstName === 'Original' && s.db.rows('user').length === 2, 'google: the existing account is untouched and no duplicate is created');

    const other = build();
    other.db.seed('googleOnboardingTicket', {
      id: 'foreign', tenantId: 'tenant-b', email: 'x@example.com', tokenHash: hashOnboardingTicket('b'.repeat(64)), activeKey: 'tenant-b:x@example.com',
      createdAt: NOW, expiresAt: new Date(NOW.getTime() + 600_000),
    });
    assert((await codeOf(() => other.onboarding.complete({ ...profile, ticket: 'b'.repeat(64) }, {}, NOW))) === 'ONBOARDING_TICKET_INVALID', 'google: a ticket of another tenant is useless');

    const withIntent = build();
    const v = await withIntent.text.register({ tenantId: TENANT, channel: 'EMAIL', text: 'Acepto recibir novedades por correo.', actorUserId: 'admin' });
    const ti = await withIntent.onboarding.issueTicket(TENANT, 'intent@example.com', NOW);
    await withIntent.onboarding.complete({ ...profile, ticket: ti, commercialConsent: { email: { textVersionId: v.id } } }, {}, NOW);
    const intent = withIntent.db.rows('pendingConsentIntent')[0];
    assert(intent?.sourceChannel === 'REGISTER_GOOGLE' && intent.status === 'PENDING' && withIntent.db.rows('commercialConsentEvent').length === 0, 'google: the optional checkbox stores an intent, never a consent');

    for (const seed of [11, 23, 37]) {
      const c = build(seed);
      const tc = await c.onboarding.issueTicket(TENANT, 'race@example.com', NOW);
      const results = await Promise.all(Array.from({ length: 8 }, () => codeOf(() => c.onboarding.complete({ ...profile, ticket: tc }, { ipAddress: `6.6.6.${seed}` }, NOW))));
      assert(results.filter((r) => r === 'NO_ERROR').length === 1, `concurrency(seed ${seed}): exactly one of 8 simultaneous completions wins`);
      assert(c.db.rows('user').filter((u) => u.email === 'race@example.com').length === 1, `concurrency(seed ${seed}): a single account exists`);
    }
  }

  // ============================================================ G. Database rules re-implemented by the fake (mirrors the SQL)
  {
    const s = build();
    const NOW = new Date('2026-12-02T12:00:00Z');
    const v = await s.text.register({ tenantId: TENANT, channel: 'EMAIL', text: 'Texto', actorUserId: 'admin' });
    const intent = (over: Record<string, unknown> = {}) => ({
      id: `i${Math.random()}`, tenantId: TENANT, userId: 'admin', channel: 'EMAIL', purpose: 'COMMERCIAL_PROMOTIONS', textVersionId: v.id,
      sourceChannel: 'REGISTER_PASSWORD', status: 'PENDING', activeKey: 'admin:EMAIL:COMMERCIAL_PROMOTIONS', createdAt: NOW, expiresAt: new Date(NOW.getTime() + 86_400_000), ...over,
    });
    const fails = async (fn: () => Promise<unknown>, part: string) => {
      try {
        await fn();
        return false;
      } catch (e) {
        return (e as Error).message.includes(part);
      }
    };
    const p = s.db.prisma as never as { pendingConsentIntent: { create: (a: unknown) => Promise<{ id: string }>; update: (a: unknown) => Promise<unknown> }; googleOnboardingTicket: { create: (a: unknown) => Promise<unknown> } };
    assert(await fails(() => p.pendingConsentIntent.create({ data: intent({ expiresAt: new Date(NOW.getTime() + 31 * 86_400_000) }) }), 'window_check'), 'sql: an intent cannot live more than 30 days');
    assert(await fails(() => p.pendingConsentIntent.create({ data: intent({ channel: 'WHATSAPP' }) }), 'FK violation'), 'sql: WhatsApp intents are impossible (CHECK/FK)');
    assert(await fails(() => p.pendingConsentIntent.create({ data: intent({ status: 'CONFIRMED' }) }), 'state_check'), 'sql: an intent is born PENDING');
    const created = await p.pendingConsentIntent.create({ data: intent() });
    assert(await fails(() => p.pendingConsentIntent.create({ data: intent() }), 'unique'), 'sql: one open intent per user and channel (activeKey unique)');
    await p.pendingConsentIntent.update({ where: { id: created.id }, data: { status: 'INVALIDATED', resolutionCode: 'OPT_OUT', resolvedAt: NOW, activeKey: null } });
    assert(await fails(() => p.pendingConsentIntent.update({ where: { id: created.id }, data: { status: 'PENDING', resolutionCode: null, resolvedAt: null, activeKey: 'admin:EMAIL:COMMERCIAL_PROMOTIONS' } }), 'immutable'), 'sql: a resolved intent can never be revived');
    s.db.seed('user', { id: 'foreign-user', tenantId: 'tenant-b', email: 'f@example.com' });
    assert(await fails(() => p.pendingConsentIntent.create({ data: intent({ userId: 'foreign-user', activeKey: 'foreign-user:EMAIL:COMMERCIAL_PROMOTIONS' }) }), 'tenant'), 'sql: the intent user must belong to the same tenant');
    const ticket = (over: Record<string, unknown> = {}) => ({
      tenantId: TENANT, email: 'a@example.com', tokenHash: 'c'.repeat(64), activeKey: `${TENANT}:a@example.com`, createdAt: NOW, expiresAt: new Date(NOW.getTime() + 600_000), ...over,
    });
    assert(await fails(() => p.googleOnboardingTicket.create({ data: ticket({ expiresAt: new Date(NOW.getTime() + 16 * 60_000) }) }), 'window_check'), 'sql: a ticket cannot live more than 15 minutes');
    assert(await fails(() => p.googleOnboardingTicket.create({ data: ticket({ tokenHash: 'plain-token' }) }), 'hash_check'), 'sql: only a sha-256 hash can be stored');
    assert(await fails(() => p.googleOnboardingTicket.create({ data: ticket({ email: 'A@Example.com' }) }), 'email_check'), 'sql: ticket email is normalized');
  }

  // ============================================================ H. Static guarantees
  {
    const src = (f: string) => readFileSync(join(__dirname, '..', 'src', f), 'utf8');
    const auth = src('auth/auth.service.ts');
    const google = auth.slice(auth.indexOf('async findOrCreateFromGoogle'));
    assert(!/user\.create\(/.test(google), 'static: /auth/google never creates a user (new accounts go through the onboarding)');
    assert(!/emailVerified:\s*new Date\(\)/.test(google), 'static: /auth/google does not mark accounts verified by itself');
    const onboarding = src('auth/auth-google-onboarding.service.ts');
    assert(!/issueSessionForUser|authSessions|JwtService|refreshToken/.test(onboarding), 'static: the onboarding issues NO session');
    assert(!/console\.|logger\./i.test(onboarding), 'static: the ticket is never logged');
    const sql = readFileSync(join(__dirname, '..', 'prisma', 'migrations', '20261202160000_m3_consumer_onboarding', 'migration.sql'), 'utf8');
    const stmts = sql.split('\n').filter((l) => !l.startsWith('--')).join('\n');
    assert(!/\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE)\b\s+(INTO|"|FROM)/i.test(stmts.replace(/ON DELETE|ON UPDATE/g, '')), 'static: the migration has no DML and drops nothing');
    assert((stmts.match(/ALTER TYPE "AuditAction" ADD VALUE/g) ?? []).length === 4, 'static: exactly 4 new AuditAction values');
    for (const v of ['CONSENT_TEXT_PUBLISHED', 'CONSENT_SUPPRESSED', 'CONSENT_SUPPRESSION_LIFTED', 'CONSENT_REVOCATION_RECORDED']) {
      assert(stmts.includes(`'${v}'`), `static: AuditAction ${v} is added`);
    }
    assert(!/ALTER TABLE "(User|Contact|ContactIdentity|CommercialConsentEvent|ConsentTextVersion)"/.test(stmts), 'static: User, Contact and the ledger are not altered');
    for (const c of ['PendingConsentIntent_window_check', 'PendingConsentIntent_state_check', 'GoogleOnboardingTicket_window_check', 'GoogleOnboardingTicket_hash_check', 'pending_consent_intent_guard', 'google_onboarding_ticket_guard']) {
      assert(stmts.includes(c), `static: migration declares ${c}`);
    }
  }

  // ============================================================ I. Web guarantees (static)
  {
    const web = join(__dirname, '..', '..', 'web');
    const strip = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const files = [
      'components/auth/GoogleOnboardingForm.tsx',
      'components/auth/register/RegisterCommercialConsent.tsx',
      'components/auth/register/RegisterBuyerStep.tsx',
      'components/me/MeProfileCompletionCard.tsx',
      'components/me/MeCommercialConsentCard.tsx',
      'lib/auth/register-consumer.ts',
      'lib/auth/profile-api-errors.ts',
    ];
    for (const f of files) {
      const code = strip(readFileSync(join(web, f), 'utf8'));
      assert(!/\bfetch\(|localStorage|sessionStorage|indexedDB|document\.cookie/.test(code), `web: ${f} has no direct fetch or browser storage (repositories only)`);
    }
    const google = strip(readFileSync(join(web, 'components/auth/GoogleOnboardingForm.tsx'), 'utf8'));
    assert(/history\.replaceState\(null/.test(google) && /useRef/.test(google), 'web: the ticket is kept in memory and removed from the address bar');
    assert(!/type="password"|name="password"/.test(google), 'web: Google onboarding never asks for a password');
    const consent = strip(readFileSync(join(web, 'components/auth/register/RegisterCommercialConsent.tsx'), 'utf8'));
    assert(!/defaultChecked/.test(consent) && /checked=\{false\} disabled/.test(consent), 'web: consent boxes are never pre-checked and WhatsApp is disabled');
    const card = strip(readFileSync(join(web, 'components/me/MeCommercialConsentCard.tsx'), 'utf8'));
    assert(/useState\(false\)/.test(card) && !/useState\((true|data)/.test(card), 'web: the reconfirmation box starts unchecked and is never derived from the legacy subscription');
    const config = strip(readFileSync(join(web, 'lib/auth/config.ts'), 'utf8'));
    assert(/onboardingRequired === true/.test(config) && config.indexOf('onboardingRequired') < config.indexOf('mutableUser.accessToken'), 'web: a new Google account is redirected to the onboarding BEFORE any session data is assigned');
  }

  console.log('\nALL M3 REGISTER TESTS PASSED (in-memory Prisma; PostgreSQL NOT executed)');
}

main().catch((e) => {
  console.error('FAIL (unexpected):', e);
  process.exit(1);
});
