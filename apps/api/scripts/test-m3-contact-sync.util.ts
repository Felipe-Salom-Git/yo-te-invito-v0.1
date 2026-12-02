/**
 * M3-S3 — Lazy User ↔ Contact link and sync from authenticated requests, with an in-memory Prisma (NOT PostgreSQL).
 * Run: pnpm --filter api run test:m3-contact-sync
 * Real-database behaviour (row locks, READ COMMITTED visibility, SQL constraints) is NOT executed: M3 integration QA.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { ContactsLinkService } from '../src/modules/contacts/contacts-link.service';
import { ConsumerContextService } from '../src/modules/consumer-profile/consumer-context.service';
import { ConsumerContactSyncService } from '../src/modules/consumer-profile/consumer-contact-sync.service';
import { MeAccountService } from '../src/modules/me/me-account.service';
import { createContactsFakePrisma } from './contacts-fake-prisma.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function errCode(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return 'NO_ERROR';
  } catch (e) {
    const r = (e as { getResponse?: () => unknown }).getResponse?.();
    const code = r && typeof r === 'object' ? (r as { code?: string }).code : undefined;
    return code ?? (e as Error).name;
  }
}

const VERIFIED = new Date('2026-11-01T10:00:00Z');

function setup(seed = 0) {
  const db = createContactsFakePrisma({ seed });
  db.seed('tenant', { id: 't1' });
  db.seed('tenant', { id: 't2' });
  const user = (id: string, over: Record<string, unknown> = {}) =>
    db.seed('user', {
      id, tenantId: 't1', role: 'USER', status: 'ACTIVE', email: `${id}@example.com`, emailVerified: VERIFIED,
      firstName: 'Ana', lastName: 'Pérez', phone: '+5491123456789', preferences: { city: 'Bariloche', dateOfBirth: '1990-05-10', avatarUrl: 'https://img.example/a.png' },
      ...over,
    });
  user('ana');
  user('bob');
  user('unverified', { emailVerified: null });
  user('mkt', { role: 'MARKETING' });
  user('scan', { role: 'SCANNER' });
  user('tech');
  user('gone', { deletedAt: new Date() });
  user('suspended', { status: 'SUSPENDED' });
  db.seed('marketingStaffAccount', { id: 'msa', userId: 'mkt' });
  db.seed('scannerAccount', { id: 'sa', scannerUserId: 'tech' });
  const link = new ContactsLinkService(db.prisma as never);
  const ctx = new ConsumerContextService(db.prisma as never);
  const sync = new ConsumerContactSyncService(link, db.prisma as never);
  const me = new MeAccountService(db.prisma as never, ctx, sync);
  return { db, link, ctx, sync, me };
}
type S = ReturnType<typeof setup>;
const contactOf = (s: S, userId: string) => s.db.rows('contact').find((c) => c.linkedUserId === userId);
const claim = (id: string, tenantId = 't1') => ({ id, tenantId });

async function main() {
  // ============================================================ A. Context: trusted consumer only
  {
    const s = setup();
    assert((await s.ctx.resolve(claim('ana'))).id === 'ana', 'context: a consumer resolves');
    for (const [id, why] of [['mkt', 'MARKETING staff'], ['scan', 'SCANNER role'], ['tech', 'technical scanner account'], ['gone', 'deleted account'], ['suspended', 'suspended account'], ['nobody', 'unknown account']] as const) {
      assert((await errCode(() => s.ctx.resolve(claim(id)))) === 'FORBIDDEN', `context: ${why} is excluded`);
    }
    assert((await errCode(() => s.ctx.resolve(claim('ana', 't2')))) === 'FORBIDDEN', 'context: the tenant claim must match the stored tenant (no stale or forged claims)');
    assert((await errCode(() => s.ctx.resolve({}))) === 'FORBIDDEN', 'context: an empty identity is denied');
  }

  // ============================================================ B. Lazy link: only verified, only on request, no backfill
  {
    const s = setup();
    assert(s.db.rows('contact').length === 0, 'link: nothing exists before any authenticated request (no backfill)');
    const un = await s.ctx.resolve(claim('unverified'));
    const r0 = await s.sync.ensureLinked(un);
    assert(r0.status === 'SKIPPED' && s.db.rows('contact').length === 0, 'link: an unverified account gets no contact');

    const ana = await s.ctx.resolve(claim('ana'));
    const r1 = await s.sync.ensureLinked(ana);
    const c = contactOf(s, 'ana');
    assert(r1.status === 'SYNCED' && !!c, 'link: a verified account is linked on its first authenticated request');
    assert(c?.fullName === 'Ana Pérez' && c?.city === 'Bariloche' && c?.fullNameTrust === 'ACCOUNT' && c?.cityTrust === 'ACCOUNT', 'link: data mirrors User with ACCOUNT provenance');
    assert(c?.birthDate?.toISOString().slice(0, 10) === '1990-05-10', 'link: birth date mirrored as a calendar date');
    const ids = s.db.rows('contactIdentity').filter((i) => i.contactId === c?.id);
    assert(ids.some((i) => i.type === 'EMAIL' && i.verifiedAt) && ids.some((i) => i.type === 'PHONE' && i.valueNormalized === '+5491123456789'), 'link: verified email identity and the phone identity exist');
    assert(!contactOf(s, 'bob') && s.db.rows('contact').length === 1, 'link: other accounts are untouched (no backfill)');
    const before = s.db.snapshot();
    await s.sync.ensureLinked(await s.ctx.resolve(claim('ana')));
    assert(s.db.snapshot() === before, 'link: ensureLinked on an already linked account writes nothing');
    const hist = JSON.stringify(s.db.rows('contactInteraction'));
    assert(!hist.includes('Bariloche') && !hist.includes('+54911') && !hist.includes('1990-05-10'), 'history: interactions keep field NAMES only, never the personal values');
    assert(s.db.rows('commercialConsentEvent').length === 0 && s.db.rows('userMarketingPreference').length === 0, 'link: linking creates no consent and no preference');
  }

  // ============================================================ C. Identity safety
  {
    const s = setup();
    // Another person already owns the verified email identity: no merge, no change.
    s.db.seed('contact', { id: 'c-x', tenantId: 't1', linkedUserId: 'bob', linkedAt: VERIFIED, linkMethod: 'VERIFIED_ACCOUNT_EMAIL', fullName: 'Bob', fullNameTrust: 'ACCOUNT' });
    s.db.seed('contactIdentity', { id: 'i-x', tenantId: 't1', contactId: 'c-x', type: 'EMAIL', valueNormalized: 'ana@example.com', emailUniqueKey: 'ana@example.com', isPrimary: true, primaryKey: 'EMAIL', verifiedAt: VERIFIED, verifiedVia: 'ACCOUNT_EMAIL' });
    const snap = JSON.stringify(s.db.rows('contact').find((c) => c.id === 'c-x'));
    const res = await s.sync.sync(await s.ctx.resolve(claim('ana')));
    assert(res.status === 'SKIPPED' && !contactOf(s, 'ana'), 'identity: an email owned by another linked contact is a conflict (no link)');
    assert(JSON.stringify(s.db.rows('contact').find((c) => c.id === 'c-x')) === snap, 'identity: the other contact is not modified');
  }
  {
    const s = setup();
    // The phone alone is never proof: the same number on another contact does not merge or link.
    s.db.seed('contact', { id: 'c-p', tenantId: 't1' });
    s.db.seed('contactIdentity', { id: 'i-p', tenantId: 't1', contactId: 'c-p', type: 'PHONE', valueNormalized: '+5491123456789', isPrimary: true, primaryKey: 'PHONE' });
    await s.sync.sync(await s.ctx.resolve(claim('ana')));
    const mine = contactOf(s, 'ana');
    assert(!!mine && mine.id !== 'c-p' && s.db.rows('contact').find((c) => c.id === 'c-p')?.linkedUserId === null, 'identity: a shared phone never links or merges contacts');
  }
  {
    const s = setup();
    // An anonymous lead with the same email is claimed only because the account's email is VERIFIED; account data wins.
    s.db.seed('contact', { id: 'c-lead', tenantId: 't1', fullName: 'A. P.', fullNameTrust: 'CAPTURED', city: 'Cordoba', cityTrust: 'CAPTURED' });
    s.db.seed('contactIdentity', { id: 'i-lead', tenantId: 't1', contactId: 'c-lead', type: 'EMAIL', valueNormalized: 'ana@example.com', emailUniqueKey: 'ana@example.com', isPrimary: true, primaryKey: 'EMAIL' });
    await s.sync.sync(await s.ctx.resolve(claim('ana')));
    const lead = s.db.rows('contact').find((c) => c.id === 'c-lead');
    assert(lead?.linkedUserId === 'ana' && lead.city === 'Bariloche' && lead.fullName === 'Ana Pérez', 'identity: a verified account claims the lead with the same email and its data wins');
  }
  {
    const s = setup();
    // A pending (unverified) account can neither claim nor overwrite an existing contact.
    s.db.seed('contact', { id: 'c-v', tenantId: 't1', fullName: 'Original', fullNameTrust: 'CAPTURED' });
    s.db.seed('contactIdentity', { id: 'i-v', tenantId: 't1', contactId: 'c-v', type: 'EMAIL', valueNormalized: 'unverified@example.com', emailUniqueKey: 'unverified@example.com', isPrimary: true, primaryKey: 'EMAIL' });
    const res = await s.sync.sync(await s.ctx.resolve(claim('unverified')));
    const c = s.db.rows('contact').find((x) => x.id === 'c-v');
    assert(res.status === 'SKIPPED' && c?.linkedUserId === null && c.fullName === 'Original', 'identity: a pending-verification account cannot take or overwrite a contact');
  }

  // ============================================================ D. A → B → A and idempotency
  {
    const s = setup();
    const edit = async (body: Record<string, unknown>) => {
      await sleep(3);
      await s.me.patchAccount('t1', 'ana', body as never);
    };
    await s.sync.ensureLinked(await s.ctx.resolve(claim('ana')));
    assert(contactOf(s, 'ana')?.city === 'Bariloche', 'A→B→A: starts with A (Bariloche)');
    await edit({ city: 'Mendoza' });
    assert(contactOf(s, 'ana')?.city === 'Mendoza', 'A→B→A: B (Mendoza) reaches the contact');
    await edit({ city: 'Bariloche' });
    assert(contactOf(s, 'ana')?.city === 'Bariloche', 'A→B→A: going BACK to A is processed (the contact does not keep B)');
    await edit({ firstName: 'Anita', dateOfBirth: '1991-06-11' });
    const c = contactOf(s, 'ana');
    assert(c?.fullName === 'Anita Pérez' && c?.birthDate?.toISOString().slice(0, 10) === '1991-06-11', 'edit: name and birth date mirrored');
    await edit({ firstName: 'Ana', dateOfBirth: '1990-05-10' });
    assert(contactOf(s, 'ana')?.fullName === 'Ana Pérez' && contactOf(s, 'ana')?.birthDate?.toISOString().slice(0, 10) === '1990-05-10', 'A→B→A: name and birth date also return to A');
    const n = s.db.rows('contactInteraction').length;
    await edit({ city: 'Bariloche' });
    assert(s.db.rows('contactInteraction').length === n, 'idempotency: an edit that changes nothing records nothing');
    const keys = s.db.rows('contactInteraction').map((i) => i.requestKey);
    assert(new Set(keys).size === keys.length && keys.every((k) => k.startsWith('acct:ana:')), 'idempotency: every processed change used its own request key');
    // Exact replay of one key with the same payload is a replay (no second write).
    const acc = await s.ctx.resolve(claim('ana'));
    const first = await s.link.syncFromAccount({ tenantId: 't1', userId: 'ana', requestKey: s.sync.requestKeyFor(acc), defaultPhoneCountry: 'AR' });
    const again = await s.link.syncFromAccount({ tenantId: 't1', userId: 'ana', requestKey: s.sync.requestKeyFor(acc), defaultPhoneCountry: 'AR' });
    assert(first.status === 'OK' && again.status === 'OK', 'idempotency: repeated identical request is accepted');
    assert(s.db.rows('user').find((u) => u.id === 'ana')?.preferences.avatarUrl === 'https://img.example/a.png', 'edit: fields not sent (avatar) are preserved');
  }

  // ============================================================ E. A slow sync with old data never overwrites a newer version
  {
    const s = setup();
    await s.sync.ensureLinked(await s.ctx.resolve(claim('ana')));
    await sleep(3);
    const prefs = (city: string) => ({ city, dateOfBirth: '1990-05-10', avatarUrl: 'https://img.example/a.png' });
    await s.db.prisma.user.update({ where: { id: 'ana' }, data: { preferences: prefs('Salta') } });
    const stale = await s.ctx.resolve(claim('ana')); // snapshot with Salta
    const orig = (s.link as unknown as { lockAndLoad: (...a: unknown[]) => Promise<unknown> }).lockAndLoad.bind(s.link);
    let fired = false;
    (s.link as unknown as { lockAndLoad: (...a: unknown[]) => Promise<unknown> }).lockAndLoad = async (...a: unknown[]) => {
      if (!fired) {
        fired = true;
        await sleep(3);
        // A newer edit commits AFTER the sync read the account and BEFORE it locks the contact.
        await s.db.prisma.user.update({ where: { id: 'ana' }, data: { preferences: prefs('Mendoza') } });
      }
      return orig(...a);
    };
    await s.sync.sync(stale);
    assert(fired, 'stale: the newer edit was injected between the read and the lock');
    assert(contactOf(s, 'ana')?.city === 'Mendoza', 'stale: the contact ends with the NEWER version (Mendoza), not the stale one (Salta)');
  }
  for (const seed of [3, 7, 13, 29, 41, 53, 67, 89]) {
    const s = setup(seed);
    await s.sync.ensureLinked(await s.ctx.resolve(claim('ana')));
    const cities = ['Salta', 'Mendoza', 'Tucuman', 'Rosario', 'Neuquen'];
    const runs = cities.map(async (city, i) => {
      await sleep(4 * (i + 1));
      await s.me.patchAccount('t1', 'ana', { city } as never);
    });
    await Promise.all(runs);
    const user = s.db.rows('user').find((u) => u.id === 'ana');
    assert(contactOf(s, 'ana')?.city === (user?.preferences as { city: string }).city, `concurrency(seed ${seed}): after overlapping edits the contact equals the final User data`);
  }
  {
    const s = setup(17);
    const accounts = await Promise.all(['ana', 'bob'].map((id) => s.ctx.resolve(claim(id))));
    await Promise.all([...accounts, ...accounts, ...accounts].map((a) => s.sync.ensureLinked(a)));
    assert(s.db.rows('contact').filter((c) => c.linkedUserId === 'ana').length === 1 && s.db.rows('contact').filter((c) => c.linkedUserId === 'bob').length === 1, 'concurrency: simultaneous first requests create exactly one contact per account');
    assert(s.db.rows('contactIdentity').filter((i) => i.type === 'EMAIL' && i.valueNormalized === 'ana@example.com').length === 1, 'concurrency: a single email identity per account');
  }

  // ============================================================ F. PATCH /me/account validation (shared contract)
  {
    const s = setup();
    await s.sync.ensureLinked(await s.ctx.resolve(claim('ana')));
    const snap = s.db.snapshot();
    assert((await errCode(() => s.me.patchAccount('t1', 'ana', { phone: '12' } as never))) === 'PROFILE_INVALID', 'patch: an invalid new phone is rejected');
    assert((await errCode(() => s.me.patchAccount('t1', 'ana', { dateOfBirth: '2999-01-01' } as never))) === 'PROFILE_INVALID', 'patch: a future birth date is rejected');
    assert((await errCode(() => s.me.patchAccount('t1', 'ana', { dateOfBirth: '2023-02-30' } as never))) === 'PROFILE_INVALID', 'patch: a nonexistent date is rejected');
    assert(s.db.snapshot() === snap, 'patch: a rejected edit changes nothing');
    await sleep(3);
    await s.me.patchAccount('t1', 'ana', { phone: '11 5555 0000' } as never);
    assert(s.db.rows('user').find((u) => u.id === 'ana')?.phone === '+541155550000', 'patch: a national number is stored as E.164 (explicit default country AR)');
    // Existing accounts are never blocked by age: a valid but young date is stored (the commercial eligibility excludes it).
    await sleep(3);
    await s.me.patchAccount('t1', 'ana', { dateOfBirth: '2015-01-01' } as never);
    assert((s.db.rows('user').find((u) => u.id === 'ana')?.preferences as { dateOfBirth: string }).dateOfBirth === '2015-01-01', 'patch: a young birth date is accepted on an existing account (no age block)');
    // A legacy invalid value sent back unchanged does not block the edit.
    s.db.seed('user', { id: 'legacy', tenantId: 't1', email: 'legacy@example.com', emailVerified: VERIFIED, firstName: 'L', lastName: 'G', phone: '(0294) 4-15-1234-x', preferences: {} });
    assert((await errCode(() => s.me.patchAccount('t1', 'legacy', { phone: '(0294) 4-15-1234-x', city: 'Bariloche' } as never))) === 'NO_ERROR', 'patch: a legacy phone sent back unchanged never blocks the edit');
    await sleep(3);
    await s.me.patchAccount('t1', 'ana', { dateOfBirth: null } as never);
    assert((s.db.rows('user').find((u) => u.id === 'ana')?.preferences as { dateOfBirth: unknown }).dateOfBirth === null, 'patch: an explicit null clears the birth date');
  }

  // ============================================================ G. Static guarantees
  {
    const root = join(__dirname, '..', 'src');
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []));
    const offenders = walk(join(root, 'auth')).filter((f) => /syncFromAccount|ConsumerContactSync|ContactsLinkService/.test(readFileSync(f, 'utf8')));
    assert(offenders.length === 0, 'static: no authentication code links or syncs contacts (register, verifyEmail, login, Google stay untouched)');
    const sync = readFileSync(join(root, 'modules', 'consumer-profile', 'consumer-contact-sync.service.ts'), 'utf8');
    assert(!/findMany\(|deleteMany|\$queryRaw/.test(sync), 'static: the sync service has no bulk reads (no backfill, no contact queries)');
    const controllers = walk(join(root, 'modules', 'consumer-profile')).filter((f) => f.endsWith('.controller.ts'));
    assert(controllers.every((f) => /@Controller\('(public\/consent|me)'\)/.test(readFileSync(f, 'utf8'))), 'static: the only controllers are the public consent text and the authenticated /me ones (no contact query endpoint)');
  }

  console.log('\nALL M3 CONTACT SYNC TESTS PASSED (in-memory Prisma; PostgreSQL NOT executed)');
}

main().catch((e) => {
  console.error('FAIL (unexpected):', e);
  process.exit(1);
});
