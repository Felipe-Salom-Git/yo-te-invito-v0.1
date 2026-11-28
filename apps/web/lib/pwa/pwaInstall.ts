/**
 * V3.4-E3 — "Instalar Yo Te Invito": pure install-mode logic (no DOM access).
 * Lógica pura para decidir qué opción de instalación mostrar.
 *
 * - `native`: Chromium (Android / desktop) fired `beforeinstallprompt`; the button opens the browser prompt.
 * - `ios-manual`: Safari on iPhone / iPad has no prompt; the button shows "Agregar a inicio" steps.
 * - `in-app`: Instagram / Facebook / TikTok in-app browsers cannot install; we suggest opening the browser.
 * - `installed`: already running as an installed app, or the browser reported the install.
 * - `unavailable`: nothing reliable to offer (desktop Safari, Firefox, prompt not fired yet). Button hidden.
 */
export type PwaInstallMode = 'native' | 'ios-manual' | 'in-app' | 'installed' | 'unavailable';

export type PwaPlatform = {
  isIos: boolean;
  isInAppBrowser: boolean;
};

export type PwaInstallState = PwaPlatform & {
  isStandalone: boolean;
  hasDeferredPrompt: boolean;
  installedFlag: boolean;
};

export const PWA_INSTALLED_STORAGE_KEY = 'yti:pwa:installed';
export const PWA_INSTALL_PROMPT_EVENT = 'yti:installprompt';

const IN_APP_BROWSER_RE = /\b(FBAN|FBAV|FB_IAB|Instagram|Line\/|TikTok|musical_ly|Snapchat|Twitter)\b/i;

/** iPadOS 13+ reports a Macintosh UA; touch points tell it apart from a Mac. */
export function detectPwaPlatform(userAgent: string, maxTouchPoints = 0): PwaPlatform {
  const ua = userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  return { isIos, isInAppBrowser: IN_APP_BROWSER_RE.test(ua) };
}

export function resolvePwaInstallMode(state: PwaInstallState): PwaInstallMode {
  if (state.isStandalone) return 'installed';
  if (state.hasDeferredPrompt) return 'native';
  if (state.isInAppBrowser) return 'in-app';
  if (state.installedFlag) return 'installed';
  if (state.isIos) return 'ios-manual';
  return 'unavailable';
}

export function shouldShowPwaInstallAction(mode: PwaInstallMode): boolean {
  return mode === 'native' || mode === 'ios-manual' || mode === 'in-app';
}

/**
 * Early capture of `beforeinstallprompt` (inline in <head>), so the event is not lost before React hydrates.
 * Only prevents the mini-infobar; never prompts by itself.
 */
export const PWA_INSTALL_CAPTURE_SCRIPT = `(function(){try{window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__ytiInstallPrompt=e;window.dispatchEvent(new Event('${PWA_INSTALL_PROMPT_EVENT}'));});window.addEventListener('appinstalled',function(){window.__ytiInstallPrompt=null;try{localStorage.setItem('${PWA_INSTALLED_STORAGE_KEY}','1');}catch(_){}window.dispatchEvent(new Event('${PWA_INSTALL_PROMPT_EVENT}'));});}catch(e){}})();`;
