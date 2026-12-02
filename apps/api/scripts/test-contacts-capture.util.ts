/**
 * M2-S3 — ContactsCaptureService with an in-memory Prisma (NOT PostgreSQL; see contacts-fake-prisma.util.ts).
 * Run: pnpm --filter api run test:contacts-capture
 * Real-database behaviour (unique indexes, CHECK, FOR UPDATE) is NOT executed here: M2 integration QA.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ContactsCaptureService } from '../src/modules/contacts/contacts-capture.service';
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

function setup(seed = 0, opts: { failInteractionCreate?: boolean } = {}) {
  const db = createContactsFakePrisma({ seed, ...opts });
  db.seed('tenant', { id: 't1' });
  db.seed('tenant', { id: 't2' });
  db.seed('tenant', { id: 't-off', isActive: false });
  db.seed('user', { id: 'u1', tenantId: 't1', email: 'u1@example.com' });
  db.seed('user', { id: 'u-t2', tenantId: 't2', email: 'u2@example.com' });
  return { db, svc: new ContactsCaptureService(db.prisma as never) };
}

let counter = 0;
const key = () => `req-${String(++counter).padStart(8, '0')}`;
const cap = (over: Record<string, unknown> = {}, person: Record<string, unknown> = {}) => ({
  tenantId: 't1',
  kind: 'PROFILE_CAPTURE',
  channel: 'PROFILE',
  requestKey: key(),
  defaultPhoneCountry: 'AR',
  person: { email: 'ana@example.com', ...person },
  ...over,
});

/** Seeds a contact with an email identity (and optional link / verification / fields), all CHECK-consistent. */
function seedContact(
  db: Db,
  o: { tenantId?: string; email: string; verified?: boolean; linkedUserId?: string; fullName?: string; trust?: 'CAPTURED' | 'ACCOUNT'; deletedAt?: Date; anonymizedAt?: Date },
) {
  const tenantId = o.tenantId ?? 't1';
  const contact = db.seed('contact', {
    tenantId,
    fullName: o.fullName ?? null,
    fullNameTrust: o.fullName ? (o.trust ?? 'CAPTURED') : null,
    linkedUserId: o.linkedUserId ?? null,
    linkedAt: o.linkedUserId ? new Date() : null,
    linkMethod: o.linkedUserId ? 'VERIFIED_ACCOUNT_EMAIL' : null,
    deletedAt: o.deletedAt ?? null,
    anonymizedAt: o.anonymizedAt ?? null,
  });
  db.seed('contactIdentity', {
    tenantId,
    contactId: contact.id,
    type: 'EMAIL',
    valueNormalized: o.email,
    emailUniqueKey: o.email,
    isPrimary: true,
    primaryKey: 'EMAIL',
    verifiedAt: o.verified ? new Date() : null,
    verifiedVia: o.verified ? 'ACCOUNT_EMAIL' : null,
  });
  return contact;
}

/** Cross-table invariants that must hold after ANY sequence of operations. */
function assertInvariants(db: Db, label: string) {
  const contacts = db.rows('contact');
  const identities = db.rows('contactIdentity');
  const interactions = db.rows('contactInteraction');
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const emailKeys = identities.filter((i) => i.emailUniqueKey !== null).map((i) => `${i.tenantId}|${i.emailUniqueKey}`);
  assert(new Set(emailKeys).size === emailKeys.length, `${label}: one active contact per email per tenant`);
  const primaries = identities.filter((i) => i.isPrimary && i.retiredAt === null).map((i) => `${i.contactId}|${i.type}`);
  assert(new Set(primaries).size === primaries.length, `${label}: at most one active primary per type and contact`);
  assert(
    identities.every((i) => byId.get(i.contactId)?.tenantId === i.tenantId) &&
      interactions.every((i) => byId.get(i.contactId)?.tenantId === i.tenantId),
    `${label}: identities and interactions share the tenant of their contact`,
  );
  const keys = interactions.map((i) => `${i.tenantId}|${i.sourceChannel}|${i.requestKey}`);
  assert(new Set(keys).size === keys.length, `${label}: one interaction per (tenant, channel, requestKey)`);
  assert(
    contacts.every((c) => !('email' in c) && !('phone' in c) && !('optIn' in c) && !('consent' in c)),
    `${label}: contacts carry no email/phone/consent columns`,
  );
}

async function main() {
  // ---- 1. Creation ----
  {
    const { db, svc } = setup();
    const r = await svc.capture(
      cap({}, { fullName: 'Ana  Pérez', phone: '011 5555-1234', city: 'Córdoba', birthDate: '1990-05-17' }),
    );
    assert(r.status === 'OK' && r.outcome === 'CONTACT_CREATED' && !r.replayed, 'create: new contact');
    const c = db.rows('contact')[0];
    const ids = db.rows('contactIdentity');
    assert(db.rows('contact').length === 1 && ids.length === 2, 'create: one contact, two identities');
    assert(c.fullName === 'Ana Pérez' && c.city === 'Córdoba' && c.fullNameTrust === 'CAPTURED' && c.birthDateTrust === 'CAPTURED', 'create: data normalized, trust CAPTURED');
    assert(c.birthDate.toISOString() === '1990-05-17T00:00:00.000Z', 'create: birth date stored as a calendar date');
    const email = ids.find((i) => i.type === 'EMAIL')!;
    const phone = ids.find((i) => i.type === 'PHONE')!;
    assert(email.valueNormalized === 'ana@example.com' && email.emailUniqueKey === 'ana@example.com' && email.verifiedAt === null && email.isPrimary, 'create: email identity unverified and primary');
    assert(phone.valueNormalized === '+541155551234' && phone.emailUniqueKey === null && phone.verifiedAt === null, 'create: phone identity E.164, unverified, no unique key');
    const hist = db.rows('contactInteraction');
    assert(hist.length === 1 && hist[0].outcome === 'CONTACT_CREATED' && hist[0].contactId === c.id, 'create: one interaction recorded');
    const dump = JSON.stringify(hist);
    assert(!/ana@example|Pérez|5555|Córdoba|1990/.test(dump), 'create: the history stores field names, never personal values');
    assert(c.linkedUserId === null, 'create: not linked to any account');
    assertInvariants(db, 'create');
  }

  // ---- 2/3. Same email: dedupe, fill-empty, no overwrite ----
  {
    const { db, svc } = setup();
    const a = await svc.capture(cap({}, { fullName: 'Ana' }));
    const b = await svc.capture(cap({}, { email: '  ANA@Example.com ', fullName: 'Beto', city: 'Rosario', birthDate: '1991-01-01' }));
    assert(a.status === 'OK' && b.status === 'OK' && a.contactId === b.contactId, 'dedupe: email in another case/spacing reuses the contact');
    assert(b.status === 'OK' && b.outcome === 'CONTACT_MATCHED', 'dedupe: outcome MATCHED');
    const c = db.rows('contact')[0];
    assert(db.rows('contact').length === 1, 'dedupe: still one contact');
    assert(c.fullName === 'Ana', 'contradiction: the first name is NOT overwritten by a later anonymous capture');
    assert(b.status === 'OK' && b.ignoredFields.includes('fullName') && b.appliedFields.includes('city') && b.appliedFields.includes('birthDate'), 'contradiction: empty fields filled, conflicting one reported as ignored');
    assert(c.city === 'Rosario' && c.cityTrust === 'CAPTURED', 'fill-empty: city taken');
    const c3 = await svc.capture(cap({}, { fullName: 'Carla', city: 'Salta' }));
    assert(c3.status === 'OK' && c3.ignoredFields.includes('city') && db.rows('contact')[0].city === 'Rosario', 'contradiction: a third capture cannot overwrite either');
    assert(db.rows('contactInteraction').length === 3, 'history is cumulative (3 interactions, 1 contact)');
    assert(!/Beto|Carla|Salta/.test(JSON.stringify(db.rows('contactInteraction'))), 'history never stores the conflicting values');
    assertInvariants(db, 'dedupe');
  }

  // ---- 4/5. Shared phones never merge ----
  {
    const { db, svc } = setup();
    const a = await svc.capture(cap({}, { email: 'a@example.com', phone: '+54 9 11 5555-1234' }));
    const b = await svc.capture(cap({}, { email: 'b@example.com', phone: '011 15 5555 1234' }));
    assert(a.status === 'OK' && b.status === 'OK' && a.contactId !== b.contactId, 'phone: same number + different emails → two contacts');
    assert(b.status === 'OK' && b.possibleDuplicateContactIds.length === 1 && b.possibleDuplicateContactIds[0] === (a as { contactId: string }).contactId, 'phone: the sharer is reported as a possible duplicate, never merged');
    const sharedPhones = db.rows('contactIdentity').filter((i) => i.type === 'PHONE' && i.valueNormalized === '+5491155551234');
    assert(sharedPhones.length === 2 && sharedPhones.every((i) => i.isPrimary), 'phone: both contacts keep an independent primary identity with the same number');
    const n1 = await svc.capture(cap({}, { email: undefined, phone: '+5491155559999', fullName: 'Sin Email 1' }));
    const n2 = await svc.capture(cap({}, { email: undefined, phone: '+5491155559999', fullName: 'Sin Email 2' }));
    assert(n1.status === 'OK' && n2.status === 'OK' && n1.contactId !== n2.contactId, 'no-email: the same phone never merges two contacts');
    assert(n2.status === 'OK' && n2.possibleDuplicateContactIds.includes((n1 as { contactId: string }).contactId), 'no-email: reported as possible duplicate only');
    assert(db.rows('contact').length === 4, 'no-email: four independent contacts');
    // retry with the same requestKey must not create a third
    const rk = key();
    const r1 = await svc.capture(cap({ requestKey: rk }, { email: undefined, phone: '+5491155558888' }));
    const r2 = await svc.capture(cap({ requestKey: rk }, { email: undefined, phone: '+5491155558888' }));
    assert(r1.status === 'OK' && r2.status === 'OK' && r2.replayed && r1.contactId === r2.contactId, 'no-email: a repeated requestKey is a replay');
    assert(db.rows('contact').length === 5, 'no-email: the replay created nothing');
    assertInvariants(db, 'phones');
  }

  // ---- 6. Phones attached to an unverified contact are capped, primary stays unique ----
  {
    const { db, svc } = setup();
    await svc.capture(cap({}, { phone: '+5491155550001' }));
    for (let i = 2; i <= 5; i += 1) await svc.capture(cap({}, { phone: `+549115555000${i}` }));
    const sixth = await svc.capture(cap({}, { phone: '+5491155550006' }));
    assert(sixth.status === 'OK' && sixth.ignoredFields.includes('phone'), 'cap: the 6th phone is ignored');
    const phones = db.rows('contactIdentity').filter((i) => i.type === 'PHONE');
    assert(phones.length === 5 && phones.filter((p) => p.isPrimary).length === 1, 'cap: 5 phones, exactly one primary');
    const again = await svc.capture(cap({}, { phone: '+5491155550002' }));
    assert(again.status === 'OK' && !again.ignoredFields.includes('phone') && db.rows('contactIdentity').length === 6, 'cap: an already-known phone is not a conflict and adds nothing');
    assertInvariants(db, 'cap');
  }

  // ---- 7/8. Idempotency ----
  {
    const { db, svc } = setup();
    const input = cap({}, { fullName: 'Ana', phone: '+5491155551234' });
    const first = await svc.capture(input);
    const before = db.snapshot();
    const replay = await svc.capture(input);
    assert(first.status === 'OK' && replay.status === 'OK' && replay.replayed && replay.contactId === first.contactId && replay.outcome === first.outcome, 'idempotency: identical retry returns the original result');
    assert(db.snapshot() === before, 'idempotency: the replay wrote nothing');
    const differing = await errCode(() => svc.capture({ ...input, person: { ...(input.person as object), fullName: 'Otra' } }));
    assert(differing === 'IDEMPOTENCY_CONFLICT' && db.snapshot() === before, 'idempotency: same key + different payload → conflict, no writes');
    const otherChannel = await svc.capture({ ...input, channel: 'ACTIVITY_FORM' });
    assert(otherChannel.status === 'OK' && !otherChannel.replayed, 'idempotency: the key is scoped per channel');
    const otherTenant = await svc.capture({ ...input, tenantId: 't2' });
    assert(otherTenant.status === 'OK' && !otherTenant.replayed && otherTenant.contactId !== (first as { contactId: string }).contactId, 'idempotency: the key is scoped per tenant');
    assertInvariants(db, 'idempotency');
  }

  // ---- 9. Tenant isolation ----
  {
    const { db, svc } = setup();
    const a = await svc.capture(cap({ tenantId: 't1' }, { email: 'same@example.com' }));
    const b = await svc.capture(cap({ tenantId: 't2' }, { email: 'same@example.com' }));
    assert(a.status === 'OK' && b.status === 'OK' && a.contactId !== b.contactId, 'tenants: the same email is a different contact per tenant');
    assert(db.rows('contact').filter((c) => c.tenantId === 't2').length === 1, 'tenants: nothing leaked across');
    const before = db.snapshot();
    assert((await errCode(() => svc.capture(cap({ tenantId: 'nope' })))) === 'TENANT_NOT_FOUND', 'tenants: unknown tenant rejected');
    assert((await errCode(() => svc.capture(cap({ tenantId: 't-off' })))) === 'TENANT_NOT_FOUND', 'tenants: inactive tenant rejected');
    assert((await errCode(() => svc.capture(cap({ actorUserId: 'u-t2' })))) === 'ACTOR_TENANT_MISMATCH', 'tenants: actor of another tenant rejected');
    assert((await errCode(() => svc.capture(cap({ actorUserId: 'ghost' })))) === 'ACTOR_TENANT_MISMATCH', 'tenants: unknown actor rejected');
    assert(db.snapshot() === before, 'tenants: rejected requests wrote nothing');
    const ok = await svc.capture(cap({ actorUserId: 'u1' }, { email: 'actor@example.com' }));
    assert(ok.status === 'OK' && db.rows('contactInteraction').at(-1)?.actorUserId === 'u1', 'tenants: a same-tenant actor is recorded');
  }

  // ---- 10. Verified / linked contacts are protected ----
  {
    const { db, svc } = setup();
    const linked = seedContact(db, { email: 'linked@example.com', verified: true, linkedUserId: 'u1', fullName: 'Titular Real', trust: 'ACCOUNT' });
    const before = db.rows('contact')[0];
    const r = await svc.capture(cap({}, { email: 'linked@example.com', fullName: 'Impostor', phone: '+5491155557777', city: 'Mendoza', birthDate: '1980-01-01' }));
    assert(r.status === 'OK' && r.outcome === 'CONTACT_MATCHED_RESTRICTED' && r.contactId === linked.id, 'restricted: matched but protected');
    assert(JSON.stringify(db.rows('contact')[0]) === JSON.stringify(before), 'restricted: the contact row is untouched (no overwrite of account data)');
    assert(db.rows('contactIdentity').length === 1, 'restricted: no new identity is attached to a verified holder');
    assert(r.status === 'OK' && ['fullName', 'phone', 'city', 'birthDate'].every((f) => r.ignoredFields.includes(f as never)) && r.appliedFields.length === 0, 'restricted: everything reported as ignored');
    assert(db.rows('contactInteraction').length === 1, 'restricted: the inquiry is still recorded in the history');
    // verified identity without link
    const v = seedContact(db, { email: 'verified@example.com', verified: true });
    const r2 = await svc.capture(cap({}, { email: 'verified@example.com', fullName: 'X' }));
    assert(r2.status === 'OK' && r2.outcome === 'CONTACT_MATCHED_RESTRICTED' && r2.contactId === v.id && db.rows('contact').find((c) => c.id === v.id)?.fullName === null, 'restricted: a verified email also protects an unlinked contact');
    // ACCOUNT-trust field on an otherwise unverified contact is never overwritten either
    const t = seedContact(db, { email: 'trust@example.com', fullName: 'Desde Cuenta', trust: 'ACCOUNT' });
    const r3 = await svc.capture(cap({}, { email: 'trust@example.com', fullName: 'Anónimo' }));
    assert(r3.status === 'OK' && r3.ignoredFields.includes('fullName') && db.rows('contact').find((c) => c.id === t.id)?.fullName === 'Desde Cuenta', 'restricted: ACCOUNT-trust data survives anonymous captures');
    assertInvariants(db, 'restricted');
  }

  // ---- 11. Deleted / anonymized contacts are never reused or duplicated silently ----
  {
    const { db, svc } = setup();
    seedContact(db, { email: 'gone@example.com', deletedAt: new Date() });
    seedContact(db, { email: 'anon@example.com', anonymizedAt: new Date() });
    const before = db.snapshot();
    for (const email of ['gone@example.com', 'anon@example.com']) {
      const r = await svc.capture(cap({}, { email }));
      assert(r.status === 'BLOCKED_CONTACT_UNAVAILABLE', `unavailable: ${email} is reported, not reused`);
    }
    assert(db.snapshot() === before, 'unavailable: nothing written (no revival, no duplicate contact)');
  }

  // ---- 12. Invalid input never writes ----
  {
    const { db, svc } = setup();
    const before = db.snapshot();
    for (const [label, input] of [
      ['bad email', cap({}, { email: 'nope' })],
      ['national phone without country', cap({ defaultPhoneCountry: undefined }, { email: undefined, phone: '011 5555-1234' })],
      ['future birth date', cap({}, { birthDate: '2999-01-01' })],
      ['no identity', cap({}, { email: undefined, fullName: 'Solo Nombre' })],
      ['unknown field', cap({}, { consent: true })],
      ['reserved channel', cap({ channel: 'ACCOUNT' })],
    ] as const) {
      assert((await errCode(() => svc.capture(input))) === 'INVALID_INPUT', `invalid: ${label}`);
    }
    assert(db.snapshot() === before, 'invalid: nothing written');
  }

  // ---- 13. Atomicity: a failure after the contact was created rolls everything back ----
  {
    const { db, svc } = setup(0, { failInteractionCreate: true });
    const code = await errCode(() => svc.capture(cap({}, { phone: '+5491155551234' })));
    assert(code.startsWith('OTHER:injected'), 'atomicity: the injected failure surfaces');
    assert(db.rows('contact').length === 0 && db.rows('contactIdentity').length === 0, 'atomicity: no orphan contact or identity remains');
  }

  // ---- 14. Concurrency, many interleavings ----
  const SEEDS = 25;
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    // same email, different request keys, distinct phones
    const { db, svc } = setup(seed);
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) => svc.capture(cap({}, { email: 'race@example.com', phone: `+549115556000${i}`, fullName: `Nombre ${i}` }))),
    );
    const ok = results.filter((r) => r.status === 'OK');
    const contacts = db.rows('contact');
    assert(ok.length === 6 && contacts.length === 1, `race[${seed}]: 6 parallel captures of one email → exactly 1 contact`);
    assert(ok.filter((r) => r.status === 'OK' && r.outcome === 'CONTACT_CREATED').length === 1, `race[${seed}]: exactly one creator`);
    assert(db.rows('contactInteraction').length === 6, `race[${seed}]: every capture left its interaction`);
    const phones = db.rows('contactIdentity').filter((i) => i.type === 'PHONE');
    assert(phones.length === 5 && phones.filter((p) => p.isPrimary).length === 1, `race[${seed}]: phone cap and single primary hold`);
    assert(contacts[0].fullName?.startsWith('Nombre ') === true, `race[${seed}]: one name won, none overwrote`);
    assertInvariants(db, `race[${seed}]`);
  }
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    // same requestKey + same payload in parallel → one write, the rest replay
    const { db, svc } = setup(seed);
    const input = cap({}, { email: 'dup@example.com', fullName: 'Dup' });
    const results = await Promise.all(Array.from({ length: 4 }, () => svc.capture(input)));
    const ok = results.filter((r) => r.status === 'OK') as Array<{ replayed: boolean; contactId: string }>;
    assert(ok.length === 4 && ok.filter((r) => !r.replayed).length === 1, `same-key[${seed}]: exactly one real write, three replays`);
    assert(new Set(ok.map((r) => r.contactId)).size === 1 && db.rows('contact').length === 1 && db.rows('contactInteraction').length === 1, `same-key[${seed}]: one contact, one interaction`);
    assertInvariants(db, `same-key[${seed}]`);
  }
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    // same requestKey with different payloads in parallel → one wins, the others conflict
    const { db, svc } = setup(seed);
    const k = key();
    const settled = await Promise.allSettled(
      ['A', 'B', 'C'].map((n) => svc.capture(cap({ requestKey: k }, { email: `ck${n}@example.com`, fullName: n }))),
    );
    const won = settled.filter((s) => s.status === 'fulfilled').length;
    const conflicts = settled.filter((s) => s.status === 'rejected' && (s.reason as ContactDomainError).code === 'IDEMPOTENCY_CONFLICT').length;
    assert(won === 1 && conflicts === 2, `key-clash[${seed}]: 1 winner and 2 idempotency conflicts (got ${won}/${conflicts})`);
    assert(db.rows('contact').length === 1 && db.rows('contactInteraction').length === 1, `key-clash[${seed}]: the losers left nothing behind`);
    assertInvariants(db, `key-clash[${seed}]`);
  }
  for (let seed = 1; seed <= 10; seed += 1) {
    // no-email captures in parallel never merge
    const { db, svc } = setup(seed);
    await Promise.all(Array.from({ length: 5 }, (_, i) => svc.capture(cap({}, { email: undefined, phone: '+5491155551111', fullName: `P${i}` }))));
    assert(db.rows('contact').length === 5, `phone-race[${seed}]: five parallel no-email captures → five contacts`);
    assertInvariants(db, `phone-race[${seed}]`);
  }

  // ---- 15. Static guarantees ----
  const srcDir = join(__dirname, '..', 'src');
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
    });
  const contactSources = files(join(srcDir, 'modules', 'contacts')).map((f) => readFileSync(f, 'utf8'));
  // Comments are stripped: the rules are about code, and the docs legitimately mention campaigns/consent.
  const joined = contactSources
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert(!/contactInteraction\s*\.\s*(update|updateMany|delete|deleteMany|upsert)\s*\(/.test(joined), 'append-only: the services never update or delete interactions');
  assert(!/\b(contact|contactIdentity)\s*\.\s*(delete|deleteMany)\s*\(/.test(joined), 'no physical deletion of contacts or identities');
  assert(!/userMarketingPreference|adminCampaign|campaign|EmailQueue|sendEmail|BullMQ|@InjectQueue/i.test(joined), 'no coupling with consent, campaigns or sending');
  // M5.2 (D-MKT-55): the Marketing external-contacts module is the second planned consumer, and only of the CAPTURE service.
  const outside = files(srcDir).filter((f) => !f.includes(join('modules', 'contacts')) && !f.includes(join('modules', 'consumer-profile')) && !f.includes(join('modules', 'marketing-external-contacts')) && !f.includes(join('modules', 'double-opt-in')) && /ContactsCaptureService|ContactsLinkService/.test(readFileSync(f, 'utf8')));
  assert(outside.length === 0, 'connected only by the M3 consumer-profile module (lazy, authenticated sync) and the M5.2 external-contacts and double-opt-in modules (capture only): no other flow calls the contact services');
  const external = [...files(join(srcDir, 'modules', 'marketing-external-contacts')), ...files(join(srcDir, 'modules', 'double-opt-in'))].filter((f) => /ContactsLinkService/.test(readFileSync(f, 'utf8')));
  assert(external.length === 0, 'the external-contacts and double-opt-in modules never link accounts (ContactsLinkService is not used there)');
  const app = readFileSync(join(srcDir, 'app.module.ts'), 'utf8');
  assert(/ContactsModule/.test(app), 'the module is registered (providers only)');
  assert(files(join(srcDir, 'modules', 'contacts')).every((f) => !/controller/i.test(f)), 'no controller: no HTTP surface');
  const campaignAudience = readFileSync(join(srcDir, 'modules', 'admin-campaigns', 'campaign-audience.service.ts'), 'utf8');
  assert(!/contact/i.test(campaignAudience.replace(/CONTENT_CLAIMANTS|contactEmail/gi, '')), 'campaign audiences never read contacts');

  console.log('\nALL CONTACT CAPTURE TESTS PASSED (in-memory Prisma; PostgreSQL NOT executed)');
}

main().catch((e) => {
  console.error('FAIL (exception):', e);
  process.exit(1);
});
