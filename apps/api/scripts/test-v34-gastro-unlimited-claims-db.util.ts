/**
 * V3.4-E1 — Unlimited gastro QR requests against real PostgreSQL (migration
 * `20261128120000_gastro_claim_unlimited_requests` applied).
 *
 * Proves at DB level: (discountId, email) is no longer unique, NULL requestKeys never collide,
 * the same requestKey is deduplicated even under real concurrency (P2002 path), courtesy
 * (courtesyCampaignId, email) stays unique, one use per QR at the scanner, and that requests
 * create no validation / allocation / transfer / ledger entry (G10 untouched).
 *
 * Run: pnpm --filter api run test:v34-gastro-unlimited-claims-db
 */
import { randomBytes } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { GastroDiscountClaimEmailService } from '../src/modules/gastro/gastro-discount-claim-email.service';
import { PublicGastroDiscountsService } from '../src/public/public-gastro-discounts.service';
import { ScannerGastroDiscountService } from '../src/scanner/scanner-gastro-discount.service';
import { errorOf } from './lib/courtesy-fake-db';
import { type G10Seed, withG10Db } from './lib/g10-agreements-db-seed';

let failures = 0;
function check(cond: boolean, msg: string) {
  if (!cond) {
    failures += 1;
    console.error('FAIL:', msg);
    return;
  }
  console.log('OK:', msg);
}

const hex = (n: number) => randomBytes(n).toString('hex');
const key = (n: number) => `db-req-key-${String(n).padStart(8, '0')}-${hex(4)}`;

async function publicDiscount(prisma: PrismaService, seed: G10Seed, profileId: string, eventId: string) {
  return prisma.gastroDiscount.create({
    data: {
      tenantId: seed.tenantId,
      eventId,
      gastroProfileId: profileId,
      code: `V34-${hex(4)}`,
      type: 'PERCENT',
      value: 20,
      displayTitle: 'V3.4 promo',
      status: 'ACTIVE',
      visibility: 'PUBLIC',
      validFrom: new Date('2026-01-01T03:00:00.000Z'),
      validTo: new Date('2027-12-31T23:59:59.000Z'),
      qrToken: hex(24),
      createdByOrigin: 'ADMIN',
      createdByUserId: seed.adminId,
    },
  });
}

function services(prisma: PrismaService) {
  const emails: string[] = [];
  const emailService = {
    isConfigured: () => true,
    sendTemplateResult: async (input: { to: string }) => {
      emails.push(input.to);
      return { ok: true };
    },
  };
  const audit = { logAction: async () => undefined };
  const claimEmail = new GastroDiscountClaimEmailService(emailService as never, prisma);
  const publicSvc = new PublicGastroDiscountsService(prisma, claimEmail, audit as never);
  const scannerFor = (parentProfileId: string) =>
    new ScannerGastroDiscountService(
      prisma,
      {} as never,
      {
        assertScannerCanAccessGastroDiscount: async (tenantId: string, _u: string, discountId: string) => {
          const d = await prisma.gastroDiscount.findFirst({ where: { id: discountId, tenantId } });
          if (!d || d.gastroProfileId !== parentProfileId) throw new ForbiddenException('scanner scope');
        },
      } as never,
      {} as never,
      audit as never,
    );
  return { emails, publicSvc, scannerFor };
}

async function main() {
  const result = await withG10Db(async (prisma, seed) => {
    const { emails, publicSvc, scannerFor } = services(prisma);
    const { tenantId } = seed;
    const A = await publicDiscount(prisma, seed, seed.profileA, seed.eventA);
    const B = await publicDiscount(prisma, seed, seed.profileB, seed.eventB);
    const claim = (discountId: string, email: string, requestKey: string | null) =>
      publicSvc.claim(tenantId, discountId, email, null, undefined, 'GUEST', undefined, requestKey);
    const scanA = scannerFor(seed.profileA);
    const scan = (s: ScannerGastroDiscountService, qrPayload: string) =>
      s.validate(tenantId, 'scanner-user', 'SCANNER', { qrPayload } as never);

    // ── consecutive requests, same discount + email (old DB unique would raise P2002) ──
    const r = [];
    for (let i = 0; i < 4; i++) r.push(await claim(A.id, 'Ana@V34.test', key(i)));
    const rows = await prisma.gastroDiscountClaim.findMany({ where: { discountId: A.id, email: 'ana@v34.test' } });
    check(rows.length === 4 && new Set(r.map((x) => x.claimId)).size === 4, 'DB: 4 claims for the same (discount, email)');
    check(new Set(rows.map((x) => x.qrToken)).size === 4 && new Set(rows.map((x) => x.shortCode)).size === 4, 'DB: unique qrToken + shortCode');
    check(rows.every((x) => x.emailSentAt != null) && emails.length === 4, 'DB: one email per new QR (emailSentAt set)');

    const n1 = await claim(A.id, 'ana@v34.test', null);
    const n2 = await claim(A.id, 'ana@v34.test', null);
    const nullRows = await prisma.gastroDiscountClaim.count({ where: { discountId: A.id, email: 'ana@v34.test', requestKey: null } });
    check(n1.claimId !== n2.claimId && nullRows === 2, 'DB: NULL requestKeys never collide (keyless requests)');

    // ── same submit: replay + real concurrency ──
    const k = key(50);
    const first = await claim(A.id, 'dup@v34.test', k);
    const replay = await claim(A.id, 'dup@v34.test', k);
    check(replay.claimId === first.claimId && emails.length === 7, 'DB: replay → same claim, no extra email');
    const raceKey = key(60);
    const race = await Promise.allSettled(Array.from({ length: 5 }, () => claim(A.id, 'race@v34.test', raceKey)));
    const raceRows = await prisma.gastroDiscountClaim.findMany({ where: { discountId: A.id, email: 'race@v34.test' } });
    const raceIds = new Set(race.flatMap((x) => (x.status === 'fulfilled' ? [x.value.claimId] : [])));
    check(race.every((x) => x.status === 'fulfilled'), 'DB: 5 concurrent submits with the same key all answer');
    check(raceRows.length === 1 && raceIds.size === 1 && raceIds.has(raceRows[0]!.id), 'DB: 5 concurrent same-key submits → exactly one claim');
    const dupInsert = await errorOf(() =>
      prisma.gastroDiscountClaim.create({
        data: { tenantId, discountId: A.id, email: 'race@v34.test', requestKey: raceKey, qrToken: hex(24), accessToken: hex(32), shortCode: hex(4).toUpperCase() },
      }),
    );
    check(dupInsert instanceof Prisma.PrismaClientKnownRequestError && dupInsert.code === 'P2002', 'DB: unique (discountId, email, requestKey) enforced');
    const distinct = await Promise.all([claim(A.id, 'race@v34.test', key(61)), claim(A.id, 'race@v34.test', key(62))]);
    check(distinct[0].claimId !== distinct[1].claimId, 'DB: concurrent different submits → two QRs');

    // ── scanner: one use per QR, shortCode, cross-local scope ──
    check((await scan(scanA, r[0]!.qrPayload)).status === 'VALID', 'DB scanner: QR 1 → VALID');
    check((await scan(scanA, r[0]!.qrPayload)).status === 'ALREADY_USED', 'DB scanner: QR 1 again → ALREADY_USED');
    const row2 = rows.find((x) => x.id === r[1]!.claimId)!;
    check((await scan(scanA, row2.shortCode)).status === 'VALID', 'DB scanner: QR 2 via shortCode → VALID');
    check((await scan(scanA, r[1]!.qrPayload)).status === 'ALREADY_USED', 'DB scanner: QR 2 via QR after shortCode → ALREADY_USED');
    const after = await claim(A.id, 'ana@v34.test', key(70));
    check((await scan(scanA, after.qrPayload)).status === 'VALID', 'DB: new QR after using previous ones → VALID');
    const bClaim = await claim(B.id, 'ana@v34.test', key(71));
    check((await errorOf(() => scan(scanA, bClaim.qrPayload))) instanceof ForbiddenException, 'DB scanner: local A scanner cannot redeem local B QR');
    check((await scan(scannerFor(seed.profileB), bClaim.qrPayload)).status === 'VALID', 'DB scanner: local B scanner redeems it');

    // ── G10: requests never produce economics ──
    const validations = await prisma.gastroDiscountValidation.count({ where: { discountId: { in: [A.id, B.id] } } });
    const totalClaims = await prisma.gastroDiscountClaim.count({ where: { tenantId } });
    check(validations === 4 && totalClaims > validations, `DB: validations = real redemptions only (4 of ${totalClaims} claims)`);
    check((await prisma.benefitSettlementUsageAllocation.count({ where: { tenantId } })) === 0, 'DB: no allocation created by requests or scans');
    check((await prisma.benefitSettlementTransfer.count({ where: { tenantId } })) === 0, 'DB: no transfer created');
    check((await prisma.courtesyCreditLedgerEntry.count({ where: { tenantId } })) === 0, 'DB: no ledger entry created');

    // ── courtesy uniqueness kept ──
    const courtesyDiscount = await prisma.gastroDiscount.create({
      data: { tenantId, eventId: seed.eventA, gastroProfileId: seed.profileA, code: `V34C-${hex(3)}`, type: 'PERCENT', value: 0, status: 'ACTIVE', visibility: 'COURTESY_ONLY', createdByOrigin: 'ADMIN', createdByUserId: seed.adminId },
    });
    const campaign = await prisma.gastroCourtesyCampaign.create({
      data: { tenantId, gastroProfileId: seed.profileA, discountId: courtesyDiscount.id, title: 'V3.4 cortesía', createdByUserId: seed.adminId },
    });
    const courtesyRow = (shortCode: string) => ({
      tenantId, discountId: courtesyDiscount.id, courtesyCampaignId: campaign.id, email: 'guest@v34.test',
      qrToken: hex(24), accessToken: hex(32), shortCode, type: 'COURTESY' as const,
    });
    await prisma.gastroDiscountClaim.create({ data: courtesyRow(hex(4).toUpperCase()) });
    const dupCourtesy = await errorOf(() => prisma.gastroDiscountClaim.create({ data: courtesyRow(hex(4).toUpperCase()) }));
    check(dupCourtesy instanceof Prisma.PrismaClientKnownRequestError && dupCourtesy.code === 'P2002', 'DB: (courtesyCampaignId, email) still unique');
    check((await errorOf(() => claim(courtesyDiscount.id, 'x@v34.test', key(80)))) != null, 'DB: courtesy not publicly requestable');
  });

  console.log(`\nDB integration: ${result}`);
  if (failures > 0) {
    console.error(`\n${failures} check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll V3.4-E1 unlimited claims DB checks passed.');
}

main().catch((e) => {
  console.error('UNEXPECTED:', e);
  process.exit(1);
});
