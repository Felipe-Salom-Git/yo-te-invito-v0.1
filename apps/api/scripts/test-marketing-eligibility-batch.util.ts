/**
 * M4-S2 (D-MKT-36) — Equivalence between CommercialEligibilityService (individual) and ContactEligibilityBatchService (lots),
 * plus the query budget (no N+1). In-memory Prisma, NOT PostgreSQL.
 * Run: pnpm --filter api run test:marketing-eligibility-batch
 */
import { CommercialEligibilityService } from '../src/modules/consent/commercial-eligibility.service';
import { ContactEligibilityBatchService } from '../src/modules/marketing-contacts/contact-eligibility-batch.service';
import { VERIFIED, base, grant, req, setup, withText } from './consent-fixture.util';
import { readFacade } from './marketing-read-fake.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}

const REF = new Date('2026-12-02T15:00:00Z');
const db = (s: ReturnType<typeof setup>) => s.db.prisma as any;

/** Deterministic PRNG so a failure is reproducible. */
function rng(seed: number) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 2 ** 32;
  };
}

function addPerson(s: ReturnType<typeof setup>, id: string, over: { birth?: string | null; linked?: boolean; verified?: boolean; tenantId?: string } = {}) {
  const tenantId = over.tenantId ?? 't1';
  const linked = over.linked ?? true;
  if (linked) s.db.seed('user', { id: `u-${id}`, tenantId, role: 'USER', email: `${id}@example.com`, emailVerified: VERIFIED });
  s.db.seed('contact', {
    id: `c-${id}`, tenantId, fullName: `Persona ${id}`, fullNameTrust: 'ACCOUNT', birthDateTrust: over.birth === null ? null : 'ACCOUNT', birthDate: over.birth === null ? null : new Date(`${over.birth ?? '1990-05-10'}T00:00:00Z`),
    ...(linked ? { linkedUserId: `u-${id}`, linkedAt: VERIFIED, linkMethod: 'VERIFIED_EMAIL' } : {}),
  });
  s.db.seed('contactIdentity', {
    id: `i-${id}`, tenantId, contactId: `c-${id}`, type: 'EMAIL', valueNormalized: `${id}@example.com`, emailUniqueKey: `${id}@example.com`, isPrimary: true, primaryKey: 'EMAIL',
    ...(over.verified === false ? {} : { verifiedAt: VERIFIED, verifiedVia: 'ACCOUNT_EMAIL' }),
  });
}

let compared = 0;
async function compare(s: ReturnType<typeof setup>, ids: string[], label: string) {
  const individual = new CommercialEligibilityService(s.db.prisma as never);
  const batch = new ContactEligibilityBatchService(s.db.prisma as never);
  for (const channel of ['EMAIL', 'WHATSAPP'] as const) {
    const map = await batch.evaluate('t1', ids, [channel], REF);
    for (const id of ids) {
      const one = await individual.evaluate('t1', id, channel, REF);
      const many = map.get(id)?.[channel]?.result;
      compared += 1;
      const same = JSON.stringify(one) === JSON.stringify(many);
      if (!same) {
        console.error('individual', JSON.stringify(one), '\nbatch     ', JSON.stringify(many));
        assert(false, `${label}: ${id}/${channel} differs`);
      }
    }
  }
}

async function main() {
  // ============================================================ A. Hand-made scenario matrix
  {
    const s = setup();
    const v = await withText(s);
    const ids = ['c-ana', 'c-bob', 'c-lead', 'c-other', 'c-missing'];

    // pre-consent states
    await compare(s, ids, 'initial (no consent, unverified lead, foreign tenant, unknown id)');

    await s.consent.requestConsent(req(v.id));
    await compare(s, ids, 'pending request');
    await s.consent.grantConsent(grant(v.id));
    await compare(s, ids, 'granted');
    await s.consent.revokeConsent(base({ actorType: 'SUBJECT', actorUserId: 'ana' }));
    await compare(s, ids, 'revoked');
    await s.consent.grantConsent(grant(v.id));
    await s.consent.suppress(base({ actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'ADMIN_DO_NOT_CONTACT' }));
    await compare(s, ids, 'suppressed');
    await s.consent.liftSuppression(base({ actorUserId: 'admin', reasonCode: 'SUPPRESSION_ERROR' }));
    await compare(s, ids, 'suppression lifted (old grant stays void)');
    await s.consent.grantConsent(grant(v.id));
    await compare(s, ids, 'granted again after the lift');

    // legacy preference: opt-in alone never grants; opt-out after the grant revokes it
    s.db.seed('userMarketingPreference', { id: 'pref-bob', tenantId: 't1', userId: 'bob', emailOptIn: true, emailOptInAt: VERIFIED });
    await compare(s, ids, 'legacy opt-in without reconfirmation (LEGACY_UNVERIFIED)');
    s.db.seed('userMarketingPreference', { id: 'pref-ana', tenantId: 't1', userId: 'ana', emailOptIn: false, emailOptOutAt: new Date('2026-12-02T10:00:00Z') });
    await compare(s, ids, 'legacy opt-out after a grant');

    // ages
    const setBirth = (id: string, b: string | null) => db(s).contact.update({ where: { id }, data: { birthDate: b ? new Date(`${b}T00:00:00Z`) : null, birthDateTrust: b ? 'ACCOUNT' : null } });
    await setBirth('c-ana', '2012-03-04');
    await compare(s, ids, 'minor');
    await setBirth('c-ana', null);
    await compare(s, ids, 'unknown age');
    await setBirth('c-ana', '2008-12-02');
    await compare(s, ids, 'exactly 18 today');
    await setBirth('c-ana', '1990-05-10');

    // accounts
    await db(s).user.update({ where: { id: 'ana' }, data: { status: 'SUSPENDED' } });
    await compare(s, ids, 'inactive linked account');
    await db(s).user.update({ where: { id: 'ana' }, data: { status: 'ACTIVE', role: 'MARKETING' } });
    await compare(s, ids, 'excluded role');
    await db(s).user.update({ where: { id: 'ana' }, data: { role: 'USER' } });
    await db(s).contact.update({ where: { id: 'c-bob' }, data: { linkedUserId: 'mkt' } });
    await compare(s, ids, 'contact linked to a staff account');
    await db(s).contact.update({ where: { id: 'c-bob' }, data: { linkedUserId: 'scan' } });
    await compare(s, ids, 'contact linked to a scanner account');
    s.db.seed('scannerAccount', { id: 'sa1', scannerUserId: 'scan' });
    await compare(s, ids, 'scanner account row');
    await db(s).contact.update({ where: { id: 'c-bob' }, data: { linkedUserId: 'ghost' } });
    await compare(s, ids, 'linked account missing');
    await db(s).contact.update({ where: { id: 'c-bob' }, data: { linkedUserId: 'bob' } });

    // contact states and identities
    await db(s).contact.update({ where: { id: 'c-lead' }, data: { deletedAt: new Date('2026-11-30') } });
    await compare(s, ids, 'deleted contact');
    await db(s).contact.update({ where: { id: 'c-lead' }, data: { deletedAt: null, anonymizedAt: new Date('2026-11-30'), fullName: null, fullNameTrust: null, birthDate: null, birthDateTrust: null } });
    await compare(s, ids, 'anonymized contact');
    await db(s).contactIdentity.update({ where: { id: 'i-ana' }, data: { retiredAt: new Date('2026-11-30'), emailUniqueKey: null, isPrimary: false, primaryKey: null } });
    await compare(s, ids, 'primary email identity retired');
  }

  // ============================================================ B. Randomized ledger histories (reproducible seeds)
  for (const seed of [1, 7, 42]) {
    const s = setup();
    const v = await withText(s);
    const rand = rng(seed);
    const ids: string[] = [];
    for (let i = 0; i < 30; i++) {
      const id = `p${i}`;
      const kind = rand();
      addPerson(s, id, { birth: kind < 0.1 ? '2015-01-01' : kind < 0.2 ? null : '1988-06-01', linked: rand() > 0.15, verified: rand() > 0.1 });
      ids.push(`c-${id}`);
      for (let step = 0; step < Math.floor(rand() * 6); step++) {
        const op = Math.floor(rand() * 5);
        try {
          if (op === 0) await s.consent.requestConsent(req(v.id, { contactId: `c-${id}` }));
          if (op === 1) await s.consent.grantConsent(grant(v.id, { contactId: `c-${id}`, actorUserId: `u-${id}` }));
          if (op === 2) await s.consent.revokeConsent(base({ contactId: `c-${id}`, actorType: 'SUBJECT', actorUserId: `u-${id}` }));
          if (op === 3) await s.consent.suppress(base({ contactId: `c-${id}`, actorType: 'ADMIN', actorUserId: 'admin', reasonCode: 'ADMIN_DO_NOT_CONTACT' }));
          if (op === 4) await s.consent.liftSuppression(base({ contactId: `c-${id}`, actorUserId: 'admin', reasonCode: 'SUPPRESSION_ERROR' }));
        } catch {
          /* the ledger refuses impossible transitions; the resulting state is what matters */
        }
      }
      if (rand() < 0.2) s.db.seed('userMarketingPreference', { id: `pref-${id}`, tenantId: 't1', userId: `u-${id}`, emailOptIn: rand() > 0.5, emailOptOutAt: rand() > 0.5 ? new Date('2026-12-02T10:00:00Z') : null });
    }
    await compare(s, ids, `random history seed ${seed}`);
  }

  // ============================================================ C. Query budget: no N+1
  {
    const s = setup();
    const v = await withText(s);
    const facade = readFacade(s.db);
    const batch = new ContactEligibilityBatchService(facade.prisma as never);
    const make = (n: number) => {
      const ids: string[] = [];
      for (let i = 0; i < n; i++) {
        addPerson(s, `q${n}-${i}`);
        ids.push(`c-q${n}-${i}`);
      }
      return ids;
    };
    void v;
    const few = make(5);
    const many = make(300);
    facade.stats.reset();
    await batch.evaluate('t1', few, ['EMAIL', 'WHATSAPP'], REF);
    const small = facade.stats.calls;
    facade.stats.reset();
    const map = await batch.evaluate('t1', many, ['EMAIL', 'WHATSAPP'], REF);
    assert(map.size === 300 && facade.stats.calls === small, `evaluating 300 contacts costs the same number of queries as 5 (${small}), not 300×`);
    assert(small <= 11, `constant query budget per lot (${small} ≤ 11 for 2 channels)`);
    const tenants = (await batch.evaluate('t2', ['c-ana'], ['EMAIL'], REF)).get('c-ana')?.EMAIL?.result;
    assert(tenants?.eligible === false && tenants.reasons.includes('CONTACT_NOT_FOUND'), 'a contact of another tenant is simply not found by the batch evaluator');
  }

  assert(compared > 300, `the individual and the batch evaluators returned IDENTICAL decisions and reasons on ${compared} contact/channel evaluations`);
  console.log('\nALL MARKETING ELIGIBILITY BATCH TESTS PASSED (in-memory Prisma; PostgreSQL NOT executed)');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
