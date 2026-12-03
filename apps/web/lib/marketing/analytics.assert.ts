/**
 * M7-S3 — View logic of the Marketing analytics + static guardians of the new screens.
 * Run: pnpm --filter api run test:web-marketing-analytics   (pure functions and source scans; no browser, no HTTP)
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ANALYTICS_TABS,
  LINKS,
  barWidths,
  bucketLabel,
  campaignsLink,
  comparisonNote,
  consentLink,
  createdInPeriodLink,
  deltaView,
  exclusionReasonLabel,
  formatDay,
  indicatorNumber,
  isAnalyticsCategory,
  lineGeometry,
  parsePeriodParams,
  periodLabel,
  periodToParams,
} from './analyticsView';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
const P = (s: string) => new URLSearchParams(s);

// ---- period in the URL
assert(parsePeriodParams(P('')).query.preset === '30d' && parsePeriodParams(null).query.preset === '30d', 'no params => 30 days');
assert(parsePeriodParams(P('periodo=12m')).query.preset === '12m' && parsePeriodParams(P('periodo=90d')).state.preset === '90d', 'presets from the URL');
assert(parsePeriodParams(P('periodo=1y')).query.preset === '30d', 'an unknown preset falls back to the default');
const custom = parsePeriodParams(P('desde=2026-11-01&hasta=2026-11-30'));
assert(custom.query.from === '2026-11-01' && custom.query.to === '2026-11-30' && custom.query.preset === undefined && custom.state.preset === null, 'custom range from the URL');
assert(parsePeriodParams(P('desde=2026-11-01')).query.preset === '30d' && parsePeriodParams(P('desde=x&hasta=y')).query.preset === '30d', 'an incomplete or malformed range is ignored');
assert(periodToParams({ preset: '30d', from: '', to: '' }, 'contacts').toString() === '', 'the default period and tab keep the address clean');
assert(periodToParams({ preset: '7d', from: '', to: '' }, 'consents').toString() === 'tab=consents&periodo=7d', 'tab and preset are serialized');
assert(periodToParams({ preset: null, from: '2026-11-01', to: '2026-11-30' }, 'contacts').toString() === 'desde=2026-11-01&hasta=2026-11-30', 'custom range is serialized');
assert(formatDay('2026-12-03') === '03/12/2026', 'dates are shown day/month/year');
const label = periodLabel({ preset: '7d', from: '2026-11-27', to: '2026-12-03', days: 7, timeZone: 'America/Argentina/Buenos_Aires', granularity: 'DAY' });
assert(label.includes('27/11/2026 al 03/12/2026') && label.includes('7 días') && label.includes('America/Argentina/Buenos_Aires'), 'the period and the time zone are always shown');
assert(comparisonNote({ available: true, from: '2026-11-20', to: '2026-11-26' }).includes('20/11/2026 al 26/11/2026'), 'comparison note names the previous period');
assert(comparisonNote({ available: false, reason: 'INSUFFICIENT_HISTORY', dataSince: '2026-12-01T10:00:00.000Z' }).includes('01/12/2026') && comparisonNote({ available: false, reason: 'NO_DATA', dataSince: null }).includes('todavía no hay datos'), 'no comparison explains why');
assert(isAnalyticsCategory('consents') && !isAnalyticsCategory('admin') && !isAnalyticsCategory(null), 'tab ids are validated');
assert(ANALYTICS_TABS.map((t) => t.id).join() === 'contacts,demographics,captation,consents,campaigns,activity', 'six tabs in a fixed order');

// ---- numbers and comparison wording
assert(indicatorNumber({ status: 'OK', value: 0 }).text === '0' && indicatorNumber({ status: 'OK', value: 0 }).ok, 'a real zero is shown as 0');
const nc = indicatorNumber({ status: 'NOT_COMPUTABLE', reason: 'CANDIDATE_LIMIT_EXCEEDED', limit: 5000 });
assert(!nc.ok && nc.text.includes('No calculable') && !/^0$/.test(nc.text), 'a figure over the limit is «not computable», never zero');
assert(indicatorNumber({ status: 'NOT_COMPUTABLE', reason: 'PERIOD_VOLUME_EXCEEDED', limit: 50000 }).text.includes('período más corto'), 'an overflowing period suggests a shorter one');
assert(indicatorNumber({ status: 'UNAVAILABLE', reason: 'sin dato' }).text === 'No disponible: sin dato', 'unavailable carries its reason');
assert(deltaView({ current: 10, previous: 8, delta: 2, deltaPct: 25 }).text.startsWith('+2 (+25 %)') && deltaView({ current: 10, previous: 8, delta: 2, deltaPct: 25 }).tone === 'up', 'increase');
assert(deltaView({ current: 4, previous: 8, delta: -4, deltaPct: -50 }).text.startsWith('−4 (−50 %)') && deltaView({ current: 4, previous: 8, delta: -4, deltaPct: -50 }).tone === 'down', 'decrease');
assert(deltaView({ current: 5, previous: 0, delta: 5, deltaPct: null }).text === '+5 · antes: 0', 'a change over a zero base has no percentage');
assert(deltaView({ current: 5, previous: 5, delta: 0, deltaPct: 0 }).tone === 'flat', 'no change');
assert(deltaView({ current: 5, previous: null, delta: null, deltaPct: null }).text === 'Sin comparación', 'no comparison is said, not shown as zero change');

// ---- charts
assert(barWidths([10, 5, 0]).join() === '100,50,0' && barWidths([0, 0]).join() === '0,0' && barWidths([]).length === 0, 'bars are relative to the largest value; all zero => no bars');
const g = lineGeometry([{ bucket: '2026-12-01', count: 0 }, { bucket: '2026-12-02', count: 4 }, { bucket: '2026-12-03', count: 2 }], 100, 50, 5);
assert(g.max === 4 && g.coords.length === 3 && g.coords[0].y === 45 && g.coords[1].y === 5 && g.coords[2].y === 25 && g.coords[0].x === 5 && g.coords[2].x === 95, 'the line chart starts at zero and scales to the maximum');
assert(lineGeometry([], 100, 50).coords.length === 0 && lineGeometry([{ bucket: 'x', count: 3 }], 100, 50).coords.length === 1, 'empty and single-point series do not break');
assert(bucketLabel('2026-12-03') === '03/12' && bucketLabel('2026-12') === '12/2026', 'bucket labels');

// ---- links reuse the existing lists
assert(LINKS.registered.includes('account=REGISTERED') && LINKS.external.includes('population=EXTERNAL') && LINKS.eligible.includes('eligibleEmail=true'), 'links open the CRM with the same filters');
assert(createdInPeriodLink({ from: '2026-11-27', to: '2026-12-03' }) === '/marketing/contactos?createdFrom=2026-11-27&createdTo=2026-12-03' && createdInPeriodLink({ from: 'a', to: 'b' }, 'EXTERNAL').startsWith('/marketing/contactos?population=EXTERNAL&'), 'period links use the CRM date filter');
assert(consentLink('REVOKED') === '/marketing/contactos?consentChannel=EMAIL&consentStatus=REVOKED', 'consent links');
assert(campaignsLink({ status: 'COMPLETED' }) === '/marketing/campanas?status=COMPLETED' && campaignsLink({}) === '/marketing/campanas' && campaignsLink({ objective: 'NONE' }).includes('objective=NONE'), 'campaign links use the existing list filters');
assert(exclusionReasonLabel('CONSENT_REVOKED') !== 'CONSENT_REVOKED' && exclusionReasonLabel('SOMETHING_NEW') === 'SOMETHING_NEW', 'known exclusion reasons are translated; unknown ones are shown as they are');

// ---- static guardians of the screens
const root = join(__dirname, '..', '..');
const compDir = join(root, 'components', 'marketing', 'analytics');
const comps = readdirSync(compDir).filter((f) => f.endsWith('.tsx'));
const all = comps.map((f) => readFileSync(join(compDir, f), 'utf8')).join('\n') + readFileSync(join(root, 'lib', 'marketing', 'analyticsView.ts'), 'utf8');
assert(comps.length >= 8, 'the analytics components exist');
assert(!/\bfetch\(|localStorage|sessionStorage|axios/.test(all), 'no direct fetch or browser storage in the analytics screens (repositories only)');
assert(!/dangerouslySetInnerHTML|<img\b|<script|chart\.js|recharts|d3-/.test(all), 'no injected HTML, remote image or chart library');
assert(!/Math\.random|faker|mock|fixture|lorem/i.test(all), 'no invented or demo data in the operating portal');
assert(!/exportar|descargar|download|\.csv|Blob\(/i.test(all), 'no export of any kind');
const visibleSource = comps.map((f) => readFileSync(join(compDir, f), 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/Entrega efectiva, aperturas y conversión/g, '');
assert(!/\b(apertura|aperturas|clic|clics|clicks|abiertos)\b/i.test(visibleSource),'no opens or clicks are shown (only the declaration that they are not available)');
for (const f of comps) assert(readFileSync(join(compDir, f), 'utf8').split('\n').length <= 320, `${f} stays within the size rule`);
const page = readFileSync(join(root, 'app', '(marketing)', 'marketing', 'metricas', 'page.tsx'), 'utf8');
assert(/AnalyticsPageClient/.test(page), 'the metrics page renders the analytics client');
console.log('ALL OK');
