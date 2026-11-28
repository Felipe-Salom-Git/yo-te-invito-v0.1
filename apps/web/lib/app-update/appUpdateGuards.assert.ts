/**
 * V3.4-E3 — Update guards: build id generation, never-cached version routes, no automatic reloads,
 * unsaved-form protection, scanner busy wiring and no indiscriminate skipWaiting.
 * Guardas de actualización: id de build, endpoints sin caché, sin recargas automáticas, formularios y scanner.
 * Run: pnpm --filter api run test:web-app-update-guards
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { isTrackedEditableField } from './unsavedChanges';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log('OK:', msg);
}

const repoRoot = resolve(__dirname, '../../../..');
const read = (rel: string) => readFileSync(join(repoRoot, rel), 'utf8');

// ---------- Build id ----------
{
  const { resolveAppBuildId } = createRequire(__filename)(join(repoRoot, 'scripts/app-build-id.cjs')) as {
    resolveAppBuildId: () => string;
  };
  const saved = process.env.APP_BUILD_ID;
  process.env.APP_BUILD_ID = 'release-2026.11.28';
  assert(resolveAppBuildId() === 'release-2026.11.28', 'APP_BUILD_ID env pins the id (CI / deploy)');

  process.env.APP_BUILD_ID = 'bad id; rm -rf';
  const generated = resolveAppBuildId();
  assert(/^([0-9a-f]{4,40}|nogit)-[0-9a-z]+$/.test(generated), `unsafe env ignored, generated "${generated}"`);
  assert(resolveAppBuildId() === generated, 'same id for every config evaluation of one build');

  delete process.env.APP_BUILD_ID;
  const first = resolveAppBuildId();
  const until = Date.now() + 5;
  while (Date.now() < until) {
    /* next millisecond */
  }
  delete process.env.APP_BUILD_ID;
  const second = resolveAppBuildId();
  assert(first !== second, 'two builds of the same commit get different ids (no manual increments)');
  if (saved === undefined) delete process.env.APP_BUILD_ID;
  else process.env.APP_BUILD_ID = saved;
}

for (const app of ['web', 'scanner'] as const) {
  const config = read(`apps/${app}/next.config.js`);
  assert(config.includes('resolveAppBuildId()'), `${app}: build id from the shared script`);
  assert(/generateBuildId:\s*async \(\) => APP_BUILD_ID/.test(config), `${app}: Next build id = app build id`);
  assert(config.includes('NEXT_PUBLIC_APP_BUILD_ID: APP_BUILD_ID'), `${app}: id inlined for the client`);

  const route = read(`apps/${app}/app/api/app-version/route.ts`);
  assert(route.includes("export const dynamic = 'force-dynamic'"), `${app}: version route is dynamic`);
  assert(route.includes("'Cache-Control': 'no-store, max-age=0'"), `${app}: version route never cached`);
}

// ---------- No automatic reloads / no skipWaiting ----------
{
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      if (f === 'node_modules' || f === '.next' || f.startsWith('.')) return [];
      const p = join(dir, f);
      return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx|js)$/.test(f) ? [p] : [];
    });
  const files = [...walk(join(repoRoot, 'apps/web')), ...walk(join(repoRoot, 'apps/scanner'))].filter(
    (f) => !f.endsWith('.assert.ts'),
  );
  const skipWaiting = files.filter((f) => /skipWaiting\s*\(/.test(readFileSync(f, 'utf8')));
  assert(skipWaiting.length === 0, `no skipWaiting() anywhere (${skipWaiting.join(', ')})`);

  for (const hook of ['apps/web/lib/app-update/useAppUpdate.ts', 'apps/scanner/lib/hooks/use-app-update.ts']) {
    const src = read(hook);
    const reloads = src.match(/location\.reload\(/g) ?? [];
    assert(reloads.length === 1, `${hook}: a single reload call`);
    const applyBody = src.slice(src.indexOf('const applyUpdate'));
    assert(applyBody.includes('location.reload('), `${hook}: reload only inside applyUpdate (user click)`);
    assert(src.includes("prompt.kind !== 'available'"), `${hook}: never reloads from the failed state (no loops)`);
  }
  for (const banner of ['apps/web/components/app-update/AppUpdateNotifier.tsx', 'apps/scanner/components/ScannerUpdateBanner.tsx']) {
    assert(!read(banner).includes('location.reload'), `${banner}: no direct reload`);
  }
}

// ---------- Web banner ----------
{
  const notifier = read('apps/web/components/app-update/AppUpdateNotifier.tsx');
  assert(notifier.includes('Hay una nueva versión de Yo Te Invito disponible.'), 'web banner copy');
  assert(/>\s*Actualizar\s*</.test(notifier), 'web button "Actualizar"');
  assert(notifier.includes('hasUnsavedChanges() && !window.confirm('), 'unsaved form asks before reloading');
  assert(notifier.includes("'/checkout'"), 'banner waits while on checkout');
  assert(notifier.includes('disabled={!online}'), 'offline: button disabled');
  assert(notifier.includes("process.env.NODE_ENV === 'production'"), 'dev server never prompts');
  assert(read('apps/web/app/layout.tsx').includes('<AppUpdateNotifier />'), 'mounted in the root layout');
}

// ---------- Unsaved-form predicate ----------
{
  const base = { insideForm: true, insideSearch: false, isContentEditable: false };
  assert(isTrackedEditableField({ ...base, tagName: 'INPUT', type: 'text' }), 'text input in a form counts');
  assert(isTrackedEditableField({ ...base, tagName: 'INPUT', type: 'email' }), 'email input counts');
  assert(isTrackedEditableField({ ...base, tagName: 'SELECT' }), 'select in a form counts');
  assert(isTrackedEditableField({ ...base, insideForm: false, tagName: 'TEXTAREA' }), 'any textarea counts');
  assert(isTrackedEditableField({ ...base, insideForm: false, tagName: 'DIV', isContentEditable: true }), 'rich text counts');
  assert(!isTrackedEditableField({ ...base, tagName: 'INPUT', type: 'search' }), 'search box ignored');
  assert(!isTrackedEditableField({ ...base, insideSearch: true, tagName: 'INPUT', type: 'text' }), 'role=search ignored');
  assert(!isTrackedEditableField({ ...base, insideForm: false, tagName: 'INPUT', type: 'text' }), 'loose filter input ignored');
  assert(!isTrackedEditableField({ ...base, tagName: 'INPUT', type: 'submit' }), 'buttons ignored');
}

// ---------- Scanner: never during a validation ----------
{
  const banner = read('apps/scanner/components/ScannerUpdateBanner.tsx');
  assert(banner.includes('Hay una actualización del scanner disponible.'), 'scanner banner copy');
  assert(banner.includes('Actualizar scanner'), 'scanner button "Actualizar scanner"');
  assert(banner.includes('disabled={busy || !online}'), 'button disabled while busy or offline');
  assert(banner.includes('if (isScannerBusy()) return;'), 'click re-checks busy at the last moment');
  const door = read('apps/scanner/components/DoorScannerClient.tsx');
  assert(
    door.includes(
      "useReportScannerBusy(scanMode === 'scanning' || scanMode === 'validating' || loading || scanModalOpen || syncing)",
    ),
    'door scanner reports camera, validation, request, result modal and offline sync as busy',
  );
  assert(read('apps/scanner/app/layout.tsx').includes('<ScannerUpdateBanner />'), 'scanner banner mounted');
  const scannerHook = read('apps/scanner/lib/hooks/use-app-update.ts');
  assert(scannerHook.includes("storagePrefix") && banner.includes("storagePrefix: 'yts'"), 'scanner keys separate from web');
}

console.log('\nAll app update guard assertions passed.');
