/**
 * M1-S4 — Unit assertions (pure logic, no React / DB / HTTP) for the internal Marketing portal.
 * Aserciones unitarias de la lógica pura del portal de Marketing: decisión del gate (sin bucles de redirección),
 * navegación («Próximamente» sin enlaces), menú y navbar del staff.
 *
 * NOT covered here (needs a browser / real session / migrated PostgreSQL): rendering, theme and responsive
 * behaviour, real `/marketing/me` answers. Those stay «NO EJECUTADO».
 *
 * Run: pnpm --filter api run test:web-marketing-portal
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Role } from '@yo-te-invito/shared';
import { describeStaffOperationError } from './staffOperationErrors';
import { getFooterVariant } from '../navigation/footerVisibility';
import { PORTAL_NAV_BY_KEY } from '../navigation/portalNavConfig';
import { ApiClientError } from '../api/client';
import { shouldRetryQuery } from '../query/queryRetry';
import { getDefaultPortalHomeForRole, isSafePostLoginCallbackUrl } from '../navigation/rolePortalHome';
import { getUserMenuLoggedInItems } from '../navigation/userNavConfig';
import {
  MARKETING_NAV_GROUPS,
  MARKETING_SOON_LABEL,
  isMarketingNavItemActive,
} from './marketingNavConfig';
import {
  decideMarketingGate,
  isMarketingPortalRole,
  marketingMeStateFromError,
  marketingMeStateFromQuery,
  type MarketingMeState,
  type MarketingSessionStatus,
} from './portalGate';
import { getNavbarChrome, isConsumerQueryAllowed, isInternalStaffRole } from './staffChrome';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log(`OK: ${msg}`);
}

const SESSION_STATES: MarketingSessionStatus[] = ['loading', 'authenticated', 'unauthenticated'];
const ME_STATES: MarketingMeState[] = ['idle', 'loading', 'success', 'forbidden', 'unauthorized', 'error'];
const ALL_ROLES: unknown[] = [...Object.values(Role), undefined, 'UNKNOWN_ROLE'];

function testGateMatrix() {
  let combos = 0;
  for (const sessionStatus of SESSION_STATES) {
    for (const role of ALL_ROLES) {
      for (const me of ME_STATES) {
        combos += 1;
        const d = decideMarketingGate({ sessionStatus, role, me });
        if (sessionStatus === 'loading') {
          assert(d.kind === 'loading', `loading session → loader (${String(role)}/${me})`);
        } else if (sessionStatus === 'unauthenticated') {
          assert(d.kind === 'redirect-login', `no session → login (${String(role)}/${me})`);
        } else if (!isMarketingPortalRole(role)) {
          assert(d.kind === 'redirect-home', `role ${String(role)} never reaches the portal (${me})`);
        } else {
          const expected = { success: 'ready', forbidden: 'forbidden', unauthorized: 'session-invalid', error: 'error', idle: 'loading', loading: 'loading' }[me];
          assert(d.kind === expected, `staff-area role ${String(role)} + ${me} → ${expected}`);
        }
        // `ready` requires an authenticated session, an allowed role AND the server's approval.
        if (d.kind === 'ready') {
          assert(sessionStatus === 'authenticated' && isMarketingPortalRole(role) && me === 'success', 'ready only with session + role + server approval');
        }
      }
    }
  }
  assert(combos === 3 * ALL_ROLES.length * 6, `exhaustive matrix covered (${combos} combinations)`);
}

function testNoRedirectLoops() {
  // Redirect targets: unauthenticated → /marketing/login (a public page that does not redirect when unauthenticated);
  // other roles → their own portal home, which must never be /marketing or /marketing/login.
  for (const role of Object.values(Role).filter((r) => !isMarketingPortalRole(r))) {
    const home = getDefaultPortalHomeForRole(role);
    assert(!home.startsWith('/marketing'), `${role} is redirected to its own portal (${home}), never back into /marketing`);
  }
  // Terminal denials never redirect.
  for (const me of ['forbidden', 'unauthorized', 'error'] as const) {
    const d = decideMarketingGate({ sessionStatus: 'authenticated', role: Role.MARKETING, me });
    assert(!d.kind.startsWith('redirect'), `denial "${me}" is a terminal screen, not a redirect (no loops)`);
  }
  assert(getDefaultPortalHomeForRole(Role.MARKETING) === '/marketing', 'MARKETING post-login home is /marketing');
  assert(getDefaultPortalHomeForRole(Role.ADMIN) === '/admin', 'ADMIN home is unchanged (/admin)');
  assert(marketingMeStateFromError(403) === 'forbidden' && marketingMeStateFromError(401) === 'unauthorized', 'API 403/401 map to forbidden/session-invalid');
  assert(marketingMeStateFromError(500) === 'error' && marketingMeStateFromError(undefined) === 'error', 'other failures map to error (retryable)');
}

function testNavigation() {
  const labels = MARKETING_NAV_GROUPS.map((g) => [g.label, g.items.map((i) => i.label)]);
  assert(
    JSON.stringify(labels) ===
      JSON.stringify([
        ['General', ['Dashboard']],
        ['Contactos', ['Base de contactos', 'Nuevo contacto', 'Importaciones', 'Segmentación', 'Listados']],
        ['Comunicación', ['Campañas Email', 'Plantillas', 'Resultados', 'Remitentes', 'Campañas WhatsApp']],
        ['Planificación', ['Calendario de Marketing']],
        ['Análisis', ['Métricas', 'Historial de comunicaciones']],
      ]),
    'navigation groups and sections match the approved structure',
  );
  const items = MARKETING_NAV_GROUPS.flatMap((g) => g.items);
  assert(new Set(items.map((i) => i.id)).size === items.length, 'navigation ids are unique');
  const available = items.filter((i) => !i.soon);
  assert(
    available.length === 12 &&
      available[0].id === 'dashboard' && available[0].href === '/marketing' &&
      available[1].id === 'contacts-base' && available[1].href === '/marketing/contactos' &&
      available[2].id === 'new-contact' && available[2].href === '/marketing/nuevo-contacto' &&
      available[3].id === 'imports' && available[3].href === '/marketing/importaciones' &&
      available[4].id === 'segmentation' && available[4].href === '/marketing/segmentos' &&
      available[5].id === 'lists' && available[5].href === '/marketing/destinatarios' &&
      available[6].id === 'campaigns-email' && available[6].href === '/marketing/campanas' &&
      available[7].id === 'templates' && available[7].href === '/marketing/plantillas' &&
      available[8].id === 'results' && available[8].href === '/marketing/resultados' &&
      available[9].id === 'senders' && available[9].href === '/marketing/remitentes' &&
      available[10].id === 'calendar' && available[10].href === '/marketing/calendario' &&
      available[11].id === 'metrics' && available[11].href === '/marketing/metricas' &&
      items.filter((i) => i.soon).map((i) => i.id).join(',') === 'campaigns-whatsapp,history',
    'available: dashboard, M4 sections, M5.2 captation (new contact, imports) and the M5.1 campaigns, templates, results, senders and calendar, and (M7) the metrics; WhatsApp and history stay «Próximamente»',
  );
  assert(isMarketingNavItemActive('/marketing/contactos/abc', available[1]) && !isMarketingNavItemActive('/marketing/contactos', available[0]), 'the contact detail keeps its section active; the dashboard only matches exactly');
  assert(items.filter((i) => i.soon).every((i) => i.href === undefined), '«Próximamente» sections have no href (cannot be opened)');
  assert(MARKETING_SOON_LABEL === 'Próximamente', 'disabled sections are labelled «Próximamente»');
  assert(items.filter((i) => i.soon).every((i) => !isMarketingNavItemActive('/marketing', i)), 'disabled sections are never active');
  assert(isMarketingNavItemActive('/marketing', available[0]) && !isMarketingNavItemActive('/admin', available[0]), 'dashboard is active only on /marketing');
  assert(PORTAL_NAV_BY_KEY.admin.items.some((i) => i.href === '/marketing'), 'ADMIN portal links to the Marketing tools');
  assert(PORTAL_NAV_BY_KEY.admin.items.some((i) => i.href === '/admin/marketing-staff'), 'ADMIN portal links to the staff management section');
}

function testStaffSeparation() {
  const staffMenu = getUserMenuLoggedInItems(null, Role.MARKETING);
  assert(JSON.stringify(staffMenu.map((i) => i.id)) === JSON.stringify(['portal-home', 'logout']), 'MARKETING menu: only portal + sign-out');
  assert(staffMenu.every((i) => !i.href.startsWith('/me') && !i.href.startsWith('/admin')), 'MARKETING menu has no consumer or admin links');
  assert(staffMenu.find((i) => i.id === 'portal-home')?.href === '/marketing', 'MARKETING menu points to /marketing');
  assert(staffMenu.find((i) => i.id === 'logout')?.href === '/marketing/logout', 'MARKETING sign-out returns to the staff sign-in');

  const adminMenu = getUserMenuLoggedInItems('a@b.c', Role.ADMIN);
  assert(adminMenu.some((i) => i.href === '/admin') && adminMenu.some((i) => i.href === '/logout'), 'ADMIN menu unchanged');
  const userMenu = getUserMenuLoggedInItems('u@b.c', Role.USER);
  assert(userMenu.some((i) => i.id === 'account') && userMenu.some((i) => i.id === 'tickets'), 'USER menu unchanged (account, tickets)');
  const producerMenu = getUserMenuLoggedInItems('p@b.c', Role.PRODUCER_OWNER);
  assert(producerMenu.some((i) => i.id === 'account'), 'commercial roles menu unchanged');

  const staff = getNavbarChrome(Role.MARKETING);
  assert(!staff.showCart && !staff.showPublicLinks && !staff.showMobilePublicNav && !staff.showConsumerQueries, 'MARKETING navbar: no cart, public links, public drawer or consumer queries');
  assert(staff.logoHref === '/marketing', 'MARKETING navbar logo goes to the Marketing portal');
  for (const role of [...Object.values(Role).filter((r) => r !== Role.MARKETING), undefined]) {
    const c = getNavbarChrome(role);
    assert(c.showCart && c.showPublicLinks && c.showMobilePublicNav && c.showConsumerQueries && c.logoHref === null, `navbar unchanged for ${String(role)}`);
  }
  assert(isInternalStaffRole(Role.MARKETING) && !isInternalStaffRole(Role.ADMIN) && !isInternalStaffRole(Role.SCANNER), 'only MARKETING is treated as internal staff chrome (ADMIN and SCANNER untouched)');
  assert(getFooterVariant('/marketing') === 'hidden' && getFooterVariant('/marketing/login') === 'hidden', 'no public footer on the Marketing portal and its sign-in');
  assert(getFooterVariant('/home') === 'full', 'public footer unchanged');
}

function testAuditFixes() {
  // M2 — a transient failure of a background refetch keeps a verified portal; only 401/403 withdraw access.
  const base = { enabled: true, isError: true, isSuccess: false, hasData: true };
  assert(marketingMeStateFromQuery({ ...base, errorStatus: 500 }) === 'success', 'refetch 5xx with data keeps the portal (no teardown)');
  assert(marketingMeStateFromQuery({ ...base, errorStatus: undefined }) === 'success', 'refetch network error with data keeps the portal');
  assert(marketingMeStateFromQuery({ ...base, errorStatus: 403 }) === 'forbidden', 'refetch 403 withdraws access even with cached data (revocation)');
  assert(marketingMeStateFromQuery({ ...base, errorStatus: 401 }) === 'unauthorized', 'refetch 401 withdraws access even with cached data');
  assert(marketingMeStateFromQuery({ ...base, hasData: false, errorStatus: 500 }) === 'error', 'initial failure without data is an error screen');
  assert(marketingMeStateFromQuery({ enabled: false, isError: false, isSuccess: false, hasData: false }) === 'idle', 'disabled query is idle');
  assert(marketingMeStateFromQuery({ enabled: true, isError: false, isSuccess: true, hasData: true }) === 'success', 'successful query is success');
  assert(marketingMeStateFromQuery({ enabled: true, isError: false, isSuccess: false, hasData: false }) === 'loading', 'pending query is loading');

  // M1 — open redirect hardening of the post-login callback.
  for (const bad of [
    '//evil.com',
    '/%5Cevil.com',
    '/%09/evil.com',
    '/%0A/evil.com',
    '/%2F/evil.com',
    'https://evil.com',
    'javascript:alert(1)',
    '/profiles',
    '/login',
    '/logout',
    '/marketing/login',
    '/marketing/logout',
    '/marketing/login?callbackUrl=%2Fmarketing',
    '/marketing/logout/',
    '',
    '   ',
  ]) {
    assert(!isSafePostLoginCallbackUrl(bad), `unsafe callback rejected: ${JSON.stringify(bad)}`);
  }
  for (const good of ['/marketing', '/me/tickets', '/events/abc?x=1&y=2', '/admin/usuarios', '/a%20b', '/marketing/other']) {
    assert(isSafePostLoginCallbackUrl(good), `safe callback accepted: ${JSON.stringify(good)}`);
  }

  // M3 — an authorization denial (403) is deterministic and must not be retried; other behaviour is unchanged.
  assert(!shouldRetryQuery(0, new ApiClientError('forbidden', 403)), '403 is never retried');
  assert(!shouldRetryQuery(0, new ApiClientError('unauthorized', 401)), '401 is still never retried');
  assert(shouldRetryQuery(0, new ApiClientError('boom', 500)) && shouldRetryQuery(2, new Error('network')), '5xx and network errors are still retried');
  assert(!shouldRetryQuery(3, new ApiClientError('boom', 500)), 'retries stay capped at 3');
}

function testConsumerHooksDisabledForStaff() {
  // M1.1-S1 — consumer (me/*) queries never run for internal staff; every other role is unchanged.
  assert(!isConsumerQueryAllowed(Role.MARKETING), 'consumer queries are disabled for MARKETING');
  for (const role of [...Object.values(Role).filter((r) => r !== Role.MARKETING), undefined, 'UNKNOWN_ROLE']) {
    assert(isConsumerQueryAllowed(role), `consumer queries unchanged for ${String(role)}`);
  }

  // Completeness (static): the me/* query hooks must all go through the wrapper, so no new hook can bypass it.
  const webRoot = path.resolve(process.cwd(), '..', 'web');
  const read = (rel: string) => fs.readFileSync(path.join(webRoot, rel), 'utf8');
  for (const rel of ['lib/query/me-portal.ts', 'lib/query/me-legal.ts', 'hooks/usePreferences.ts']) {
    const src = read(rel);
    assert(!/(^|[^A-Za-z])useQuery\(/.test(src), `STATIC: ${rel} has no raw useQuery( — every consumer query uses useConsumerQuery`);
    assert(/useConsumerQuery\(/.test(src), `STATIC: ${rel} uses useConsumerQuery`);
  }
  const wrapper = read('lib/query/useConsumerQuery.ts');
  assert(/isConsumerQueryAllowed\(role\)/.test(wrapper) && /\.\.\.options/.test(wrapper), 'STATIC: the wrapper only narrows `enabled` and keeps every other option');
  for (const rel of [
    'components/events/EventEngagementRow.tsx',
    'components/me/GastroFollowButton.tsx',
    'components/me/ProducerFollowButton.tsx',
    'hooks/useAddToCart.ts',
    'components/gastro/GastroDiscountClaimForm.tsx',
    'components/activities/ActivityCouponClaimForm.tsx',
  ]) {
    assert(/isInternalStaffRole\(role\)/.test(read(rel)), `STATIC: ${rel} handles internal staff explicitly`);
  }
}

function testStaffOperationErrors() {
  // M1.1-S3 — 4xx = "nothing happened"; network/5xx = unknown outcome → never a blind retry, point to the safe recovery.
  const conflict = describeStaffOperationError(new ApiClientError('dup', 409), 'create');
  assert(/generá una nueva/.test(conflict) && /Contraseña/.test(conflict), 'create 409 explains how to recover a password whose response was lost');
  assert(!/reintent/i.test(describeStaffOperationError(new ApiClientError('bad', 400), 'create')), '4xx keeps the plain API message (no retry hint)');
  for (const unknown of [new ApiClientError('boom', 500), new ApiClientError('gw', 504), new TypeError('Failed to fetch'), 'timeout']) {
    const created = describeStaffOperationError(unknown, 'create');
    assert(/No pudimos confirmar/.test(created) && /revisá el listado/.test(created) && /nueva/.test(created), `create with unknown outcome guides to the list and a reset (${String((unknown as Error).message ?? unknown)})`);
    const pwd = describeStaffOperationError(unknown, 'password');
    assert(/nueva/.test(pwd) && /sesiones/.test(pwd), 'password with unknown outcome recommends generating a new one (revokes sessions)');
    assert(/Recargá el listado/.test(describeStaffOperationError(unknown, 'other')), 'other operations with unknown outcome ask to reload the list');
  }
}

testGateMatrix();
testNoRedirectLoops();
testStaffOperationErrors();
testAuditFixes();
testConsumerHooksDisabledForStaff();
testNavigation();
testStaffSeparation();
console.log('\nALL MARKETING PORTAL LOGIC ASSERTIONS PASSED (pure logic; no browser/session/PostgreSQL/HTTP executed)');
