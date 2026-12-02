/**
 * M2-S4 — ContactsLinkService (User ↔ Contact) with an in-memory Prisma (NOT PostgreSQL).
 * Run: pnpm --filter api run test:contacts-link
 * Real-database behaviour is NOT executed here: M2 integration QA.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ContactsCaptureService } from '../src/modules/contacts/contacts-capture.service';
import { ContactsLinkService } from '../src/modules/contacts/contacts-link.service';
import { ContactDomainError } from '../src/modules/contacts/contacts.util';
import { createContactsFakePrisma } from './contacts-fake-prisma.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
async function errCode(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return 'NO_ERROR';
  } catch (e) {
    return e instanceof ContactDomainError ? e.code : `OTHER:${(e as Error).message}`;
  }
}

type Db = ReturnType<typeof createContactsFakePrisma>;
const VERIFIED = new Date('2026-11-01T10:00:00Z');

function setup(seed = 0, opts: { failInteractionCreate?: boolean } = {}) {
  const db = createContactsFakePrisma({ seed, ...opts });
  db.seed('tenant', { id: 't1' });
  db.seed('tenant', { id: 't2' });
  const link = new ContactsLinkService(db.prisma as never);
  const capture = new ContactsCaptureService(db.prisma as never);
  return { db, link, capture };
}
function addUser(db: Db, o: Record<string, unknown> & { id: string }) {
  return db.seed('user', {
    tenantId: 't1',
    email: `${o.id}@example.com`,
    emailVerified: VERIFIED,
    firstName: 'Ana',
    lastName: 'Pérez',
    phone: null,
    preferences: null,
    ...o,
  });
}
let n = 0;
const sync = (userId: string, over: Record<string, unknown> = {}) => ({
  tenantId: 't1',
  userId,
  requestKey: `sync-${String(++n).padStart(8, '0')}`,
  defaultPhoneCountry: 'AR',
  ...over,
});
const capIn = (email: string, person: Record<string, unknown> = {}) => ({
  tenantId: 't1',
  kind: 'PROFILE_CAPTURE',
  channel: 'PROFILE',
  requestKey: `cap-${String(++n).padStart(8, '0')}`,
  defaultPhoneCountry: 'AR',
  person: { email, ...person },
});

function assertInvariants(db: Db, label: string) {
  const contacts = db.rows('contact');
  const identities = db.rows('contactIdentity');
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const emails = identities.filter((i) => i.emailUniqueKey !== null).map((i) => `${i.tenantId}|${i.emailUniqueKey}`);
  assert(new Set(emails).size === emails.length, `${label}: one active contact per email per tenant`);
  const prim = identities.filter((i) => i.isPrimary && i.retiredAt === null).map((i) => `${i.contactId}|${i.type}`);
  assert(new Set(prim).size === prim.length, `${label}: at most one active primary per type and contact`);
  assert(identities.every((i) => byId.get(i.contactId)?.tenantId === i.tenantId), `${label}: identities share the contact tenant`);
  const users = new Map(db.rows('user').map((u) => [u.id, u]));
  assert(
    contacts.every((c) => c.linkedUserId === null || users.get(c.linkedUserId)?.tenantId === c.tenantId),
    `${label}: a linked user always belongs to the contact tenant`,
  );
  assert(
    db.rows('contactInteraction').every((i) => i.actorUserId === null || users.get(i.actorUserId)?.tenantId === i.tenantId),
    `${label}: every actor belongs to the interaction tenant`,
  );
  const linked = contacts.filter((c) => c.linkedUserId !== null).map((c) => c.linkedUserId);
  assert(new Set(linked).size === linked.length, `${label}: a user is linked to at most one contact`);
  for (const c of contacts.filter((x) => x.linkedUserId !== null)) {
    const verified = identities.some((i) => i.contactId === c.id && i.type === 'EMAIL' && i.verifiedAt !== null && i.retiredAt === null);
    assert(verified, `${label}: every linked contact has an active verified email (evidence of ownership)`);
  }
}

async function main() {
  // ---- 1. New account, no contact yet ----
  {
    const { db, link } = setup();
    addUser(db, {
      id: 'u1',
      email: 'Ana@Example.com',
      phone: '+54 9 11 5555-1234',
      preferences: { city: 'Córdoba', dateOfBirth: '1990-05-17' },
    });
    const r = await link.syncFromAccount(sync('u1'));
    assert(r.status === 'OK' && r.outcome === 'ACCOUNT_LINKED' && r.changed, 'new account: contact created and linked');
    const c = db.rows('contact')[0];
    const ids = db.rows('contactIdentity');
    assert(c.linkedUserId === 'u1' && c.linkMethod === 'VERIFIED_ACCOUNT_EMAIL' && c.linkedAt, 'new account: link evidence recorded');
    assert(c.fullName === 'Ana Pérez' && c.fullNameTrust === 'ACCOUNT' && c.cityTrust === 'ACCOUNT' && c.birthDateTrust === 'ACCOUNT', 'new account: data enters with ACCOUNT trust');
    assert(c.birthDate.toISOString() === '1990-05-17T00:00:00.000Z', 'new account: birth date kept as a calendar date');
    const email = ids.find((i) => i.type === 'EMAIL')!;
    const phone = ids.find((i) => i.type === 'PHONE')!;
    assert(email.valueNormalized === 'ana@example.com' && email.verifiedVia === 'ACCOUNT_EMAIL' && email.verifiedAt?.getTime() === VERIFIED.getTime() && email.isPrimary, 'new account: email identity verified with the account evidence');
    assert(phone.verifiedAt === null && phone.valueNormalized === '+5491155551234', 'new account: the declared phone is NOT verified');
    const h = db.rows('contactInteraction');
    assert(h.length === 1 && h[0].kind === 'ACCOUNT_LINK' && h[0].sourceChannel === 'ACCOUNT' && h[0].actorUserId === 'u1', 'new account: ACCOUNT_LINK interaction by the user');
    assert(!/ana@example|Pérez|Córdoba|5555|1990/.test(JSON.stringify(h)), 'new account: history stores no values');
    assert(db.rows('user').length === 1 && db.rows("user")[0].emailVerified.getTime() === VERIFIED.getTime(), 'new account: the User row is never modified');
    assertInvariants(db, 'new account');
  }

  // ---- 2. Existing anonymous contact: linked, account data wins, anonymous phone stays unverified ----
  {
    const { db, link, capture } = setup();
    addUser(db, { id: 'u1', email: 'ana@example.com', preferences: { city: 'Rosario' } });
    const cap = await capture.capture(capIn('ana@example.com', { fullName: 'Anita X', city: 'Salta', phone: '+5491155550000' }));
    const r = await link.syncFromAccount(sync('u1'));
    assert(cap.status === 'OK' && r.status === 'OK' && r.contactId === cap.contactId && r.outcome === 'ACCOUNT_LINKED', 'existing: the anonymous contact is the one linked (no duplicate)');
    const c = db.rows('contact')[0];
    assert(db.rows('contact').length === 1 && c.fullName === 'Ana Pérez' && c.city === 'Rosario' && c.fullNameTrust === 'ACCOUNT', 'existing: ACCOUNT data replaced the anonymous data');
    const ids = db.rows('contactIdentity');
    assert(ids.find((i) => i.type === 'EMAIL')!.verifiedVia === 'ACCOUNT_EMAIL', 'existing: the email identity became verified');
    const anonPhone = ids.find((i) => i.type === 'PHONE')!;
    assert(anonPhone.verifiedAt === null && anonPhone.valueNormalized === '+5491155550000', 'existing: the anonymous phone is kept but NOT treated as verified');
    // After the link anonymous captures are restricted
    const after = await capture.capture(capIn('ana@example.com', { fullName: 'Otro', phone: '+5491155559999' }));
    assert(after.status === 'OK' && after.outcome === 'CONTACT_MATCHED_RESTRICTED' && db.rows('contactIdentity').length === 2, 'existing: later anonymous captures cannot modify or extend the linked contact');
    assert(db.rows('contact')[0].fullName === 'Ana Pérez', 'existing: the account name survives');
    assertInvariants(db, 'existing');
  }

  // ---- 3. Idempotency / no-op syncs ----
  {
    const { db, link } = setup();
    addUser(db, { id: 'u1' });
    const input = sync('u1');
    const first = await link.syncFromAccount(input);
    const before = db.snapshot();
    const replay = await link.syncFromAccount(input);
    assert(first.status === 'OK' && replay.status === 'OK' && replay.contactId === first.contactId && db.snapshot() === before, 'idempotency: replaying the same requestKey writes nothing');
    const noop = await link.syncFromAccount(sync('u1'));
    assert(noop.status === 'OK' && noop.outcome === 'ACCOUNT_SYNCED' && !noop.changed && db.snapshot() === before, 'idempotency: a sync with nothing new writes nothing (history not flooded)');
    addUser(db, { id: 'u2' });
    assert((await errCode(() => link.syncFromAccount({ ...input, userId: 'u2' }))) === 'IDEMPOTENCY_CONFLICT', 'idempotency: the same key for another user is a conflict');
    // a real change → ACCOUNT_SYNC interaction
    const u = db.rows('user').find((x) => x.id === 'u1')!;
    db.seed('user', { ...u, preferences: { city: 'Mendoza' } });
    const changed = await link.syncFromAccount(sync('u1'));
    assert(changed.status === 'OK' && changed.changed && changed.appliedFields.includes('city'), 'sync: a changed account value is applied');
    assert(db.rows('contactInteraction').at(-1)?.kind === 'ACCOUNT_SYNC', 'sync: recorded as ACCOUNT_SYNC');
    assertInvariants(db, 'idempotency');
  }

  // ---- 4. Not eligible ----
  {
    const { db, link } = setup();
    addUser(db, { id: 'unverified', emailVerified: null });
    addUser(db, { id: 'noemail', email: null });
    addUser(db, { id: 'badmail', email: 'not-an-email' });
    addUser(db, { id: 'suspended', status: 'SUSPENDED' });
    addUser(db, { id: 'deleted', deletedAt: new Date() });
    addUser(db, { id: 'mkt', role: 'MARKETING' });
    addUser(db, { id: 'scan', role: 'SCANNER' });
    addUser(db, { id: 'mkt-record', role: 'USER' });
    db.seed('marketingStaffAccount', { userId: 'mkt-record', tenantId: 't1' });
    addUser(db, { id: 'scan-record', role: 'USER' });
    db.seed('scannerAccount', { scannerUserId: 'scan-record', tenantId: 't1' });
    addUser(db, { id: 'other-tenant', tenantId: 't2' });
    const before = db.snapshot();
    const expected: Array<[string, string]> = [
      ['unverified', 'EMAIL_NOT_VERIFIED'],
      ['noemail', 'EMAIL_MISSING'],
      ['badmail', 'EMAIL_INVALID'],
      ['suspended', 'USER_INACTIVE'],
      ['deleted', 'USER_INACTIVE'],
      ['mkt', 'ROLE_EXCLUDED'],
      ['scan', 'ROLE_EXCLUDED'],
      ['mkt-record', 'STAFF_ACCOUNT'],
      ['scan-record', 'ROLE_EXCLUDED'],
      ['other-tenant', 'USER_NOT_FOUND'],
      ['ghost', 'USER_NOT_FOUND'],
    ];
    for (const [id, reason] of expected) {
      const r = await link.syncFromAccount(sync(id));
      assert(r.status === 'NOT_ELIGIBLE' && r.reason === reason, `not eligible: ${id} → ${reason}`);
    }
    assert(db.snapshot() === before, 'not eligible: nothing was written');
    // staff must not become a commercial contact through the capture path either: their account has no email identity
    assert(db.rows('contact').length === 0, 'not eligible: MARKETING / staff / SCANNER never become contacts');
  }

  // ---- 5. Conflicts and unavailable contacts ----
  {
    const { db, link, capture } = setup();
    addUser(db, { id: 'uA', email: 'a@example.com' });
    addUser(db, { id: 'uB', email: 'b@example.com' });
    await capture.capture(capIn('b@example.com', { fullName: 'B' }));
    // uB takes contact B; now uA's address changes to b@example.com (verified): it belongs to a contact linked to uB
    const rb = await link.syncFromAccount(sync('uB'));
    assert(rb.status === 'OK' && rb.outcome === 'ACCOUNT_LINKED', 'conflicts: setup — uB linked');
    const ua = db.rows('user').find((x) => x.id === 'uA')!;
    db.seed('user', { ...ua, email: 'b@example.com' });
    const before = db.snapshot();
    const r = await link.syncFromAccount(sync('uA'));
    assert(r.status === 'CONFLICT' && r.reason === 'CONTACT_LINKED_TO_OTHER_USER', 'conflicts: an email owned by a contact linked to another user is never taken over');
    assert(db.snapshot() === before, 'conflicts: no changes on conflict');
    // linked user whose new email belongs to another (unlinked) contact: no merge
    addUser(db, { id: 'uC', email: 'c@example.com' });
    await link.syncFromAccount(sync('uC'));
    await capture.capture(capIn('free@example.com', { fullName: 'Libre' }));
    const uc = db.rows('user').find((x) => x.id === 'uC')!;
    db.seed('user', { ...uc, email: 'free@example.com' });
    const before2 = db.snapshot();
    const r2 = await link.syncFromAccount(sync('uC'));
    assert(r2.status === 'CONFLICT' && r2.reason === 'EMAIL_OWNED_BY_OTHER_CONTACT' && db.snapshot() === before2, 'conflicts: contacts are never merged on an email change');
    // deleted / anonymized contact
    seedBlocked(db, 'gone@example.com', { deletedAt: new Date() });
    addUser(db, { id: 'uD', email: 'gone@example.com' });
    const r3 = await link.syncFromAccount(sync('uD'));
    assert(r3.status === 'BLOCKED_CONTACT_UNAVAILABLE', 'unavailable: a deleted contact is not revived nor duplicated');
    assertInvariants(db, 'conflicts');
  }

  // ---- 6. Verified email change on a linked account ----
  {
    const { db, link } = setup();
    addUser(db, { id: 'u1', email: 'old@example.com' });
    const first = await link.syncFromAccount(sync('u1'));
    const u = db.rows('user').find((x) => x.id === 'u1')!;
    db.seed('user', { ...u, email: 'new@example.com' });
    const r = await link.syncFromAccount(sync('u1'));
    assert(first.status === 'OK' && r.status === 'OK' && r.contactId === first.contactId && r.changed && r.appliedFields.includes('email'), 'email change: same contact keeps following the account');
    const ids = db.rows('contactIdentity').filter((i) => i.type === 'EMAIL');
    const oldI = ids.find((i) => i.valueNormalized === 'old@example.com')!;
    const newI = ids.find((i) => i.valueNormalized === 'new@example.com')!;
    assert(oldI.retiredAt !== null && oldI.emailUniqueKey === null && !oldI.isPrimary && oldI.primaryKey === null, 'email change: the old identity is retired (history kept), not deleted');
    assert(newI.retiredAt === null && newI.isPrimary && newI.verifiedVia === 'ACCOUNT_EMAIL' && newI.emailUniqueKey === 'new@example.com', 'email change: the new identity is the verified primary');
    assertInvariants(db, 'email change');
  }

  // ---- 7. Account data quality ----
  {
    const { db, link } = setup();
    addUser(db, { id: 'u1', phone: '011 5555-1234', preferences: { city: 'Salta', dateOfBirth: '2999-01-01' } });
    const noCountry = await link.syncFromAccount(sync('u1', { defaultPhoneCountry: undefined }));
    assert(noCountry.status === 'OK' && noCountry.ignoredFields.includes('phone') && noCountry.ignoredFields.includes('birthDate'), 'quality: unparseable phone and invalid birth date are ignored and reported');
    assert(db.rows('contact')[0].birthDate === null && db.rows('contactIdentity').length === 1, 'quality: nothing invalid is stored');
    const u = db.rows('user').find((x) => x.id === 'u1')!;
    db.seed('user', { ...u, preferences: {} });
    const keep = await link.syncFromAccount(sync('u1'));
    assert(keep.status === 'OK' && db.rows('contact')[0].city === 'Salta', 'quality: an empty account value never erases existing data');
    db.seed('user', { ...u, preferences: { city: 'Salta', dateOfBirth: '1992-02-29' } });
    const leap = await link.syncFromAccount(sync('u1'));
    assert(leap.status === 'OK' && leap.appliedFields.includes('birthDate') && db.rows('contact')[0].birthDate.toISOString() === '1992-02-29T00:00:00.000Z', 'quality: a 29-feb birth date is stored as such');
  }

  // ---- 8. Tenants ----
  {
    const { db, link, capture } = setup();
    addUser(db, { id: 'u1', email: 'x@example.com' });
    addUser(db, { id: 'u2', tenantId: 't2', email: 'x@example.com' });
    const c2 = await capture.capture({ ...capIn('x@example.com', { fullName: 'Del T2' }), tenantId: 't2' });
    const r1 = await link.syncFromAccount(sync('u1'));
    assert(c2.status === 'OK' && r1.status === 'OK' && r1.contactId !== c2.contactId, 'tenants: the t1 account never links to the t2 contact with the same email');
    assert(db.rows('contact').find((c) => c.id === (c2 as { contactId: string }).contactId)?.linkedUserId === null, 'tenants: the t2 contact stays untouched');
    assert((await link.syncFromAccount(sync('u2', { tenantId: 't1' }))).status === 'NOT_ELIGIBLE', 'tenants: a user cannot be synced under another tenant');
    const r2 = await link.syncFromAccount(sync('u2', { tenantId: 't2' }));
    assert(r2.status === 'OK' && r2.contactId === (c2 as { contactId: string }).contactId, 'tenants: within its own tenant the account links to its contact');
    assert((await errCode(() => link.syncFromAccount(sync('u1', { tenantId: 'nope' })))) === 'TENANT_NOT_FOUND', 'tenants: unknown tenant rejected');
    assertInvariants(db, 'tenants');
  }

  // ---- 9. Atomicity ----
  {
    const { db, link } = setup(0, { failInteractionCreate: true });
    addUser(db, { id: 'u1' });
    assert((await errCode(() => link.syncFromAccount(sync('u1')))).startsWith('OTHER:injected'), 'atomicity: the injected failure surfaces');
    assert(db.rows('contact').length === 0 && db.rows('contactIdentity').length === 0, 'atomicity: no half-linked contact remains');
  }

  // ---- 10. Concurrency ----
  for (let seed = 1; seed <= 25; seed += 1) {
    const { db, link } = setup(seed);
    addUser(db, { id: 'u1', phone: '+5491155551234', preferences: { city: 'Salta' } });
    const results = await Promise.all(Array.from({ length: 4 }, () => link.syncFromAccount(sync('u1'))));
    assert(results.every((r) => r.status === 'OK'), `sync-race[${seed}]: 4 parallel syncs all succeed`);
    assert(db.rows('contact').length === 1 && db.rows('contact')[0].linkedUserId === 'u1', `sync-race[${seed}]: one contact, linked once`);
    assert(db.rows('contactInteraction').filter((i) => i.kind === 'ACCOUNT_LINK').length === 1, `sync-race[${seed}]: exactly one ACCOUNT_LINK`);
    assert(db.rows('contactIdentity').length === 2, `sync-race[${seed}]: no duplicate identities`);
    assertInvariants(db, `sync-race[${seed}]`);
  }
  for (let seed = 1; seed <= 25; seed += 1) {
    const { db, link, capture } = setup(seed);
    addUser(db, { id: 'u1', email: 'both@example.com' });
    const [c1, s, c2] = await Promise.all([
      capture.capture(capIn('both@example.com', { fullName: 'Anon 1', phone: '+5491155550001' })),
      link.syncFromAccount(sync('u1')),
      capture.capture(capIn('both@example.com', { fullName: 'Anon 2', phone: '+5491155550002' })),
    ]);
    assert(c1.status === 'OK' && s.status === 'OK' && c2.status === 'OK', `link-vs-capture[${seed}]: all succeed`);
    const contacts = db.rows('contact');
    assert(contacts.length === 1 && contacts[0].linkedUserId === 'u1', `link-vs-capture[${seed}]: one contact, linked`);
    assert(contacts[0].fullName === 'Ana Pérez' && contacts[0].fullNameTrust === 'ACCOUNT', `link-vs-capture[${seed}]: the account name wins whatever the order`);
    assertInvariants(db, `link-vs-capture[${seed}]`);
  }

  // Email change racing with an anonymous capture of the OLD address: state read before the lock may be stale
  for (let seed = 1; seed <= 25; seed += 1) {
    const { db, link, capture } = setup(seed);
    addUser(db, { id: 'u1', email: 'old@example.com' });
    await link.syncFromAccount(sync('u1'));
    const u = db.rows('user').find((x) => x.id === 'u1')!;
    db.seed('user', { ...u, email: 'new@example.com' });
    const [s, c] = await Promise.all([
      link.syncFromAccount(sync('u1')),
      capture.capture(capIn('old@example.com', { fullName: 'Tardío', phone: '+5491155550003' })),
    ]);
    assert(s.status === 'OK' && c.status === 'OK', `email-change-race[${seed}]: both succeed`);
    const linked = db.rows('contact').filter((x) => x.linkedUserId === 'u1');
    assert(linked.length === 1 && db.rows('contact').length <= 2, `email-change-race[${seed}]: the account stays linked to one contact`);
    assert(linked[0].fullName === 'Ana Pérez', `email-change-race[${seed}]: the account name is never overwritten`);
    assertInvariants(db, `email-change-race[${seed}]`);
  }

  // ---- 11. Static guarantees ----
  const srcDir = join(__dirname, '..', 'src');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
    });
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const linkSrc = strip(readFileSync(join(srcDir, 'modules', 'contacts', 'contacts-link.service.ts'), 'utf8'));
  assert(!/\.user\s*\.\s*(update|updateMany|create|delete|upsert)\s*\(/.test(linkSrc) && !/tx\.user\.(update|create|delete)/.test(linkSrc), 'the link service never writes to User');
  assert(!/userMarketingPreference|campaign|auth\//i.test(linkSrc), 'the link service does not touch consent, campaigns or auth');
  assert(!/findMany\s*\(\s*\{\s*where:\s*\{\s*tenantId\s*\}/.test(linkSrc), 'no tenant-wide scans (no backfill shape)');
  const outside = files(srcDir).filter((f) => !f.includes(join('modules', 'contacts')) && !f.includes(join('modules', 'consumer-profile')) && /ContactsLinkService/.test(readFileSync(f, 'utf8')));
  assert(outside.length === 0, 'connected only by the M3 consumer-profile module (lazy, authenticated sync): no other flow calls the link service');
  const authDir = files(join(srcDir, 'auth')).map((f) => readFileSync(f, 'utf8')).join('\n');
  assert(!/contacts\//.test(authDir), 'auth/ does not reference the contacts module');

  console.log('\nALL CONTACT LINK TESTS PASSED (in-memory Prisma; PostgreSQL NOT executed)');
}

function seedBlocked(db: Db, email: string, flags: { deletedAt?: Date; anonymizedAt?: Date }) {
  const c = db.seed('contact', { tenantId: 't1', ...flags });
  db.seed('contactIdentity', {
    tenantId: 't1',
    contactId: c.id,
    type: 'EMAIL',
    valueNormalized: email,
    emailUniqueKey: email,
    isPrimary: true,
    primaryKey: 'EMAIL',
  });
}

main().catch((e) => {
  console.error('FAIL (exception):', e);
  process.exit(1);
});
