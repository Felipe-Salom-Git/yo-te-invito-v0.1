/**
 * M5.1-S3 — Unit assertions (pure logic; no React, DB, HTTP or browser) of the block editor: accessible reordering, validation with the
 * shared Zod contract, dirty tracking, strict save body and audience sanitising.
 * Run: pnpm --filter api run test:web-marketing-editor
 */
import type { CampaignBlock } from '@yo-te-invito/shared';
import {
  BLOCK_TYPE_LABELS,
  PUBLICATION_TYPE_LABELS,
  SIMPLE_BLOCK_TYPES,
  audienceIsEmpty,
  blockSummary,
  canAddBlock,
  canAddPublication,
  draftSaveProblems,
  hasIssues,
  insertAt,
  invalidatesConfirmation,
  isDirty,
  keyed,
  normalizeAudience,
  moveAnnouncement,
  moveBlock,
  newBlock,
  plain,
  publicationBlock,
  removeAt,
  replaceAt,
  sanitizeAudienceFilters,
  saveBody,
  validateBlocks,
  type EditorDraft,
} from './blockEditor';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}

// ---- approved blocks only
assert(Object.keys(BLOCK_TYPE_LABELS).sort().join() === 'button,divider,heading,image,paragraph,publication', 'the six approved block types and nothing else');
assert(SIMPLE_BLOCK_TYPES.length === 5 && !SIMPLE_BLOCK_TYPES.includes('publication' as never), 'PUBLICATION is added through its picker, never as an empty block');
assert(Object.keys(PUBLICATION_TYPE_LABELS).sort().join() === 'ACTIVITY_COUPON,EVENT,EXCURSION,GASTRO_DISCOUNT,GASTRO_LOCATION', 'publication types: events, discounts, coupons, excursions and establishments');

// ---- reordering (the «Subir» / «Bajar» buttons)
const h = newBlock('heading');
const p = newBlock('paragraph');
const d = newBlock('divider');
const list = [h, p, d];
assert(moveBlock(list, 1, -1)[0] === p && moveBlock(list, 1, -1)[1] === h, 'move up swaps with the previous block');
assert(moveBlock(list, 1, 1)[2] === p && moveBlock(list, 1, 1)[1] === d, 'move down swaps with the next block');
assert(moveBlock(list, 0, -1).join() === list.join() && moveBlock(list, 2, 1).join() === list.join(), 'moving past either end is a no-op');
assert(moveBlock(list, 9, 1).length === 3 && list[0] === h, 'an invalid index never corrupts the list and the original is not mutated');
assert(removeAt(list, 1).length === 2 && !removeAt(list, 1).includes(p), 'remove');
assert(insertAt(list, p, 1).length === 4 && insertAt(list, p).at(-1) === p && insertAt(list, p, 99).at(-1) === p && insertAt(list, p, -5)[0] === p, 'insert at a position / end / clamped');
assert(replaceAt(list, 0, p)[0] === p && list[0] === h, 'replace is immutable');
assert(moveAnnouncement('Título', 2, 1, 3) === 'Título movido a la posición 2 de 3.' && moveAnnouncement('Título', 0, 0, 3).includes('ya está'), 'screen-reader announcements for every move');
const k = keyed(list, (() => { let n = 0; return () => `k${++n}`; })());
assert(k.map((x) => x.key).join() === 'k1,k2,k3' && plain(moveBlock(k, 0, 1)).join() === plain([k[1], k[0], k[2]]).join(), 'client keys follow the block through a move and are never part of the content');

// ---- limits
assert(canAddBlock(29) && !canAddBlock(30), 'at most 30 blocks');
const pubs = Array.from({ length: 10 }, (_, i) => publicationBlock('EVENT', `e${i}`));
assert(!canAddPublication(pubs) && canAddPublication(pubs.slice(1)), 'at most 10 publications');

// ---- validation uses the shared contract
assert(!hasIssues(validateBlocks([h, p, d, newBlock('button') as CampaignBlock].slice(0, 3))), 'valid default blocks have no issues');
const incomplete = validateBlocks([newBlock('image'), newBlock('button')]);
assert(incomplete.byBlock[0]?.length > 0 && incomplete.byBlock[1]?.length > 0, 'an image or button without a real https link is flagged');
assert(validateBlocks([{ type: 'image', url: 'https://img.test/a.png', alt: '' }]).byBlock[0]?.[0].includes('vacío'), 'an image needs alternative text');
assert(validateBlocks([{ type: 'paragraph', text: 'Hola {{nombreCompleto}}' }]).byBlock[0]?.[0].includes('{{firstName}}'), 'only the {{firstName}} variable is allowed');
assert(validateBlocks([{ type: 'button', label: 'Ir', url: 'javascript:alert(1)' }]).byBlock[0]?.[0].includes('https'), 'a javascript: link is rejected');
assert(validateBlocks([{ type: 'button', label: 'Ir', url: 'http://insecure.test' }]).byBlock[0]?.[0].includes('https'), 'a plain http link is rejected');
assert(!hasIssues(validateBlocks([{ type: 'paragraph', text: '<script>alert(1)</script>' }])), 'markup is plain text (the server escapes it): no HTML is interpreted');
assert(validateBlocks([], { forSend: true }).general[0].includes('al menos un bloque') && validateBlocks([d], { forSend: true }).general[0].includes('solo separadores') && !hasIssues(validateBlocks([h], { forSend: true })), 'to send: at least one block with content');
assert(validateBlocks(Array.from({ length: 31 }, () => d)).general.some((m) => m.includes('30')), 'more than 30 blocks is flagged');
assert(blockSummary(h) === 'Título' && blockSummary(d) === 'Línea divisoria' && blockSummary(publicationBlock('GASTRO_LOCATION', 'g1')).startsWith('Locales gastronómicos'), 'block summaries');

// ---- dirty tracking and the strict save body
const base: EditorDraft = { name: 'Promo', subject: 'Asunto', preheader: '', senderId: null, blocks: [h], audience: null, timezone: 'America/Argentina/Buenos_Aires', objective: null };
assert(!isDirty(base, { ...base, blocks: [{ ...h }] }) && isDirty(base, { ...base, subject: 'Otro' }), 'dirty only when something really changed (key order ignored)');
assert(Object.keys(saveBody(base, base)).length === 0, 'no change → nothing to save');
const b2 = saveBody(base, { ...base, name: 'Nuevo', subject: ' Otro ', preheader: '  ', senderId: 's1' });
assert(b2.name === 'Nuevo' && b2.subject === 'Otro' && b2.preheader === null && b2.senderId === 's1' && !('blocks' in b2) && !('audience' in b2), 'the PATCH carries only changed fields, trimmed; a blank preheader clears it');
assert(!invalidatesConfirmation(base, { ...base, name: 'Renombrada' }) && invalidatesConfirmation(base, { ...base, blocks: [] }) && invalidatesConfirmation(base, { ...base, senderId: 's2' }) && invalidatesConfirmation(base, { ...base, timezone: 'America/Montevideo' }), 'a rename keeps the confirmation; content, sender, audience or schedule zone invalidate it');
assert(draftSaveProblems(base).length === 0, 'a coherent draft can be saved');
assert(draftSaveProblems({ ...base, name: '  ' }).length === 1 && draftSaveProblems({ ...base, subject: 'Hola {{firstName}}' })[0].includes('variables') && draftSaveProblems({ ...base, subject: 'a\nb' }).length === 1, 'blocking problems: empty name, variables or line breaks in the subject');
assert(draftSaveProblems({ ...base, blocks: [newBlock('image')] }).some((m) => m.includes('bloques con errores')), 'invalid blocks block a save instead of being lost silently');

// ---- audience: no way around the CRM
const s = sanitizeAudienceFilters({ city: 'Mendoza', email: 'x@y.test', phone: '+5491100000000' } as never);
assert(s.removed.join() === 'email,teléfono' && !('email' in s.filters) && !('phone' in s.filters) && (s.filters as { city?: string }).city === 'Mendoza', 'email and phone filters are dropped (an address can never be an audience)');
assert(audienceIsEmpty(null) && audienceIsEmpty({ kind: 'FILTERS', filters: {} }) && !audienceIsEmpty({ kind: 'SEGMENT', segmentId: 's' }) && !audienceIsEmpty({ kind: 'FILTERS', filters: { city: 'x' } as never }), 'empty audience detection');

// ---------------------------------------------------------------- M5.3: objective in the draft and audience shortcuts (D-MKT-71, D-MKT-75)
import { contactFiltersSchema, segmentFiltersSchema } from '@yo-te-invito/shared';
import { AUDIENCE_PRESETS, audienceKindOf } from './blockEditor';
assert(!invalidatesConfirmation(base, { ...base, objective: 'CAPTACION' }), 'changing the objective never invalidates a confirmation');
assert((saveBody(base, { ...base, objective: 'CAPTACION' }) as { objective?: string }).objective === 'CAPTACION' && Object.keys(saveBody(base, { ...base, objective: 'CAPTACION' })).join() === 'objective', 'the save body carries only the objective');
assert((saveBody({ ...base, objective: 'PROMOCION' }, base) as { objective?: string | null }).objective === null, 'clearing the objective sends null (back to «Sin clasificar»)');
assert(Object.keys(saveBody(base, { ...base })).length === 0, 'an untouched objective produces no change');
assert(AUDIENCE_PRESETS.length === 3 && AUDIENCE_PRESETS.every((p) => p.filters.eligibleEmail === true), 'every shortcut asks for e-mail eligibility (none skips the consent check)');
assert(AUDIENCE_PRESETS.every((p) => contactFiltersSchema.safeParse(p.filters).success && segmentFiltersSchema.safeParse(p.filters).success), 'the shortcuts are valid filters for campaigns and saved segments');
assert(audienceKindOf({ population: 'EXTERNAL' }) === 'EXTERNAL' && audienceKindOf({ account: 'NO_ACCOUNT' }) === 'EXTERNAL' && audienceKindOf({ population: 'CONVERTED' }) === 'REGISTERED' && audienceKindOf({ eligibleEmail: true }) === 'MIXED', 'the audience kind is labelled from the filters (users / external / mixed)');
assert(AUDIENCE_PRESETS.find((p) => p.id === 'EXTERNAL')?.filters.population === 'EXTERNAL' && !JSON.stringify(AUDIENCE_PRESETS).includes('objective'), 'the shortcuts do not depend on the objective');

console.log('\nALL MARKETING EDITOR ASSERTIONS PASSED (pure logic; no browser/session/PostgreSQL/HTTP executed)');
