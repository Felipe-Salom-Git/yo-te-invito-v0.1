/**
 * M5.1-S3 — Isolation of the e-mail preview (D-MKT-52). The HTML comes from THE SERVER renderer (single source of truth); this module
 * only wraps it so the browser cannot do anything beyond painting it:
 *  - the iframe uses `sandbox=""` (no scripts, no same-origin: no access to the portal session, no forms, no popups, no top navigation);
 *  - a Content-Security-Policy in the document itself: nothing is allowed except https images and inline styles (no fonts, frames,
 *    connections, scripts or form targets);
 *  - `<base target="_blank">`: a click on a link cannot navigate the frame (popups are not allowed by the sandbox, so it does nothing).
 * Aislamiento de la vista previa: sin scripts, sin acceso a la sesión, sin solicitudes no autorizadas, sin navegación.
 */
export const PREVIEW_SANDBOX = '';
export const PREVIEW_REFERRER_POLICY = 'no-referrer';
export const PREVIEW_CSP = "default-src 'none'; img-src https:; style-src 'unsafe-inline'; form-action 'none'";

const HEAD_OPEN = /<head(\s[^>]*)?>/i;

/** Returns the document to put in `srcdoc`. If the HTML has no <head> it is wrapped in a minimal one (it never trusts the input shape). */
export function isolatePreviewHtml(html: string): string {
  const guard = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}"><base target="_blank">`;
  if (HEAD_OPEN.test(html)) return html.replace(HEAD_OPEN, (m) => `${m}${guard}`);
  return `<!doctype html><html><head><meta charset="utf-8">${guard}</head><body>${html}</body></html>`;
}

export const PREVIEW_WIDTHS = { desktop: 640, mobile: 380 } as const;
