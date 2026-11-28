/**
 * V3.4-E1 — Gastro QR requests without a commercial cap (behavioural, in-memory fake Prisma).
 *
 * Proves that the old "one QR per (discount, email)" cap is gone while every protection stays:
 * eligibility (status / visibility / local / validity), unique tokens + shortCode, one use per
 * QR (QR and manual shortCode), scanner local scope, same-submit idempotency (`requestKey`,
 * including concurrent submits), anti-abuse window per inbox, metrics, and that a request never
 * records a validation. DB-level proof of the dropped unique: `test:gastro-discount-scan`.
 *
 * Run: pnpm --filter api run test:gastro-unlimited-claims
 */
import { ForbiddenException, HttpException, HttpStatus, NotFoundException } from '@nestjs/common';
import { normalizeGastroDiscountExpiryDate } from '@yo-te-invito/shared';
import { GASTRO_CLAIM_EMAIL_RATE_MAX } from '../src/common/gastro-claim-request.util';
import {
  FakeCourtesyDb,
  FUTURE_TO,
  TENANT,
  adminSendBody,
  errorOf,
  makeChecker,
  type Row,
} from './lib/courtesy-fake-db';

const { check, state } = makeChecker();

const DISC_A = 'cmpubdisca000000001';
const DISC_A2 = 'cmpubdisca000000002';
const DISC_B = 'cmpubdiscb000000001';

function addPublicDiscount(db: FakeCourtesyDb, id: string, profileId: string, over: Row = {}) {
  db.discounts.push({
    id,
    tenantId: TENANT,
    eventId: `evt-${profileId}`,
    gastroProfileId: profileId,
    code: id.toUpperCase(),
    type: 'PERCENT',
    value: 15,
    displayTitle: `Promo ${id}`,
    summary: 'Promo',
    detail: 'Promo',
    validityMode: 'DATE_RANGE',
    validWeekday: null,
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    validTo: new Date(FUTURE_TO),
    discountDate: new Date(FUTURE_TO),
    status: 'ACTIVE',
    visibility: 'PUBLIC',
    qrToken: `m${id}`.padEnd(48, 'm'),
    archivedAt: null,
    pendingUpdate: null,
    createdAt: new Date('2026-10-01T00:00:00.000Z'),
    updatedAt: new Date('2026-10-01T00:00:00.000Z'),
    ...over,
  });
}

/** Owner with two locals (multi-local); one public discount in A (+ a second one) and one in B. */
function world() {
  const db = new FakeCourtesyDb();
  db.addProfile('prof-a');
  db.addProfile('prof-b');
  db.addOwner('owner-1', 'prof-a');
  db.addOwner('owner-1', 'prof-b');
  db.agreements.add('prof-a');
  db.agreements.add('prof-b');
  addPublicDiscount(db, DISC_A, 'prof-a');
  addPublicDiscount(db, DISC_A2, 'prof-a');
  addPublicDiscount(db, DISC_B, 'prof-b');
  const svc = db.build();
  return { db, svc, scannerA: db.scannerFor('prof-a'), scannerB: db.scannerFor('prof-b') };
}

type World = ReturnType<typeof world>;

const claim = (w: World, discountId: string, email: string, requestKey: string | null = null) =>
  w.svc.publicSvc.claim(TENANT, discountId, email, null, undefined, 'GUEST', undefined, requestKey);

const scan = (scanner: World['scannerA'], payload: string) =>
  scanner.validate(TENANT, 'scanner-user', 'SCANNER', { qrPayload: payload } as never);

const key = (n: number) => `req-key-${String(n).padStart(12, '0')}`;
const requestedAudits = (db: FakeCourtesyDb) =>
  db.audits.filter((a) => a.action === 'GASTRO_DISCOUNT_REQUESTED').length;

async function consecutiveSameDiscount() {
  console.log('\n=== Consecutive requests: same discount + same email (old cap = 1) ===\n');
  const w = world();
  const results = [];
  for (let i = 0; i < 5; i++) results.push(await claim(w, DISC_A, 'Ana@Example.com', key(i)));
  const ids = new Set(results.map((r) => r.claimId));
  check(ids.size === 5 && w.db.claims.length === 5, '5 consecutive requests → 5 distinct claims (cap removed)');
  check(new Set(w.db.claims.map((c) => c.qrToken)).size === 5, 'every QR token is unique');
  check(new Set(w.db.claims.map((c) => c.accessToken)).size === 5, 'every accessToken is unique');
  check(new Set(w.db.claims.map((c) => c.shortCode)).size === 5, 'every shortCode is unique');
  check(new Set(results.map((r) => r.qrPayload)).size === 5, 'every response carries its own QR payload');
  check(w.db.claims.every((c) => c.email === 'ana@example.com'), 'email normalized on every claim');
  check(
    w.db.claims.every((c) => c.type === 'PUBLIC_REQUEST' && c.source === 'WEB' && c.status === 'ACTIVE'),
    'claims keep PUBLIC_REQUEST / WEB / ACTIVE',
  );
  const expectedExpiry = normalizeGastroDiscountExpiryDate(new Date(FUTURE_TO)).getTime();
  check(
    w.db.claims.every((c) => (c.expiresAt as Date).getTime() === expectedExpiry),
    'expiry still = discount validity (unchanged)',
  );
  check(w.svc.emailLog.length === 5, 'one REQUESTED email per new QR');
  check(requestedAudits(w.db) === 5, 'one GASTRO_DISCOUNT_REQUESTED audit per new QR');
  check(w.db.validations.length === 0, 'requests never record a validation (no economic usage)');

  const noKey1 = await claim(w, DISC_A, 'ana@example.com');
  const noKey2 = await claim(w, DISC_A, 'ana@example.com');
  check(noKey1.claimId !== noKey2.claimId, 'requests without requestKey (old bundles) also issue new QRs');
}

async function afterUseExpiryCancel() {
  console.log('\n=== New QR after the previous one was used / expired / cancelled ===\n');
  const w = world();
  const first = await claim(w, DISC_A, 'leo@example.com', key(1));
  const firstRow = w.db.claims.find((c) => c.id === first.claimId)!;
  check((await scan(w.scannerA, first.qrPayload)).status === 'VALID', 'first QR → VALID');

  const second = await claim(w, DISC_A, 'leo@example.com', key(2));
  check(second.claimId !== first.claimId, 'used QR no longer blocks a new request (old error removed)');
  check((await scan(w.scannerA, second.qrPayload)).status === 'VALID', 'second QR → VALID');
  check((await scan(w.scannerA, second.qrPayload)).status === 'ALREADY_USED', 'second QR re-scan → ALREADY_USED');
  check((await scan(w.scannerA, first.qrPayload)).status === 'ALREADY_USED', 'first QR still ALREADY_USED');
  check(firstRow.status === 'USED', 'first claim stays USED');

  const third = await claim(w, DISC_A, 'leo@example.com', key(3));
  const thirdRow = w.db.claims.find((c) => c.id === third.claimId)!;
  check((await scan(w.scannerA, thirdRow.shortCode)).status === 'VALID', 'manual shortCode of a new QR → VALID');
  check((await scan(w.scannerA, thirdRow.shortCode)).status === 'ALREADY_USED', 'same shortCode again → ALREADY_USED');

  const toExpire = await claim(w, DISC_A, 'leo@example.com', key(4));
  const expRow = w.db.claims.find((c) => c.id === toExpire.claimId)!;
  expRow.expiresAt = new Date('2026-01-02T02:59:59.000Z');
  check((await scan(w.scannerA, toExpire.qrPayload)).status === 'EXPIRED', 'expired QR → EXPIRED');
  const toCancel = await claim(w, DISC_A, 'leo@example.com', key(5));
  w.db.claims.find((c) => c.id === toCancel.claimId)!.status = 'CANCELLED';
  check((await scan(w.scannerA, toCancel.qrPayload)).status === 'INACTIVE', 'cancelled QR → INACTIVE');
  const afterBoth = await claim(w, DISC_A, 'leo@example.com', key(6));
  check(
    ![toExpire.claimId, toCancel.claimId].includes(afterBoth.claimId),
    'expired / cancelled QR no longer block a new request',
  );
  check(w.db.validations.length === 3, 'exactly one validation per redeemed QR (3)');
  check(w.db.validations.every((v) => v.claimId != null), 'no claimless validation created');
}

async function discountsUsersLocals() {
  console.log('\n=== Different discounts / users / locals of the same owner ===\n');
  const w = world();
  const a1 = await claim(w, DISC_A, 'x@example.com', key(1));
  const a2 = await claim(w, DISC_A2, 'x@example.com', key(1));
  const b1 = await claim(w, DISC_B, 'x@example.com', key(1));
  const other = await claim(w, DISC_A, 'y@example.com', key(1));
  check(
    new Set([a1.claimId, a2.claimId, b1.claimId, other.claimId]).size === 4,
    'same requestKey on other discounts / emails never collides (scoped)',
  );
  check(a1.locationName === 'Local prof-a' && b1.locationName === 'Local prof-b', 'each claim names its own local');
  check((await scan(w.scannerA, a2.qrPayload)).status === 'VALID', 'second discount of local A → VALID in A');
  check((await scan(w.scannerB, b1.qrPayload)).status === 'VALID', 'local B claim → VALID with the B scanner');
  const cross = await errorOf(() => scan(w.scannerB, a1.qrPayload));
  check(cross instanceof ForbiddenException, 'local B scanner cannot redeem a local A QR (scope kept)');
  const aRow = w.db.claims.find((c) => c.id === a1.claimId)!;
  check(aRow.status === 'ACTIVE' && aRow.usedAt == null, 'rejected cross-local scan leaves the QR usable');
  const crossCode = await errorOf(() => scan(w.scannerB, aRow.shortCode));
  check(crossCode instanceof ForbiddenException, 'cross-local manual shortCode also rejected');
}

async function idempotentSubmit() {
  console.log('\n=== Same submit replayed / concurrent (requestKey) ===\n');
  const w = world();
  const first = await claim(w, DISC_A, 'dup@example.com', key(7));
  const replay = await claim(w, DISC_A, 'dup@example.com', key(7));
  check(replay.claimId === first.claimId && replay.accessToken === first.accessToken, 'replay → same claim');
  check(replay.qrPayload === first.qrPayload, 'replay → same QR');
  check(w.db.claims.length === 1, 'replay creates no second claim');
  check(w.svc.emailLog.length === 1, 'replay does not send a second email');
  check(requestedAudits(w.db) === 1, 'replay does not log a second request audit');
  check(replay.emailSent === true, 'replay reports the original email delivery');

  const [c1, c2] = await Promise.all([
    claim(w, DISC_A, 'race@example.com', key(8)),
    claim(w, DISC_A, 'race@example.com', key(8)),
  ]);
  const raceRows = w.db.claims.filter((c) => c.email === 'race@example.com');
  check(c1.claimId === c2.claimId && raceRows.length === 1, 'concurrent double submit → exactly one claim');

  const [d1, d2] = await Promise.all([
    claim(w, DISC_A, 'race@example.com', key(9)),
    claim(w, DISC_A, 'race@example.com', key(10)),
  ]);
  check(d1.claimId !== d2.claimId, 'concurrent DIFFERENT submits → two legitimate QRs');
}

async function antiAbuseWindow() {
  console.log('\n=== Anti-abuse window per inbox (technical, not commercial) ===\n');
  const w = world();
  for (let i = 0; i < GASTRO_CLAIM_EMAIL_RATE_MAX; i++) {
    await claim(w, i % 2 ? DISC_A : DISC_B, 'flood@example.com', key(100 + i));
  }
  check(
    w.db.claims.length === GASTRO_CLAIM_EMAIL_RATE_MAX,
    `${GASTRO_CLAIM_EMAIL_RATE_MAX} requests inside the window succeed (far above the old cap of 1)`,
  );
  const blocked = await errorOf(() => claim(w, DISC_A, 'flood@example.com', key(999)));
  check(
    blocked instanceof HttpException && blocked.getStatus() === HttpStatus.TOO_MANY_REQUESTS,
    'next request for the same inbox inside the window → 429',
  );
  check(w.db.claims.length === GASTRO_CLAIM_EMAIL_RATE_MAX, 'blocked request creates nothing');
  const replay = await claim(w, DISC_A, 'flood@example.com', key(101));
  check(replay.claimId === w.db.claims[1]!.id, 'replay of an existing submit still answers (not rate limited)');
  const otherInbox = await claim(w, DISC_A, 'other@example.com', key(1));
  check(Boolean(otherInbox.claimId), 'another inbox is unaffected');
}

async function eligibilityKept() {
  console.log('\n=== Eligibility rules preserved ===\n');
  const w = world();
  addPublicDiscount(w.db, 'cmpending0000000001', 'prof-a', { status: 'PENDING_REVIEW' });
  addPublicDiscount(w.db, 'cmexpired0000000001', 'prof-a', {
    validTo: new Date('2026-02-01T02:59:59.000Z'),
    discountDate: new Date('2026-02-01T02:59:59.000Z'),
  });
  addPublicDiscount(w.db, 'cmnoqr0000000000001', 'prof-a', { qrToken: null });
  w.db.addProfile('prof-off', { status: 'PENDING' });
  addPublicDiscount(w.db, 'cmofflocal000000001', 'prof-off');
  check(
    (await errorOf(() => claim(w, 'cmpending0000000001', 'e@example.com'))) instanceof NotFoundException,
    'PENDING_REVIEW discount → not claimable',
  );
  const expired = await errorOf(() => claim(w, 'cmexpired0000000001', 'e@example.com'));
  check(
    expired instanceof HttpException && /finaliz/.test(JSON.stringify(expired.getResponse())),
    'expired discount → rejected (validity kept)',
  );
  check(
    (await errorOf(() => claim(w, 'cmnoqr0000000000001', 'e@example.com'))) instanceof HttpException,
    'discount without master qrToken → rejected',
  );
  check(
    (await errorOf(() => claim(w, 'cmofflocal000000001', 'e@example.com'))) instanceof NotFoundException,
    'discount of a non-ACTIVE local → not claimable',
  );
  check(w.db.claims.length === 0, 'no claim created for ineligible discounts');

  await w.svc.courtesy.sendCourtesy(TENANT, 'admin', 'ADMIN', adminSendBody({ gastroProfileId: 'prof-a' }));
  const courtesy = w.db.discounts.find((d) => d.visibility === 'COURTESY_ONLY')!;
  check(
    (await errorOf(() => claim(w, courtesy.id, 'a@example.com'))) instanceof NotFoundException,
    'courtesy (COURTESY_ONLY) is never publicly requestable',
  );
  const courtesyClaims = w.db.claims.filter((c) => c.type === 'COURTESY');
  check(courtesyClaims.length === 3, 'courtesy still creates exactly one claim per recipient');
  const dupCourtesy = await errorOf(() =>
    w.db.prisma.gastroDiscountClaim.create({
      data: { ...courtesyClaims[0]!, id: undefined, qrToken: 'q2', accessToken: 'a2', shortCode: 'ZZZ999' },
    }),
  );
  check(
    (dupCourtesy as { code?: string } | null)?.code === 'P2002',
    '(courtesyCampaignId, email) is still unique (courtesy semantics kept)',
  );
}

async function metrics() {
  console.log('\n=== Metrics: claims vs validations ===\n');
  const w = world();
  const r = [];
  for (let i = 0; i < 4; i++) r.push(await claim(w, DISC_A, 'm@example.com', key(i)));
  await scan(w.scannerA, r[0]!.qrPayload);
  await scan(w.scannerA, r[1]!.qrPayload);
  const m = await w.svc.metrics.getOperationalMetrics(TENANT, 'prof-a', DISC_A);
  check(m.claims === 4, 'claims = 4 (every request counted)');
  check(m.validations === 2 && m.usageCount === 2, 'validations = usage = 2 (only real redemptions)');
  check(m.availableClaims === 2, 'available = 2 (unused QRs)');
  const other = await w.svc.metrics.getOperationalMetrics(TENANT, 'prof-a', DISC_A2);
  check(other.claims === 0 && other.validations === 0, 'other discount metrics untouched');
}

async function main() {
  await consecutiveSameDiscount();
  await afterUseExpiryCancel();
  await discountsUsersLocals();
  await idempotentSubmit();
  await antiAbuseWindow();
  await eligibilityKept();
  await metrics();

  if (state.failures > 0) {
    console.error(`\n${state.failures} check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll V3.4-E1 unlimited gastro claim checks passed.\n');
}

main().catch((e) => {
  console.error('UNEXPECTED:', e);
  process.exit(1);
});
