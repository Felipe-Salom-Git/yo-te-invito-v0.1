/**
 * V3.4-E1 — Web helpers for unlimited gastro QR requests: "request another QR" link, per-submit
 * idempotency key (accepted by the shared schema) and the G12.1 overlay lifecycle.
 * Run: pnpm --filter api run test:web-gastro-another-qr
 */
import { gastroClaimRequestKeySchema } from '@yo-te-invito/shared';
import { isQrPreparingVisible } from '../ux/qrPreparing';
import { REQUEST_ANOTHER_QR_LABEL, resolveRequestAnotherQrHref } from './claim-another-qr';
import { createGastroClaimRequestKey } from './claim-request-key';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log('OK:', msg);
}

assert(
  resolveRequestAnotherQrHref({ type: 'PUBLIC_REQUEST', discountId: 'cmdisc123' }) === '/descuentos/cmdisc123',
  'public claim → link back to its discount',
);
assert(resolveRequestAnotherQrHref({ type: 'COURTESY', discountId: 'cmdisc123' }) === null, 'courtesy → no link');
assert(resolveRequestAnotherQrHref({ type: 'PUBLIC_REQUEST', discountId: null }) === null, 'no discountId → no link');
assert(resolveRequestAnotherQrHref({ type: 'PUBLIC_REQUEST' }) === null, 'older API without discountId → no link');
assert(!/te quedan|l[ií]mite|m[aá]ximo/i.test(REQUEST_ANOTHER_QR_LABEL), 'copy mentions no quota');

const keys = new Set(Array.from({ length: 50 }, () => createGastroClaimRequestKey()));
assert(keys.size === 50, 'every submit gets a different requestKey');
assert(
  [...keys].every((k) => gastroClaimRequestKeySchema.safeParse(k).success),
  'requestKey accepted by the shared Zod schema',
);
assert(!gastroClaimRequestKeySchema.safeParse('short').success, 'too-short key rejected');
assert(!gastroClaimRequestKeySchema.safeParse('x'.repeat(65)).success, 'too-long key rejected');
assert(!gastroClaimRequestKeySchema.safeParse('bad key with spaces!!').success, 'unsafe characters rejected');

const opts = { keepOnSuccess: true };
assert(isQrPreparingVisible({ isPending: true, isSuccess: false }, opts), 'overlay visible from submit');
assert(isQrPreparingVisible({ isPending: false, isSuccess: true }, opts), 'overlay kept on success until redirect');
assert(!isQrPreparingVisible({ isPending: false, isSuccess: false }, opts), 'overlay closes on error (form usable again)');

console.log('OK: web gastro another qr');
