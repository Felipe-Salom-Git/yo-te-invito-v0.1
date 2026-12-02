/**
 * M5-S3 — Campaign domain: permissions (MARKETING writes, ADMIN supervises), drafts, templates, confirmation, schedule validation,
 * cancellation, duplication, audit and the e-mail renderer. In-memory Prisma and an in-memory limiter: NOT PostgreSQL, NOT Redis.
 * Run: pnpm --filter api run test:marketing-campaigns
 */
import { grant } from './consent-fixture.util';
import { renderCampaignEmail } from '../src/modules/marketing-campaigns/campaign-renderer';
import { firstNameOf } from '../src/modules/marketing-campaigns/campaign-policy';
import { ADMIN, BLOCKS, MKT, MKT2, OPEN_ENV, OTHER_ADMIN, OTHER_MKT, SENDER_ADDRESS, campaignFixture, code } from './marketing-campaigns-fixture.util';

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

/** A MARKETING draft that is ready to confirm (valid content, sender, audience). */
async function readyDraft(f: Awaited<ReturnType<typeof campaignFixture>>, over: Record<string, unknown> = {}) {
  await f.senders.create(ADMIN, { name: 'Novedades', fromName: 'Yo Te Invito', fromAddress: SENDER_ADDRESS } as never).catch(() => null);
  const sender = (await f.senders.list(MKT))[0];
  return f.campaigns.create(MKT, { name: 'Promo de verano', subject: 'Novedades de verano', blocks: BLOCKS, senderId: sender.id, audience: AUDIENCE, ...over } as never);
}

async function main() {
  // ============================================================ A. Senders (ADMIN manages; the server list decides)
  {
    const f = await campaignFixture();
    assert(is(await code(f.senders.create(MKT, { name: 'x', fromName: 'x', fromAddress: SENDER_ADDRESS } as never)), 'FORBIDDEN_ROLE'), 'MARKETING cannot register senders');
    assert(is(await code(f.senders.create(ADMIN, { name: 'x', fromName: 'x', fromAddress: 'anyone@evil.test' } as never)), 'SENDER_NOT_ALLOWED'), 'ADMIN cannot register an address the server does not authorise');
    const sender = await f.senders.create(ADMIN, { name: 'Novedades', fromName: 'Yo Te Invito', fromAddress: SENDER_ADDRESS.toUpperCase() } as never);
    assert(sender.fromAddress === SENDER_ADDRESS && sender.status === 'ACTIVE', 'an authorised address is stored normalised');
    assert(is(await code(f.senders.create(ADMIN, { name: 'dup', fromName: 'x', fromAddress: SENDER_ADDRESS } as never)), 'SENDER_EXISTS'), 'a sender address is unique per tenant');
    assert((await f.senders.list(MKT)).length === 1 && (await f.senders.list(ADMIN)).length === 1, 'MARKETING sees the usable senders');
    await f.senders.update(ADMIN, sender.id, { status: 'DISABLED' } as never);
    assert((await f.senders.list(MKT)).length === 0 && (await f.senders.list(ADMIN)).length === 1, 'a disabled sender disappears for MARKETING but ADMIN still sees it');
    assert(is(await code(f.senders.requireUsable('t1', sender.id)), 'SENDER_NOT_FOUND'), 'a disabled sender cannot be used');
    assert(is(await code(f.senders.update(MKT, sender.id, { status: 'ACTIVE' } as never)), 'FORBIDDEN_ROLE'), 'MARKETING cannot re-enable a sender');
    assert(is(await code(f.senders.requireUsable('t2', sender.id)), 'SENDER_NOT_FOUND'), 'a sender of another tenant is not found');
    // the server list can shrink after the sender was registered: it cannot be used any more
    const f2 = await campaignFixture({ env: { ...OPEN_ENV, MARKETING_ALLOWED_SENDER_ADDRESSES: 'other@yoteinvito.test' } });
    f2.s.db.seed('marketingSender', { id: 'snd-old', tenantId: 't1', name: 'Old', fromName: 'Old', fromAddress: SENDER_ADDRESS });
    assert(is(await code(f2.senders.requireUsable('t1', 'snd-old')), 'SENDER_NOT_ALLOWED') && (await f2.senders.list(MKT)).length === 0, 'a sender no longer authorised by the server cannot be used or listed for MARKETING');
    assert(f.logs().filter((l) => l.action === 'MARKETING_SENDER_CREATED').length === 1, 'sender creation is audited');
  }

  // ============================================================ B. Permissions on drafts: MARKETING writes, ADMIN only supervises
  {
    const f = await campaignFixture();
    const c = await readyDraft(f);
    assert(c.status === 'DRAFT' && c.mine === true && c.createdByName === 'MKT Test', 'MARKETING creates a draft owned by the caller');
    const calls: Array<[string, () => Promise<unknown>]> = [
      ['create', () => f.campaigns.create(ADMIN, { name: 'x' } as never)],
      ['update', () => f.campaigns.update(ADMIN, c.id, { name: 'y' } as never)],
      ['duplicate', () => f.campaigns.duplicate(ADMIN, c.id)],
      ['reopen', () => f.campaigns.reopen(ADMIN, c.id)],
      ['archive', () => f.campaigns.archive(ADMIN, c.id)],
      ['preview', () => f.confirmation.preview(ADMIN, c.id, { mode: 'NOW' } as never)],
      ['confirm', () => f.confirmation.confirm(ADMIN, c.id, { mode: 'NOW', expectedUpdatedAt: c.updatedAt, acknowledge: true } as never)],
      ['cancel', () => f.cancellation.cancel(ADMIN, c.id, { reason: 'OTHER' } as never)],
      ['template.create', () => f.templates.create(ADMIN, { name: 't', defaultSubject: 's', blocks: BLOCKS } as never)],
      ['template.update', () => f.templates.update(ADMIN, 'x', { name: 't' } as never)],
      ['template.archive', () => f.templates.archive(ADMIN, 'x')],
    ];
    for (const [name, call] of calls) assert(is(await code(call()), 'FORBIDDEN_ROLE'), `ADMIN cannot ${name} (the rule lives in the service, so a direct call fails too)`);
    assert((await f.campaigns.get(ADMIN, c.id)).id === c.id && (await f.campaigns.list(ADMIN, { page: 1, limit: 20 } as never)).total === 1, 'ADMIN can read campaigns (supervision)');
    assert(is(await code(f.cancellation.stop(MKT, c.id, { reason: 'OPERATIONAL' } as never)), 'FORBIDDEN_ROLE'), 'MARKETING cannot use the ADMIN stop');
    // ownership
    assert(is(await code(f.campaigns.update(MKT2, c.id, { name: 'robado' } as never)), 'FORBIDDEN_OWNER'), 'a colleague cannot modify somebody else\'s campaign');
    assert(is(await code(f.cancellation.cancel(MKT2, c.id, { reason: 'OTHER' } as never)), 'FORBIDDEN_OWNER') && is(await code(f.campaigns.archive(MKT2, c.id)), 'FORBIDDEN_OWNER') && is(await code(f.campaigns.reopen(MKT2, c.id)), 'FORBIDDEN_OWNER'), 'nor cancel, archive or reopen it');
    assert((await f.campaigns.get(MKT2, c.id)).mine === false && (await f.campaigns.list(MKT2, { page: 1, limit: 20 } as never)).items[0].mine === false, 'but they can read the whole team\'s campaigns');
    // tenant isolation
    assert(is(await code(f.campaigns.get(OTHER_MKT, c.id)), 'NOT_FOUND') && is(await code(f.campaigns.get(OTHER_ADMIN, c.id)), 'NOT_FOUND'), 'another tenant gets NOT_FOUND (same as a missing id)');
    assert((await f.campaigns.list(OTHER_MKT, { page: 1, limit: 20 } as never)).total === 0, 'another tenant sees no campaigns');
    assert(is(await code(f.campaigns.update(OTHER_MKT, c.id, { name: 'x' } as never)), 'NOT_FOUND'), 'another tenant cannot modify it');
  }

  // ============================================================ C. Drafts: content policy
  {
    const f = await campaignFixture();
    await f.senders.create(ADMIN, { name: 'Novedades', fromName: 'YTI', fromAddress: SENDER_ADDRESS } as never);
    const [sender] = await f.senders.list(MKT);
    assert(is(await code(f.campaigns.create(MKT, { name: 'x', blocks: [{ type: 'button', label: 'Ir', url: 'https://evil.test/phish' }] } as never)), 'INVALID_LINK'), 'a button to a host the server does not authorise is rejected');
    assert(is(await code(f.campaigns.create(MKT, { name: 'x', blocks: [{ type: 'image', url: 'https://evil.test/a.png', alt: 'a' }] } as never)), 'INVALID_IMAGE'), 'an image from an unauthorised host is rejected');
    const okc = await f.campaigns.create(MKT, { name: 'ok', blocks: [{ type: 'button', label: 'Ver', url: 'https://app.yoteinvito.test/p/1' }, { type: 'image', url: 'https://img.yoteinvito.test/a.png', alt: 'a' }], senderId: sender.id } as never);
    assert(okc.status === 'DRAFT', 'platform links and authorised image hosts are accepted');
    assert(is(await code(f.campaigns.create(MKT, { name: 'x', senderId: 'nope' } as never)), 'SENDER_NOT_FOUND'), 'an unknown sender is rejected');
    assert(is(await code(f.campaigns.create(MKT, { name: 'x', audience: { kind: 'SEGMENT', segmentId: 'nope' } } as never)), 'SEGMENT_NOT_FOUND'), 'an unknown segment is rejected');
    f.s.db.seed('marketingSegment', { id: 'seg1', tenantId: 't1', name: 'Registrados', activeNameKey: 'registrados', filters: { account: 'REGISTERED' }, createdByRole: 'MARKETING' });
    f.s.db.seed('marketingSegment', { id: 'seg-t2', tenantId: 't2', name: 'Otro', activeNameKey: 'otro', filters: { account: 'REGISTERED' }, createdByRole: 'ADMIN' });
    const seg = await f.campaigns.create(MKT, { name: 'seg', audience: { kind: 'SEGMENT', segmentId: 'seg1' } } as never);
    assert(seg.audience?.kind === 'SEGMENT' && f.s.db.rows('marketingSegment').find((r) => r.id === 'seg1')!.filters.account === 'REGISTERED', 'a campaign references a saved segment without modifying it');
    assert(is(await code(f.campaigns.create(MKT, { name: 'x', audience: { kind: 'SEGMENT', segmentId: 'seg-t2' } } as never)), 'SEGMENT_NOT_FOUND'), 'a segment of another tenant cannot be used');
    const upd = await f.campaigns.update(MKT, okc.id, { subject: 'Nuevo asunto', preheader: 'pre' } as never);
    assert(upd.subject === 'Nuevo asunto' && upd.preheader === 'pre', 'a draft can be edited');
    assert(is(await code(f.campaigns.update(MKT, okc.id, { blocks: [{ type: 'button', label: 'x', url: 'https://evil.test' }] } as never)), 'INVALID_LINK'), 'edits are validated too');
    // a template is COPIED into the campaign
    const tpl = await f.templates.create(MKT, { name: 'Base', defaultSubject: 'Asunto base', blocks: BLOCKS } as never);
    const fromTpl = await f.campaigns.create(MKT, { name: 'from tpl', templateId: tpl.id } as never);
    assert(fromTpl.subject === 'Asunto base' && fromTpl.blocks.length === 2 && fromTpl.templateId === tpl.id, 'a campaign created from a template copies subject and blocks');
    await f.templates.update(MKT, tpl.id, { blocks: [{ type: 'paragraph', text: 'Cambió la plantilla' }] } as never);
    assert((await f.campaigns.get(MKT, fromTpl.id)).blocks.length === 2, 'a later change of the template never alters the campaign');
  }

  // ============================================================ D. Templates: immutable versions, owner-only, unique names
  {
    const f = await campaignFixture();
    const t = await f.templates.create(MKT, { name: 'Mensual', defaultSubject: 'Novedades', blocks: BLOCKS } as never);
    assert(t.version === 1 && t.mine, 'template v1');
    const t2 = await f.templates.update(MKT, t.id, { defaultSubject: 'Nuevo asunto' } as never);
    assert(t2.version === 2 && f.s.db.rows('marketingEmailTemplateVersion').length === 2, 'a content change creates a NEW version (v1 is kept)');
    const v1 = f.s.db.rows('marketingEmailTemplateVersion').find((r) => r.version === 1)!;
    assert(v1.defaultSubject === 'Novedades' && /^[0-9a-f]{64}$/.test(v1.contentHash), 'v1 keeps its original content and has a content hash');
    const t3 = await f.templates.update(MKT, t.id, { name: 'Mensual 2' } as never);
    assert(t3.version === 2 && f.s.db.rows('marketingEmailTemplateVersion').length === 2, 'a rename alone creates no version');
    assert(is(await code(f.templates.create(MKT2, { name: 'MENSUAL 2', defaultSubject: 'x', blocks: BLOCKS } as never)), 'TEMPLATE_NAME_TAKEN'), 'active template names are unique per tenant (case-insensitive)');
    assert(is(await code(f.templates.update(MKT2, t.id, { name: 'x' } as never)), 'FORBIDDEN_OWNER') && is(await code(f.templates.archive(MKT2, t.id)), 'FORBIDDEN_OWNER'), 'only the owner edits or archives a template');
    assert((await f.templates.get(MKT2, t.id)).name === 'Mensual 2' && (await f.templates.list(MKT2)).length === 1, 'the team can read and use every template');
    assert(is(await code(f.templates.get(OTHER_MKT, t.id)), 'TEMPLATE_NOT_FOUND') && (await f.templates.list(OTHER_MKT)).length === 0, 'templates are isolated by tenant');
    assert(is(await code(f.templates.create(MKT, { name: 'x', defaultSubject: 'Hola {{firstName}}', blocks: BLOCKS } as never)), 'INVALID_CONTENT'), 'a subject cannot carry variables');
    assert(is(await code(f.templates.create(MKT, { name: 'x', defaultSubject: 's', blocks: [{ type: 'button', label: 'x', url: 'https://evil.test' }] } as never)), 'INVALID_LINK'), 'template links follow the same host policy');
    await f.templates.archive(MKT, t.id);
    assert((await f.templates.list(MKT)).length === 0 && (await f.templates.create(MKT2, { name: 'Mensual 2', defaultSubject: 'x', blocks: BLOCKS } as never)).version === 1, 'archiving frees the name');
    assert(is(await code(f.templates.update(MKT, t.id, { name: 'z' } as never)), 'INVALID_STATE'), 'an archived template cannot be edited');
    assert(f.logs().filter((l) => String(l.action).startsWith('MARKETING_TEMPLATE_')).length >= 4, 'template changes are audited');
  }

  // ============================================================ E. Confirmation
  {
    const f = await campaignFixture();
    f.content.add('EVENT', 'ev1', { title: 'Fiesta de verano', imageUrl: 'https://img.yoteinvito.test/f.png', benefit: '2x1' });
    const c = await readyDraft(f, { blocks: [...(BLOCKS as unknown as unknown[]), { type: 'publication', contentType: 'EVENT', contentId: 'ev1' }] });
    // nobody consented yet: the audience is empty (legacy opt-ins and everything else do not count)
    const p0 = await f.confirmation.preview(MKT, c.id, { mode: 'NOW' } as never);
    assert(p0.estimatedMatching === 2 && p0.estimatedEligible === 0 && p0.estimatedExcluded === 2 && p0.warnings.includes('AUDIENCE_EMPTY'), 'preview: 2 contacts match, 0 are eligible (no explicit consent yet), 2 excluded');
    assert(p0.sender?.fromAddress === SENDER_ADDRESS && p0.subject === 'Novedades de verano' && p0.publications.length === 1 && p0.publications[0].available, 'the summary shows subject, sender and publications');
    assert(is(await code(f.confirmation.confirm(MKT, c.id, { mode: 'NOW', expectedUpdatedAt: c.updatedAt, acknowledge: true } as never)), 'AUDIENCE_EMPTY'), 'an audience without eligible contacts cannot be confirmed');
    await f.s.consent.grantConsent(grant(f.v.id));
    const p1 = await f.confirmation.preview(MKT, c.id, { mode: 'NOW' } as never);
    assert(p1.estimatedEligible === 1 && p1.estimatedExcluded === 1 && !p1.warnings.includes('AUDIENCE_EMPTY') && p1.warnings.includes('SOME_CONTACTS_EXCLUDED'), 'after an explicit consent: 1 eligible, 1 excluded, with a warning');
    assert(p1.expectedUpdatedAt === c.updatedAt, 'the summary quotes the version the person must confirm');

    // stale / invalid confirmations
    assert(is(await code(f.confirmation.confirm(MKT, c.id, { mode: 'NOW', expectedUpdatedAt: '2020-01-01T00:00:00.000Z', acknowledge: true } as never)), 'STALE_CONFIRMATION'), 'a confirmation of an older version is rejected');
    assert(is(await code(f.confirmation.confirm(MKT2, c.id, { mode: 'NOW', expectedUpdatedAt: c.updatedAt, acknowledge: true } as never)), 'FORBIDDEN_OWNER'), 'only the owner confirms');
    assert(is(await code(f.confirmation.confirm(MKT, c.id, { mode: 'AT', scheduledAt: new Date(Date.now() - 3_600_000).toISOString(), expectedUpdatedAt: c.updatedAt, acknowledge: true } as never)), 'SCHEDULE_INVALID'), 'a date in the past is rejected');
    assert(is(await code(f.confirmation.confirm(MKT, c.id, { mode: 'AT', scheduledAt: inMinutes(0.2), expectedUpdatedAt: c.updatedAt, acknowledge: true } as never)), 'SCHEDULE_INVALID'), 'a date closer than the minimum lead time is rejected');
    assert(is(await code(f.confirmation.confirm(MKT, c.id, { mode: 'AT', scheduledAt: inMinutes(60 * 24 * 400), expectedUpdatedAt: c.updatedAt, acknowledge: true } as never)), 'SCHEDULE_INVALID'), 'a date more than a year ahead is rejected');
    assert(f.s.db.rows('marketingCampaign')[0].status === 'DRAFT', 'rejected confirmations change nothing');

    // missing pieces
    const noSender = await f.campaigns.create(MKT, { name: 'sin remitente', subject: 's', blocks: BLOCKS, audience: AUDIENCE } as never);
    assert(is(await code(f.confirmation.preview(MKT, noSender.id, { mode: 'NOW' } as never)), 'SENDER_REQUIRED'), 'a sender is required');
    const noAud = await f.campaigns.create(MKT, { name: 'sin audiencia', subject: 's', blocks: BLOCKS, senderId: c.senderId } as never);
    assert(is(await code(f.confirmation.preview(MKT, noAud.id, { mode: 'NOW' } as never)), 'AUDIENCE_REQUIRED'), 'an audience is required');
    const empty = await f.campaigns.create(MKT, { name: 'vacía', subject: 's', senderId: c.senderId, audience: AUDIENCE } as never);
    assert(is(await code(f.confirmation.preview(MKT, empty.id, { mode: 'NOW' } as never)), 'INVALID_CONTENT'), 'an email without blocks cannot be confirmed');

    // confirm (the engine gates are open in this fixture)
    f.content.remove('EVENT', 'ev1');
    assert(is(await code(f.confirmation.confirm(MKT, c.id, { mode: 'NOW', expectedUpdatedAt: c.updatedAt, acknowledge: true } as never)), 'PUBLICATION_UNAVAILABLE'), 'a deleted/unpublished publication blocks the confirmation (nothing is promoted silently)');
    f.content.add('EVENT', 'ev1', { title: 'Fiesta de verano', imageUrl: 'https://img.yoteinvito.test/f.png', benefit: '2x1' });
    const at = inMinutes(120);
    const done = await f.confirmation.confirm(MKT, c.id, { mode: 'AT', scheduledAt: at, expectedUpdatedAt: c.updatedAt, acknowledge: true } as never);
    assert(done.status === 'SCHEDULED' && done.confirmedByName === 'MKT Test' && done.confirmedAt !== null && done.scheduledAt === new Date(at).toISOString(), 'confirmed: SCHEDULED, with who and when');
    assert(done.frozen !== null && /^[0-9a-f]{64}$/.test(done.frozen.contentHash) && /^[0-9a-f]{64}$/.test(done.frozen.filtersHash), 'content and filters are frozen with integrity hashes');
    const pub = (done.frozen!.content.blocks.find((b) => b.type === 'publication') as any).snapshot;
    assert(pub.title === 'Fiesta de verano' && pub.url === 'https://app.yoteinvito.test/p/EVENT/ev1' && pub.imageUrl === 'https://img.yoteinvito.test/f.png' && pub.commercialInfo === '2x1', 'the PUBLICATION card is frozen with a server-built link');
    f.content.add('EVENT', 'ev1', { title: 'Título cambiado después' });
    assert((await f.campaigns.get(MKT, c.id)).frozen!.content.blocks.some((b: any) => b.snapshot?.title === 'Fiesta de verano'), 'a later change of the publication does not alter the frozen content');
    assert(done.counts.matching === 2 && done.counts.eligible === 1 && done.counts.excluded === 1, 'the confirmed counts are kept (matching, eligible, excluded)');
    assert(is(await code(f.confirmation.confirm(MKT, c.id, { mode: 'NOW', expectedUpdatedAt: done.updatedAt, acknowledge: true } as never)), 'INVALID_STATE'), 'a campaign cannot be confirmed twice');
    const row = f.s.db.rows('marketingCampaign').find((r) => r.id === c.id)!;
    let trigger: Error | null = null;
    try {
      await (f.s.db.prisma as any).marketingCampaign.update({ where: { id: c.id }, data: { contentHash: 'f'.repeat(64) } });
    } catch (e) {
      trigger = e as Error;
    }
    assert(trigger !== null && /immutable/.test(trigger.message) && row.contentHash === done.frozen!.contentHash, 'the frozen content cannot be rewritten (database trigger emulated; the real trigger is NO EJECUTADO)');
    const audits = f.logs().filter((l) => l.action === 'MARKETING_CAMPAIGN_CONFIRMED');
    assert(audits.length === 1 && audits[0].actorId === 'mkt' && audits[0].actorRole === 'MARKETING' && !JSON.stringify(audits[0].metadata).includes('example.com'), 'the confirmation is audited with the actor and without personal data');

    // editing a confirmed campaign invalidates the confirmation (D-MKT-40)
    const renamed = await f.campaigns.update(MKT, c.id, { name: 'Solo cambio el nombre' } as never);
    assert(renamed.status === 'SCHEDULED' && renamed.confirmedAt !== null, 'renaming does not invalidate the confirmation');
    for (const [field, patch] of [['subject', { subject: 'Otro asunto' }], ['blocks', { blocks: [{ type: 'paragraph', text: 'otro' }] }], ['sender', { senderId: null }], ['audience', { audience: { kind: 'FILTERS', filters: { city: 'Rosario' } } }], ['timezone', { timezone: 'America/Montevideo' }]] as const) {
      const g = await campaignFixture();
      await g.s.consent.grantConsent(grant(g.v.id));
      const d = await readyDraft(g);
      const sc = await g.confirmation.confirm(MKT, d.id, { mode: 'NOW', expectedUpdatedAt: d.updatedAt, acknowledge: true } as never);
      const after = await g.campaigns.update(MKT, d.id, patch as never);
      const raw = g.s.db.rows('marketingCampaign')[0];
      assert(sc.status === 'SCHEDULED' && after.status === 'DRAFT' && raw.confirmedAt === null && raw.frozenContent === null && raw.contentHash === null && raw.scheduledAt === null, `changing the ${field} of a scheduled campaign invalidates the confirmation and returns it to DRAFT`);
      assert(g.logs().some((l) => l.action === 'MARKETING_CAMPAIGN_CONFIRMATION_INVALIDATED'), `${field}: the invalidation is audited`);
    }
    const g2 = await campaignFixture();
    await g2.s.consent.grantConsent(grant(g2.v.id));
    const d2 = await readyDraft(g2);
    await g2.confirmation.confirm(MKT, d2.id, { mode: 'NOW', expectedUpdatedAt: d2.updatedAt, acknowledge: true } as never);
    const reopened = await g2.campaigns.reopen(MKT, d2.id);
    assert(reopened.status === 'DRAFT' && reopened.confirmedAt === null, 'reopen returns a scheduled campaign to an editable draft');
    // a campaign that already started cannot be edited
    g2.s.db.seed('marketingCampaign', { id: 'run1', tenantId: 't1', name: 'En curso', status: 'SENDING', createdByUserId: 'mkt', blocks: [], filters: {}, confirmedAt: new Date(), confirmedByUserId: 'mkt', scheduledAt: new Date(), senderId: 'x', frozenContent: {}, contentHash: 'a'.repeat(64), frozenFilters: {}, filtersHash: 'b'.repeat(64), senderSnapshot: {}, startedAt: new Date() });
    assert(is(await code(g2.campaigns.update(MKT, 'run1', { subject: 'x' } as never)), 'INVALID_STATE') && is(await code(g2.campaigns.reopen(MKT, 'run1')), 'INVALID_STATE'), 'a running campaign cannot be edited or reopened');
  }

  // ============================================================ F. Gates: nothing can be scheduled while the engine is closed
  for (const [label, env] of [
    ['the switch is off', { ...OPEN_ENV, MARKETING_EMAIL_SENDING_ENABLED: 'false' }],
    ['the daily budget is 0', { ...OPEN_ENV, MARKETING_EMAIL_DAILY_BUDGET: '0' }],
    ['no sender address is authorised', { ...OPEN_ENV, MARKETING_ALLOWED_SENDER_ADDRESSES: '' }],
    ['there is no unsubscribe secret', { ...OPEN_ENV, MARKETING_UNSUBSCRIBE_SECRET: 'short' }],
    ['there is no public API URL for the one-click unsubscribe', { ...OPEN_ENV, API_PUBLIC_URL: '' }],
  ] as const) {
    const f = await campaignFixture({ env: { ...OPEN_ENV } });
    await f.s.consent.grantConsent(grant(f.v.id));
    const d = await readyDraft(f);
    // same database, closed configuration: the reader is evaluated on every call, so the operator's change applies at once
    (f.cfg as any).env = env;
    const e = await code(f.confirmation.confirm(MKT, d.id, { mode: 'NOW', expectedUpdatedAt: d.updatedAt, acknowledge: true } as never));
    assert(is(e, 'SENDING_BLOCKED') && f.s.db.rows('marketingCampaign')[0].status === 'DRAFT', `cannot confirm when ${label}`);
  }
  {
    const f = await campaignFixture({ env: {} });
    const d = await f.campaigns.create(MKT, { name: 'x', subject: 's', blocks: BLOCKS, audience: AUDIENCE } as never);
    assert(f.cfg.get().sendingEnabled === false && f.cfg.get().dailyBudget === 0 && f.cfg.get().allowedSenderAddresses.length === 0, 'with an empty environment everything defaults to CLOSED (switch off, budget 0, no senders)');
    void d;
  }

  // ============================================================ G. Cancel and stop
  {
    const f = await campaignFixture();
    await f.s.consent.grantConsent(grant(f.v.id));
    const draft = await readyDraft(f);
    const c1 = await f.cancellation.cancel(MKT, draft.id, { reason: 'CHANGED_MIND' } as never);
    assert(c1.status === 'CANCELLED' && c1.completedAt !== null, 'a draft can be cancelled by its owner');
    assert(is(await code(f.cancellation.cancel(MKT, draft.id, { reason: 'OTHER' } as never)), 'INVALID_STATE'), 'a cancelled campaign cannot be cancelled again');
    const d2 = await readyDraft(f, { name: 'otra' });
    await f.confirmation.confirm(MKT, d2.id, { mode: 'AT', scheduledAt: inMinutes(90), expectedUpdatedAt: d2.updatedAt, acknowledge: true } as never);
    assert(is(await code(f.cancellation.stop(ADMIN, 'nope', { reason: 'OTHER' } as never)), 'NOT_FOUND') && is(await code(f.cancellation.stop(OTHER_ADMIN, d2.id, { reason: 'OTHER' } as never)), 'NOT_FOUND'), 'stop respects the tenant');
    const stopped = await f.cancellation.stop(ADMIN, d2.id, { reason: 'SECURITY' } as never);
    assert(stopped.status === 'CANCELLED', 'ADMIN can stop a scheduled campaign');
    assert(f.logs().some((l) => l.action === 'MARKETING_CAMPAIGN_STOPPED' && l.actorRole === 'ADMIN' && l.metadata.reason === 'SECURITY'), 'the stop is audited as an ADMIN action');
    const d3 = await readyDraft(f, { name: 'borrador' });
    assert(is(await code(f.cancellation.stop(ADMIN, d3.id, { reason: 'OTHER' } as never)), 'INVALID_STATE'), 'ADMIN stop does not apply to a draft (nothing to stop)');
    // running campaigns: a cancellation is REQUESTED (the worker honours it), idempotently
    f.s.db.seed('marketingCampaign', { id: 'run1', tenantId: 't1', name: 'En curso', status: 'SENDING', createdByUserId: 'mkt', blocks: [], filters: {}, confirmedAt: new Date(), confirmedByUserId: 'mkt', scheduledAt: new Date(), senderId: 'x', frozenContent: {}, contentHash: 'a'.repeat(64), frozenFilters: {}, filtersHash: 'b'.repeat(64), senderSnapshot: {}, startedAt: new Date() });
    const req = await f.cancellation.cancel(MKT, 'run1', { reason: 'CONTENT_ERROR' } as never);
    const row = f.s.db.rows('marketingCampaign').find((r) => r.id === 'run1')!;
    assert(req.status === 'SENDING' && row.cancelRequestedAt !== null && row.cancelRequestedByRole === 'MARKETING', 'cancelling a running campaign requests the cancellation (it never interrupts a send already handed to SMTP)');
    const logsBefore = f.logs().length;
    await f.cancellation.cancel(MKT, 'run1', { reason: 'CONTENT_ERROR' } as never);
    assert(f.logs().length === logsBefore, 'repeating the request is idempotent (no second audit entry)');
    const adminStop = await f.cancellation.stop(ADMIN, 'run1', { reason: 'OPERATIONAL' } as never);
    assert(adminStop.status === 'SENDING', 'ADMIN stop of a running campaign is also a request');
  }

  // ============================================================ H. Duplicate
  {
    const f = await campaignFixture();
    await f.s.consent.grantConsent(grant(f.v.id));
    const d = await readyDraft(f);
    await f.confirmation.confirm(MKT, d.id, { mode: 'AT', scheduledAt: inMinutes(90), expectedUpdatedAt: d.updatedAt, acknowledge: true } as never);
    const copy = await f.campaigns.duplicate(MKT2, d.id);
    assert(copy.status === 'DRAFT' && copy.mine && copy.name === 'Promo de verano (copia)' && copy.confirmedAt === null && copy.scheduledAt === null && copy.frozen === null, 'a duplicate is a fresh DRAFT of the duplicator: no confirmation, no schedule, no frozen content');
    const raw = f.s.db.rows('marketingCampaign').find((r) => r.id === copy.id)!;
    assert(raw.duplicatedFromId === d.id && raw.subject === 'Novedades de verano' && f.s.db.rows('marketingCampaignRecipient').length === 0, 'it keeps the reference to the source, copies the content and no recipients');
    const copyPreview = await f.confirmation.preview(MKT2, copy.id, { mode: 'NOW' } as never);
    assert(copyPreview.estimatedEligible === 1 && copyPreview.expectedUpdatedAt === copy.updatedAt, 'a duplicate goes through the same preview and confirmation (and the same limits) as any campaign');
    assert(is(await code(f.campaigns.duplicate(OTHER_MKT, d.id)), 'NOT_FOUND'), 'another tenant cannot duplicate it');
  }

  // ============================================================ I. Fail closed without the limiter (Redis down)
  {
    const f = await campaignFixture({ store: null });
    const e = await code(f.campaigns.create(MKT, { name: 'x' } as never));
    assert(e?.getStatus?.() === 503 && f.s.db.rows('marketingCampaign').length === 0, 'without the distributed limiter campaign writes are BLOCKED (503), nothing is created');
    const g = await campaignFixture({ store: null });
    assert((await code(g.templates.create(MKT, { name: 'x', defaultSubject: 's', blocks: BLOCKS } as never)))?.getStatus?.() === 503, 'template writes are blocked too');
  }

  // ============================================================ J. Renderer: escaping, variables, mandatory footer
  {
    const frozen = {
      schemaVersion: 1,
      subject: 'Asunto <b>',
      preheader: 'Pre <i>',
      blocks: [
        { type: 'heading', text: 'Hola {{firstName}} <script>alert(1)</script>' },
        { type: 'paragraph', text: 'Línea 1\n\nLínea "2" & <img src=x onerror=alert(1)>' },
        { type: 'button', label: 'Ver <ahora>', url: 'https://app.yoteinvito.test/a?x="onmouseover="alert(1)' },
        { type: 'image', url: 'https://img.yoteinvito.test/a.png', alt: 'Foto "x"' },
        { type: 'divider' },
        { type: 'publication', contentType: 'EVENT', contentId: 'e1', snapshot: { contentType: 'EVENT', contentId: 'e1', typeLabel: 'Evento', title: 'Fiesta <b>', description: null, imageUrl: 'https://img.yoteinvito.test/f.png', commercialInfo: '2x1', url: 'https://app.yoteinvito.test/p/EVENT/e1' } },
      ],
    } as never;
    const r = renderCampaignEmail({ content: frozen, firstName: 'Ana', unsubscribeUrl: 'https://app.yoteinvito.test/baja-promos?token=abc', supportEmail: 'soporte@yoteinvito.test' });
    assert(!/<script/i.test(r.html) && !/onerror=alert/.test(r.html.replace(/&lt;[^&]*&gt;/g, '')) && r.html.includes('&lt;script&gt;'), 'HTML in text is escaped: no script, no injected tags');
    assert(!/href="[^"]*"onmouseover/.test(r.html) && r.html.includes('&quot;onmouseover=&quot;'), 'a quote in a URL cannot break out of the attribute');
    assert(r.html.includes('Hola Ana') && !r.html.includes('{{'), 'the variable is replaced');
    assert(r.html.includes('baja-promos?token=abc') && r.text.includes('Darme de baja: https://app.yoteinvito.test/baja-promos?token=abc') && r.html.includes('Yo Te Invito'), 'header and the unsubscribe link are always present (HTML and text)');
    assert(!/<img[^>]*width="1"[^>]*height="1"/.test(r.html) && !/<script|<iframe|<form|<link |<style/i.test(r.html), 'no tracking pixel, script, iframe, form or external stylesheet');
    assert(r.subject === 'Asunto <b>' && r.html.includes('<title>Asunto &lt;b&gt;</title>'), 'the subject is kept as plain text and escaped inside the HTML');
    assert(r.html.includes('Fiesta &lt;b&gt;') && r.html.includes('2x1') && r.text.includes('https://app.yoteinvito.test/p/EVENT/e1'), 'the publication card is rendered from its snapshot');
    const anon = renderCampaignEmail({ content: { ...(frozen as any), blocks: [{ type: 'paragraph', text: 'Hola {{firstName}}, mirá esto' }] }, firstName: null, unsubscribeUrl: 'https://u.test/x', supportEmail: 's@x.test' });
    assert(anon.text.includes('Hola, mirá esto'), 'a missing first name collapses the greeting gracefully');
    assert(firstNameOf('  Ana María Pérez ') === 'Ana' && firstNameOf(null) === null && firstNameOf('   ') === null, 'first name = first token of the full name');
    assert(renderCampaignEmail({ content: frozen, firstName: 'Ana', unsubscribeUrl: 'https://u.test/x', supportEmail: 's@x.test', viewport: 'mobile' }).html.includes('max-width:360px'), 'mobile preview narrows the layout');
  }

  console.log('\nALL MARKETING CAMPAIGNS TESTS PASSED (in-memory Prisma and limiter; PostgreSQL, Redis and SMTP NOT executed)');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
