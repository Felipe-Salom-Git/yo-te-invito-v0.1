/**
 * M5.1-S5 — STATIC guards (they read source files; no React, DB, HTTP or browser): the Marketing portal never renders raw HTML nor
 * calls fetch/localStorage directly (A2), the preview iframe is sandboxed, the legacy ADMIN authoring tools and the legacy consumer
 * opt-in toggle are gone, and the new API routes are declared before `:id`. A source scan is NOT evidence of runtime behaviour.
 * Run: pnpm --filter api run test:web-marketing-static
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

const WEB = path.resolve(__dirname, '../..');
const API = path.resolve(WEB, '../api');
const read = (p: string) => fs.readFileSync(p, 'utf8');
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const rel = (p: string) => path.relative(WEB, p).replace(/\\/g, '/');

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}

// ---- the portal sources (components, routes and logic) of Marketing
const portalFiles = [
  ...walk(path.join(WEB, 'components/marketing')),
  ...walk(path.join(WEB, 'app/(marketing)')),
  ...walk(path.join(WEB, 'lib/marketing')),
  path.join(WEB, 'lib/query/marketing-campaigns.ts'),
].filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith('.assert.ts'));
assert(portalFiles.length > 30, `scanned ${portalFiles.length} portal source files`);

const offenders = (re: RegExp) => portalFiles.filter((f) => re.test(read(f))).map(rel);
assert(offenders(/dangerouslySetInnerHTML/).length === 0, 'no raw HTML is injected into the portal (the preview uses an isolated iframe only)');
assert(offenders(/\bfetch\s*\(/).length === 0 && offenders(/\b(localStorage|sessionStorage)\b/).length === 0, 'components do not call fetch or the browser storage directly (A2): everything goes through repositories');
assert(offenders(/\beval\s*\(|new Function\s*\(/).length === 0, 'no dynamic code evaluation');
assert(offenders(/from ['"](react-big-calendar|fullcalendar|@fullcalendar|react-dnd|dnd-kit|@dnd-kit|react-beautiful-dnd|date-fns|dayjs|moment|luxon)/).length === 0, 'no calendar, drag-and-drop or date library (the calendar and the reordering use plain code)');

// ---- the preview frame
const preview = read(path.join(WEB, 'components/marketing/editor/EmailPreviewPane.tsx'));
assert(/<iframe[\s\S]*sandbox=\{PREVIEW_SANDBOX\}[\s\S]*srcDoc=\{isolatePreviewHtml\(/.test(preview) && !/allow-scripts|allow-same-origin/.test(preview), 'the preview iframe is sandboxed, isolated and never allows scripts or same-origin');
assert(!/https?:\/\/[^'"\s]+\/baja/.test(preview) && !/\.html\s*\+|\+\s*data\.html/.test(preview), 'the preview does not rebuild or concatenate the server HTML');
const previewLogic = read(path.join(WEB, 'lib/marketing/previewFrame.ts'));
assert(!/allow-/.test(previewLogic.replace(/\/\*[\s\S]*?\*\//g, '')), 'the sandbox grants no permission');

// ---- there is no second renderer in the frontend
assert(!fs.existsSync(path.join(WEB, 'lib/marketing/renderCampaign.ts')) && offenders(/renderCampaignEmail/).length === 0, 'the web has no copy of the e-mail renderer (the server is the single source of truth)');

// ---- ADMIN: legacy authoring retired (D-MKT-53)
const adminDir = path.join(WEB, 'app/(portal)/admin/campanas');
const adminFiles = walk(adminDir).filter((f) => f.endsWith('.tsx'));
const adminSrc = adminFiles.map(read).join('\n');
assert(!/useSendAdminCampaign|useCancelAdminCampaign|useArchiveAdminCampaign|useDeleteAdminCampaignDraft|useCreateAdminCampaign|useUpdateAdminCampaign/.test(adminSrc), 'the legacy admin screens do not use any write hook');
assert(!/Enviar campaña|Nueva campaña|Eliminar borrador|Confirmar envío/.test(adminSrc), 'the legacy admin screens offer no create / send / delete action');
assert(/redirect\('\/admin\/campanas'\)/.test(read(path.join(adminDir, 'nueva/page.tsx'))), 'the legacy «new campaign» route only redirects to the history');
const adminQuery = read(path.join(WEB, 'lib/query/admin-campaigns.ts'));
assert(!/useMutation/.test(adminQuery), 'the legacy admin query module has no mutation left');
const nav = read(path.join(WEB, 'lib/navigation/portalNavConfig.ts'));
assert(/\/admin\/campanas', label: 'Historial de campañas'/.test(nav), 'the admin navigation points to the history');

// ---- consumer: the legacy opt-in toggle is gone; the ledger card is the way (D-MKT-51)
assert(!fs.existsSync(path.join(WEB, 'components/me/MeAccountCommunicationsSection.tsx')), 'the legacy «Comunicaciones» section was removed');
assert(!/MeAccountCommunicationsSection/.test(read(path.join(WEB, 'app/(portal)/me/account/page.tsx'))) && /MeCommercialConsentCard variant="account"/.test(read(path.join(WEB, 'app/(portal)/me/account/page.tsx'))), 'the account page keeps the consent card (grant and revoke) and not the legacy toggle');
const card = read(path.join(WEB, 'components/me/MeCommercialConsentCard.tsx'));
assert(/action: 'GRANT'/.test(card) && (card.match(/action: 'REVOKE'/g) ?? []).length >= 3, 'the consent card can grant and has several accessible ways to revoke (including the old legacy subscription)');
assert(!/usePatchMeMarketingPreferences/.test(read(path.join(WEB, 'lib/query/me-portal.ts'))), 'no hook can send the retired legacy opt-in');

// ---- API: fixed routes before :id; no authoring endpoint for ADMIN at the controller (the service enforces it too)
const ctrl = read(path.join(API, 'src/modules/marketing-campaigns/marketing-campaigns.controller.ts'));
const idRoute = ctrl.indexOf("@Get(':id')");
for (const r of ["@Get('capabilities')", "@Get('calendar')", "@Post('audience-estimate')", "@Post('preview')"]) {
  assert(ctrl.indexOf(r) !== -1 && ctrl.indexOf(r) < idRoute, `route ${r} is declared before :id`);
}
assert((ctrl.match(/UseGuards\(JwtOrDevAuthGuard, MarketingGuard\)/g) ?? []).length === 4 && (ctrl.match(/Cache-Control', NO_STORE/g) ?? []).length >= 25, 'every controller of the area uses the Marketing guard and private, no-store');
assert(!/@Delete\(/.test(ctrl), 'the campaigns API has no delete route (archive only)');
const planning = read(path.join(API, 'src/modules/marketing-campaigns/campaign-planning.service.ts'));
assert(/assertMarketingWriter\(ctx\)/.test(planning) && /RATE_RULES\.CAMPAIGN_PREVIEW/.test(planning) && !/process\.env/.test(planning), 'the preview enforces MARKETING for draft content, is rate limited and reads no environment directly');

console.log('\nALL MARKETING STATIC GUARDS PASSED (source scan; not runtime or browser evidence)');
