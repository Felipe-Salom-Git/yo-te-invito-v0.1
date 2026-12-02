/**
 * M5.1-S2 — Additive reads of the visual portal (D-MKT-48, D-MKT-49): capabilities (no secrets), list filters, calendar, audience
 * estimate, e-mail preview (single server renderer), establishments as PUBLICATION and template versions. In-memory Prisma and limiter:
 * NOT PostgreSQL, NOT Redis, NOT HTTP.
 * Run: pnpm --filter api run test:marketing-campaigns-portal-api
 */
import {
  ADMIN_CAMPAIGN_CONTENT_TYPES,
  MARKETING_PUBLICATION_TYPES,
  campaignBlockSchema,
  campaignCalendarQuerySchema,
  campaignListQuerySchema,
  campaignPreviewBodySchema,
} from '@yo-te-invito/shared';
import { grant } from './consent-fixture.util';
import { gastroLocationSnapshot } from '../src/modules/marketing-campaigns/publication-resolver.service';
import { ADMIN, BLOCKS, MKT, MKT2, OTHER_ADMIN, OTHER_MKT, SENDER_ADDRESS, campaignFixture, code } from './marketing-campaigns-fixture.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const is = (e: any, c: string) => e?.code === c;
const AUDIENCE = { kind: 'FILTERS', filters: { account: 'REGISTERED' } } as never;
const inMinutes = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
const listQ = (over: Record<string, unknown> = {}) => campaignListQuerySchema.parse(over);

async function readyDraft(f: Awaited<ReturnType<typeof campaignFixture>>, over: Record<string, unknown> = {}) {
  await f.senders.create(ADMIN, { name: 'Novedades', fromName: 'Yo Te Invito', fromAddress: SENDER_ADDRESS } as never).catch(() => null);
  const sender = (await f.senders.list(MKT))[0];
  return f.campaigns.create(MKT, { name: 'Promo de verano', subject: 'Novedades de verano', blocks: BLOCKS, senderId: sender.id, audience: AUDIENCE, ...over } as never);
}

async function main() {
  // ============================================================ A. Capabilities: booleans and a generic reason, no secrets
  {
    const open = await campaignFixture();
    const c = await open.planning.capabilities(MKT);
    assert(c.role === 'MARKETING' && c.canWrite === true && c.sendingAvailable === true && c.unavailableReason === null && c.maxRecipients === 5000, 'MARKETING: can write; sending available when every gate is open');
    assert(Object.keys(c).sort().join(',') === 'canWrite,defaultTimezone,maxRecipients,role,sendingAvailable,unavailableReason', 'the payload has exactly the allowed fields');
    assert(!JSON.stringify(c).toLowerCase().includes('secret') && !JSON.stringify(c).includes('budget') && !JSON.stringify(c).includes('unit-test'), 'no secret, budget or configuration value is exposed');
    const a = await open.planning.capabilities(ADMIN);
    assert(a.role === 'ADMIN' && a.canWrite === false, 'ADMIN supervises: canWrite is false');
    const closed = await campaignFixture({ env: {} });
    const k = await closed.planning.capabilities(MKT);
    assert(k.sendingAvailable === false && k.unavailableReason === 'DISABLED_BY_CONFIGURATION' && k.canWrite === true && k.defaultTimezone === 'America/Argentina/Buenos_Aires', 'closed environment: «disabled by configuration» (drafts remain possible)');
  }

  // ============================================================ B. List filters, search, owner, sort, pagination
  {
    const f = await campaignFixture();
    const verano = await f.campaigns.create(MKT, { name: 'Promo Verano', subject: 'Sol y playa' } as never);
    await f.campaigns.create(MKT, { name: 'Invierno', subject: 'Chocolate caliente' } as never);
    const otro = await f.campaigns.create(MKT2, { name: 'Otoño de Marketing 2', subject: 'Hojas' } as never);
    assert(listQ().owner === 'all' && listQ().sort === 'createdAt' && listQ().direction === 'desc', 'defaults: whole team, newest first');
    assert((await f.campaigns.list(MKT, listQ())).total === 3 && (await f.campaigns.list(ADMIN, listQ())).total === 3, 'the team list shows every campaign of the tenant (also to ADMIN)');
    assert((await f.campaigns.list(MKT, listQ({ owner: 'mine' }))).total === 2, 'owner=mine narrows to the caller');
    assert((await f.campaigns.list(MKT2, listQ({ owner: 'mine' }))).items[0]?.id === otro.id, 'owner=mine for another account');
    const byName = await f.campaigns.list(MKT, listQ({ q: 'vera' }));
    assert(byName.total === 1 && byName.items[0].id === verano.id, 'search by name is case-insensitive «contains»');
    assert((await f.campaigns.list(MKT, listQ({ q: 'CHOCOLATE' }))).total === 1, 'search also looks at the subject');
    assert((await f.campaigns.list(MKT, listQ({ q: 'zzz' }))).total === 0, 'no match → empty');
    const asc = await f.campaigns.list(MKT, listQ({ sort: 'name', direction: 'asc' }));
    assert(asc.items.map((i) => i.name).join('|') === 'Invierno|Otoño de Marketing 2|Promo Verano', 'sort by name ascending');
    const paged = await f.campaigns.list(MKT, listQ({ sort: 'name', direction: 'asc', limit: 2, page: 2 }));
    assert(paged.items.length === 1 && paged.total === 3 && paged.items[0].name === 'Promo Verano', 'pagination keeps the total');
    assert((await f.campaigns.list(MKT, listQ({ createdFrom: inMinutes(60) }))).total === 0 && (await f.campaigns.list(MKT, listQ({ createdFrom: inMinutes(-60), createdTo: inMinutes(60) }))).total === 3, 'creation date range');
    assert((await f.campaigns.list(MKT, listQ({ scheduledFrom: inMinutes(-60) }))).total === 0, 'a draft has no schedule: it never matches a schedule range');
    assert((await f.campaigns.list(OTHER_MKT, listQ())).total === 0, 'another tenant sees nothing');
    assert(!campaignListQuerySchema.safeParse({ tenantId: 't2' }).success && !campaignListQuerySchema.safeParse({ sort: 'createdByUserId' }).success && !campaignListQuerySchema.safeParse({ q: 'x'.repeat(81) }).success, 'strict query: no tenant, unknown sort or long search');
  }

  // ============================================================ C. Calendar: only real dates, tenant-scoped
  {
    const f = await campaignFixture();
    const c = await readyDraft(f);
    const draft = await f.campaigns.create(MKT, { name: 'Solo borrador' } as never);
    await f.s.consent.grantConsent(grant(f.v.id));
    const at = inMinutes(120);
    const done = await f.confirmation.confirm(MKT, c.id, { mode: 'AT', scheduledAt: at, expectedUpdatedAt: c.updatedAt, acknowledge: true } as never);
    const q = campaignCalendarQuerySchema.parse({ from: inMinutes(-60), to: inMinutes(60 * 24 * 7) });
    const cal = await f.planning.calendar(MKT, q);
    assert(cal.items.length === 1 && cal.items[0].id === done.id && cal.items[0].status === 'SCHEDULED' && cal.items[0].scheduledAt === new Date(at).toISOString() && cal.truncated === false, 'the scheduled campaign appears with its REAL date');
    assert(!cal.items.some((i) => i.id === draft.id), 'a draft has no date and never appears (no invented dates)');
    assert((await f.planning.calendar(ADMIN, q)).items.length === 1, 'ADMIN supervises the calendar too');
    assert((await f.planning.calendar(OTHER_ADMIN, q)).items.length === 0, 'another tenant sees nothing');
    assert((await f.planning.calendar(MKT, campaignCalendarQuerySchema.parse({ from: inMinutes(60 * 24 * 10), to: inMinutes(60 * 24 * 12) }))).items.length === 0, 'outside the range → empty');
    assert(cal.items[0].mine === true && (await f.planning.calendar(MKT2, q)).items[0].mine === false, '`mine` is computed for the caller');
    assert(!campaignCalendarQuerySchema.safeParse({ from: inMinutes(0), to: inMinutes(60 * 24 * 70) }).success && !campaignCalendarQuerySchema.safeParse({ from: inMinutes(10), to: inMinutes(5) }).success, 'range: at most 62 days and ordered');
  }

  // ============================================================ D. Audience estimate: matching ≠ eligible, counts only
  {
    const f = await campaignFixture();
    f.s.db.seed('marketingSegment', { id: 'seg-t2', tenantId: 't2', name: 'Otro', activeNameKey: 'otro', filters: { account: 'REGISTERED' }, createdByRole: 'ADMIN' });
    const e0 = await f.planning.estimateAudience(MKT, { audience: AUDIENCE } as never);
    assert(e0.matching === 2 && e0.eligible === 0 && e0.excluded === 2 && e0.limit === 5000, 'no consent yet: 2 match, 0 eligible, 2 excluded');
    assert(e0.excludedReasons !== null && Object.values(e0.excludedReasons).reduce((a, b) => a + b, 0) >= 2, 'exclusion reasons come as counts');
    await f.s.consent.grantConsent(grant(f.v.id));
    const e1 = await f.planning.estimateAudience(ADMIN, { audience: AUDIENCE } as never);
    assert(e1.matching === 2 && e1.eligible === 1 && e1.excluded === 1, 'after one explicit consent: 1 eligible (ADMIN may read the counts)');
    assert(is(await code(f.planning.estimateAudience(MKT, { audience: { kind: 'SEGMENT', segmentId: 'seg-t2' } } as never)), 'SEGMENT_NOT_FOUND'), 'a segment of another tenant cannot be used');
    assert(!JSON.stringify(e1).includes('@'), 'no e-mail or personal datum in the estimate');
  }

  // ============================================================ E. Preview: the single server renderer
  {
    const f = await campaignFixture();
    f.content.add('EVENT', 'ev1', { title: 'Fiesta de verano', imageUrl: 'https://img.yoteinvito.test/f.png', benefit: '2x1' });
    const blocks = [
      { type: 'heading', text: 'Hola {{firstName}}' },
      { type: 'paragraph', text: '<script>alert(1)</script> & más' },
      { type: 'publication', contentType: 'EVENT', contentId: 'ev1' },
    ] as never;
    const p = await f.planning.preview(MKT, { subject: 'Asunto', blocks, viewport: 'desktop' } as never);
    assert(p.html.includes('Fiesta de verano') && p.html.includes('Hola Nombre') && p.html.includes('/baja-promos') && p.warnings.length === 0, 'renders blocks, a neutral sample name and the mandatory unsubscribe link');
    assert(!p.html.includes('<script>alert(1)</script>') && p.html.includes('&lt;script&gt;'), 'user text is escaped (no script can reach the preview)');
    assert(!p.html.includes('token='), 'the unsubscribe link of a preview has no token');
    const m = await f.planning.preview(MKT, { subject: 'Asunto', blocks, viewport: 'mobile' } as never);
    assert(m.viewport === 'mobile' && m.html.includes('max-width:360px'), 'mobile viewport');
    const gone = await f.planning.preview(MKT, { blocks: [{ type: 'publication', contentType: 'EVENT', contentId: 'nope' }], viewport: 'desktop' } as never);
    assert(gone.warnings.includes('PUBLICATION_UNAVAILABLE:EVENT') && gone.html.includes('Publicación no disponible'), 'an unavailable publication is shown as a placeholder with a warning (never promoted)');
    const host = await f.planning.preview(MKT, { blocks: [{ type: 'button', label: 'Ir', url: 'https://evil.test/x' }], viewport: 'desktop' } as never);
    assert(host.warnings.includes('URL_HOST_NOT_ALLOWED'), 'a link host that is not allowed is flagged');
    assert(is(await code(f.planning.preview(ADMIN, { blocks, viewport: 'desktop' } as never)), 'FORBIDDEN_ROLE'), 'ADMIN cannot render draft content from the editor');
    const c = await readyDraft(f, { blocks });
    assert((await f.planning.preview(ADMIN, { campaignId: c.id, viewport: 'desktop' } as never)).html.includes('Fiesta de verano'), 'ADMIN can preview a saved campaign (supervision)');
    assert(is(await code(f.planning.preview(OTHER_MKT, { campaignId: c.id, viewport: 'desktop' } as never)), 'NOT_FOUND'), 'another tenant cannot preview it');
    // a confirmed campaign shows what was frozen, even if the content changed afterwards
    await f.s.consent.grantConsent(grant(f.v.id));
    const done = await f.confirmation.confirm(MKT, c.id, { mode: 'AT', scheduledAt: inMinutes(120), expectedUpdatedAt: c.updatedAt, acknowledge: true } as never);
    f.content.add('EVENT', 'ev1', { title: 'Título cambiado después' });
    const frozen = await f.planning.preview(MKT, { campaignId: done.id, viewport: 'desktop' } as never);
    assert(frozen.html.includes('Fiesta de verano') && !frozen.html.includes('Título cambiado después'), 'a confirmed campaign previews its FROZEN content');
    assert(campaignPreviewBodySchema.safeParse({ campaignId: 'x', blocks: [] }).success === false, 'strict body: an id and blocks together are rejected');
    assert(f.s.db.rows('auditLog').filter((l) => String(l.action).includes('PREVIEW')).length === 0 && f.mail.calls.length === 0, 'previewing sends and audits nothing');
  }

  // ============================================================ F. Establishments (GASTRO_LOCATION) as PUBLICATION
  {
    const f = await campaignFixture();
    assert(!(ADMIN_CAMPAIGN_CONTENT_TYPES as readonly string[]).includes('GASTRO_LOCATION') && (MARKETING_PUBLICATION_TYPES as readonly string[]).includes('GASTRO_LOCATION'), 'the legacy list is untouched; Marketing has its own list with GASTRO_LOCATION');
    f.gastro.add({ id: 'g1', displayName: 'La Parrilla del Sur', summary: 'Carnes y vinos', city: 'Mendoza', bannerUrl: 'https://img.yoteinvito.test/b.png', logoUrl: 'https://img.yoteinvito.test/l.png' });
    f.gastro.add({ id: 'g2', displayName: 'Sucursal Centro', city: 'Mendoza', bannerUrl: 'http://insecure.test/b.png', logoUrl: null });
    f.gastro.add({ id: 'g-pending', displayName: 'Pendiente', status: 'PENDING' });
    f.gastro.add({ id: 'g-nopage', displayName: 'Sin página', publicEventId: null });
    f.gastro.add({ id: 'g-t2', displayName: 'Otro tenant', tenantId: 't2' });
    const s = await f.publications.snapshotOf('t1', 'GASTRO_LOCATION', 'g1');
    assert(s.typeLabel === 'Local gastronómico' && s.title === 'La Parrilla del Sur' && s.description === 'Carnes y vinos' && s.commercialInfo === 'Mendoza' && s.imageUrl === 'https://img.yoteinvito.test/b.png', 'the card shows name, cover image, short description, city and type');
    assert(s.url === 'https://app.yoteinvito.test/gastronomicos/g1?tenantId=t1', 'the canonical public route is built by the server');
    assert((await f.publications.snapshotOf('t1', 'GASTRO_LOCATION', 'g2')).imageUrl === null, 'only https images are used');
    assert(gastroLocationSnapshot({ id: 'g9', displayName: 'X', summary: null, description: 'Descripción', city: null, bannerUrl: null, logoUrl: 'https://img.yoteinvito.test/l.png', galleryUrls: ['http://x.test/a.png', 'https://img.yoteinvito.test/g.png'] }, 'acme', 'https://app.yoteinvito.test').url === 'https://app.yoteinvito.test/gastronomicos/g9?tenantId=acme', 'a non-default tenant adds the tenant query (same rule as the public site)');
    assert(gastroLocationSnapshot({ id: 'g9', displayName: 'X', summary: null, description: 'D', city: null, bannerUrl: null, logoUrl: 'https://l.test/l.png', galleryUrls: ['http://x.test/a.png', 'https://g.test/g.png'] }, 'tenant-demo', 'https://a.test').imageUrl === 'https://g.test/g.png', 'cover → gallery → logo, https only');
    for (const id of ['g-pending', 'g-nopage', 'g-t2', 'missing']) {
      assert(is(await code(f.publications.snapshotOf('t1', 'GASTRO_LOCATION', id)), 'PUBLICATION_UNAVAILABLE'), `not promotable: ${id}`);
    }
    const found = await f.publications.search('t1', 'GASTRO_LOCATION', 'parrilla');
    assert(found.length === 1 && found[0].id === 'g1' && found[0].benefit === 'Mendoza', 'the selector lists the concrete establishment');
    assert((await f.publications.search('t1', 'GASTRO_LOCATION')).map((r) => r.id).sort().join(',') === 'g1,g2', 'only public establishments of the tenant (several establishments of the same owner are separate entries)');
    assert((await f.publications.search('t2', 'GASTRO_LOCATION')).map((r) => r.id).join(',') === 'g-t2', 'tenant-scoped search');
    assert(campaignBlockSchema.safeParse({ type: 'publication', contentType: 'GASTRO_LOCATION', contentId: 'g1' }).success, 'the block contract accepts GASTRO_LOCATION');
    const html = (await f.planning.preview(MKT, { blocks: [{ type: 'publication', contentType: 'GASTRO_LOCATION', contentId: 'g1' }], viewport: 'desktop' } as never)).html;
    assert(html.includes('La Parrilla del Sur') && html.includes('Visitar local') && html.includes('/gastronomicos/g1'), 'the e-mail card has a «Visitar local» button');
    // confirmation freezes the card and aborts when the establishment is no longer public
    const c = await readyDraft(f, { blocks: [...(BLOCKS as unknown as unknown[]), { type: 'publication', contentType: 'GASTRO_LOCATION', contentId: 'g1' }] });
    await f.s.consent.grantConsent(grant(f.v.id));
    f.gastro.rows.find((r) => r.id === 'g1').status = 'INACTIVE';
    assert(is(await code(f.confirmation.confirm(MKT, c.id, { mode: 'AT', scheduledAt: inMinutes(120), expectedUpdatedAt: c.updatedAt, acknowledge: true } as never)), 'PUBLICATION_UNAVAILABLE'), 'an establishment that is no longer public blocks the confirmation');
    f.gastro.rows.find((r) => r.id === 'g1').status = 'ACTIVE';
    const done = await f.confirmation.confirm(MKT, c.id, { mode: 'AT', scheduledAt: inMinutes(120), expectedUpdatedAt: c.updatedAt, acknowledge: true } as never);
    const snap = (done.frozen!.content.blocks.find((b) => b.type === 'publication') as any).snapshot;
    assert(snap.contentType === 'GASTRO_LOCATION' && snap.title === 'La Parrilla del Sur', 'the card is frozen at confirmation');
    f.gastro.rows.find((r) => r.id === 'g1').displayName = 'Renombrado';
    assert((await f.publications.unavailableAfterFreeze('t1', done.frozen!.content.blocks)).length === 0, 'availability is re-checked before sending (still public)');
    f.gastro.rows.find((r) => r.id === 'g1').status = 'INACTIVE';
    assert((await f.publications.unavailableAfterFreeze('t1', done.frozen!.content.blocks)).join(',') === 'GASTRO_LOCATION', 'if it stops being public it is reported before sending');
    assert((done.frozen!.content.blocks.find((b) => b.type === 'publication') as any).snapshot.title === 'La Parrilla del Sur', 'the frozen snapshot is not altered by later changes');
  }

  // ============================================================ G. Template versions (immutable, read only)
  {
    const f = await campaignFixture();
    const t = await f.templates.create(MKT, { name: 'Base', defaultSubject: 'Asunto 1', blocks: BLOCKS } as never);
    await f.templates.update(MKT, t.id, { defaultSubject: 'Asunto 2' } as never);
    await f.templates.update(MKT, t.id, { name: 'Base renombrada' } as never);
    const v = await f.templates.versions(ADMIN, t.id);
    assert(v.length === 2 && v[0].version === 2 && v[0].current === true && v[1].version === 1 && v[1].current === false && v[1].defaultSubject === 'Asunto 1', 'versions newest first; a rename does not create one; the current one is flagged');
    assert(v[0].blockCount === 2 && /^[0-9a-f]{8}$/.test(v[0].contentHashShort), 'block count and a short hash');
    assert(is(await code(f.templates.versions(OTHER_MKT, t.id)), 'TEMPLATE_NOT_FOUND'), 'another tenant does not see it');
    assert((await f.templates.versions(MKT2, t.id)).length === 2, 'the team can read any template version');
  }

  // ============================================================ H. The confirmation summary carries the exclusion reasons (same data as the estimate)
  {
    const f = await campaignFixture();
    const c = await readyDraft(f);
    const sum = (r: Record<string, number> | null) => Object.values(r ?? {}).reduce((a, b) => a + b, 0);
    const p0 = await f.confirmation.preview(MKT, c.id, { mode: 'NOW' } as never);
    assert(p0.estimatedExcluded === 2 && p0.excludedReasons !== null && sum(p0.excludedReasons) >= 2, 'the summary lists the exclusion reasons (counts only) when contacts are excluded');
    const est = await f.planning.estimateAudience(MKT, { audience: AUDIENCE } as never);
    assert(JSON.stringify(p0.excludedReasons) === JSON.stringify(est.excludedReasons), 'the summary and the editor estimate give IDENTICAL reasons (one implementation of eligibility)');
    await f.s.consent.grantConsent(grant(f.v.id));
    const p1 = await f.confirmation.preview(MKT, c.id, { mode: 'NOW' } as never);
    assert(p1.estimatedExcluded === 1 && sum(p1.excludedReasons) >= 1, 'after one consent the reasons shrink with the exclusions');
    assert(!JSON.stringify({ ...p1, sender: null }).includes('@'), 'no personal datum in the summary (only the sender address, which is not a contact)');
  }

  console.log('\nALL M5.1-S2 PORTAL API TESTS PASSED (in-memory Prisma and limiter; PostgreSQL, Redis, HTTP and SMTP NOT executed)');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
