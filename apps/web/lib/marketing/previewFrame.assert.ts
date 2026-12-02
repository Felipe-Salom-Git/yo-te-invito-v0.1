/**
 * M5.1-S3 — Unit assertions of the preview isolation (pure string logic). The real browser behaviour of `sandbox` and CSP is NOT
 * executed here (NO EJECUTADO: needs a browser).
 * Run: pnpm --filter api run test:web-marketing-preview
 */
import { PREVIEW_CSP, PREVIEW_SANDBOX, PREVIEW_REFERRER_POLICY, isolatePreviewHtml } from './previewFrame';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}

const server = '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Asunto</title></head><body><a href="https://x.test">Ir</a><img src="https://img.test/a.png"></body></html>';
const doc = isolatePreviewHtml(server);
assert(doc.indexOf('Content-Security-Policy') < doc.indexOf('<title>') && doc.indexOf('Content-Security-Policy') < doc.indexOf('<body'), 'the CSP is the first thing in <head>, before any content');
assert(doc.includes('<base target="_blank">'), 'links cannot navigate the frame');
assert(doc.includes('<a href="https://x.test">Ir</a>') && doc.includes('<img src="https://img.test/a.png">'), 'the server HTML is otherwise untouched (no second renderer)');
assert(PREVIEW_SANDBOX === '' && PREVIEW_REFERRER_POLICY === 'no-referrer', 'sandbox with NO permissions (no scripts, no same-origin, no popups, no forms) and no referrer');
assert(PREVIEW_CSP.startsWith("default-src 'none'") && PREVIEW_CSP.includes('img-src https:') && !/script-src|connect-src|frame-src|font-src/.test(PREVIEW_CSP) && !PREVIEW_CSP.includes("'unsafe-eval'"), 'CSP denies everything except https images and inline styles');
assert(isolatePreviewHtml('<HEAD data-x="1"><title>x</title></HEAD>').includes('<HEAD data-x="1"><meta http-equiv="Content-Security-Policy"'), 'a <head> with attributes or capital letters is found');
const bare = isolatePreviewHtml('<p>sin head</p>');
assert(bare.includes('Content-Security-Policy') && bare.includes('<p>sin head</p>') && bare.startsWith('<!doctype html>'), 'HTML without <head> is wrapped in a minimal document with the same policy');
assert(isolatePreviewHtml('').includes('Content-Security-Policy'), 'even an empty response is isolated');

console.log('\nALL MARKETING PREVIEW ISOLATION ASSERTIONS PASSED (pure string logic; browser sandbox/CSP behaviour NOT executed)');
