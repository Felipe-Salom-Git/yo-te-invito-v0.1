/**
 * V3.4-E3 — "Instalar Yo Te Invito": platform matrix, manifest / icons and guards (scanner untouched).
 * Matriz de plataformas, manifest e íconos, y guardas (el scanner no se toca).
 * Run: pnpm --filter api run test:web-pwa-install
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  PWA_INSTALL_CAPTURE_SCRIPT,
  detectPwaPlatform,
  resolvePwaInstallMode,
  shouldShowPwaInstallAction,
  type PwaInstallState,
} from './pwaInstall';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`FAIL: ${msg}`);
  console.log('OK:', msg);
}

const webRoot = resolve(__dirname, '../..');
const repoRoot = resolve(webRoot, '../..');
const read = (rel: string) => readFileSync(join(webRoot, rel), 'utf8');

const UA = {
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  desktopChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  ipadOs:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  instagramIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0',
  facebookAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 [FBAN/EMA;FBLC/es_LA;FBAV/440.0]',
  firefoxDesktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
};

function mode(ua: string, extra: Partial<PwaInstallState> = {}, touchPoints = 0) {
  return resolvePwaInstallMode({
    ...detectPwaPlatform(ua, touchPoints),
    isStandalone: false,
    hasDeferredPrompt: false,
    installedFlag: false,
    ...extra,
  });
}

// ---------- Platform matrix ----------
assert(mode(UA.androidChrome, { hasDeferredPrompt: true }) === 'native', 'Android Chrome with prompt → native prompt');
assert(mode(UA.androidChrome) === 'unavailable', 'Android Chrome before the prompt fires → hidden');
assert(mode(UA.desktopChrome, { hasDeferredPrompt: true }) === 'native', 'desktop Chrome / Edge → native prompt');
assert(mode(UA.iphoneSafari) === 'ios-manual', 'iPhone Safari → "Agregar a inicio" steps');
assert(mode(UA.ipadOs, {}, 5) === 'ios-manual', 'iPadOS (Mac UA + touch) → manual steps');
assert(mode(UA.macSafari, {}, 0) === 'unavailable', 'desktop Safari → hidden (no reliable flow)');
assert(mode(UA.firefoxDesktop) === 'unavailable', 'desktop Firefox → hidden');
assert(mode(UA.instagramIos) === 'in-app', 'Instagram in-app browser → "abrí en el navegador"');
assert(mode(UA.facebookAndroid) === 'in-app', 'Facebook in-app browser → "abrí en el navegador"');
assert(mode(UA.iphoneSafari, { isStandalone: true }) === 'installed', 'iOS home-screen app → hidden');
assert(mode(UA.androidChrome, { isStandalone: true, hasDeferredPrompt: true }) === 'installed', 'standalone wins');
assert(mode(UA.androidChrome, { installedFlag: true }) === 'installed', 'appinstalled flag → hidden');
assert(
  mode(UA.androidChrome, { installedFlag: true, hasDeferredPrompt: true }) === 'native',
  'uninstalled later (browser offers prompt again) → button back',
);
assert(!shouldShowPwaInstallAction('installed') && !shouldShowPwaInstallAction('unavailable'), 'hidden modes');
assert(shouldShowPwaInstallAction('native') && shouldShowPwaInstallAction('ios-manual'), 'visible modes');

// ---------- Early capture: never prompts by itself ----------
assert(PWA_INSTALL_CAPTURE_SCRIPT.includes('preventDefault()'), 'capture suppresses the mini-infobar');
assert(!/\.prompt\(/.test(PWA_INSTALL_CAPTURE_SCRIPT), 'capture never opens the prompt (no invasive popups)');
assert(read('app/layout.tsx').includes('PWA_INSTALL_CAPTURE_SCRIPT'), 'capture inlined in <head>');

// ---------- Manifest / icons ----------
type ManifestIcon = { src: string; sizes: string; type: string; purpose?: string };
const manifest = JSON.parse(read('public/manifest.json')) as {
  id?: string;
  start_url: string;
  scope?: string;
  display: string;
  icons: ManifestIcon[];
};
assert(manifest.id === '/home' && manifest.start_url === '/home', 'id = previous implicit id (no duplicate installs)');
assert(manifest.scope === '/' && manifest.display === 'standalone', 'scope / standalone');

function pngSize(rel: string): { w: number; h: number } {
  const file = join(webRoot, 'public', rel);
  assert(existsSync(file), `${rel} exists`);
  const buf = readFileSync(file);
  assert(buf.subarray(1, 4).toString() === 'PNG', `${rel} is a PNG`);
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
for (const size of [192, 512]) {
  const icon = manifest.icons.find((i) => i.sizes === `${size}x${size}` && (i.purpose ?? 'any').includes('any'));
  assert(icon, `manifest has a ${size}px "any" icon`);
  const dims = pngSize(icon.src);
  assert(dims.w === size && dims.h === size, `${icon.src} really is ${size}x${size}`);
}
const maskable = manifest.icons.find((i) => i.purpose === 'maskable');
assert(maskable && pngSize(maskable.src).w === 512, 'separate 512px maskable icon');
const apple = pngSize('pwa/apple-touch-icon.png');
assert(apple.w === 180 && apple.h === 180, 'apple-touch-icon 180x180');
assert(read('app/layout.tsx').includes("'/pwa/apple-touch-icon.png'"), 'apple-touch-icon linked');

// ---------- Placement / scanner untouched ----------
assert(read('components/footer/FooterBrandBlock.tsx').includes('<PwaInstallButton />'), 'install pill in the footer');
assert(/PwaInstallButton[\s\S]*nativeOnly/.test(read('components/NavbarUserMenu.tsx')), 'account menu: native prompt only');
const scannerCta = read('components/portal/scanner/ScannerPwaCta.tsx');
assert(!scannerCta.includes('beforeinstallprompt'), 'web scanner card no longer hijacks the web install prompt');
const scannerManifest = JSON.parse(readFileSync(join(repoRoot, 'apps/scanner/public/manifest.json'), 'utf8')) as {
  name: string;
};
assert(/scanner/i.test(scannerManifest.name), 'scanner manifest keeps its own identity');
assert(
  readFileSync(join(repoRoot, 'apps/scanner/hooks/use-pwa-install.ts'), 'utf8').includes('beforeinstallprompt'),
  'scanner keeps its own install hook',
);
assert(!/addEventListener\(\s*['"]fetch['"]/.test(read('public/push-sw.js')), 'push SW has no fetch handler (no SW cache)');

console.log('\nAll PWA install assertions passed.');
