import type { FrozenBlock, FrozenContent } from '@yo-te-invito/shared';

/**
 * M5-S3 (D-MKT-44) — Server-side renderer of Marketing e-mails. PURE and deterministic: blocks in, HTML + text out. Every dynamic
 * value is HTML-escaped; there is no free HTML, no script, no tracking pixel and no redirect wrapper (links are the real URLs).
 * The institutional header, the footer and the unsubscribe link are fixed and cannot be removed by content.
 * Renderizador puro: escapa todo, sin HTML libre, sin scripts, sin tracking.
 */
export interface RenderInput {
  content: FrozenContent;
  /** First name of the recipient (variable `{{firstName}}`); null/empty collapses the greeting gracefully. */
  firstName: string | null;
  /** Mandatory unsubscribe link (https). */
  unsubscribeUrl: string;
  supportEmail: string;
  viewport?: 'desktop' | 'mobile';
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const BRAND = 'Yo Te Invito';
const VARIABLE = /\{\{\s*([A-Za-z0-9_]*)\s*\}\}/g;

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Replaces the whitelisted variables (anything else was rejected earlier) and tidies the spacing left by an empty value. */
export function applyVariables(text: string, vars: { firstName: string | null }): string {
  const first = (vars.firstName ?? '').trim();
  return text
    .replace(VARIABLE, (_m, name: string) => (name === 'firstName' ? first : ''))
    .replace(/[ \t]+([,.!?;:])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

const paragraphs = (text: string) => text.split(/\r?\n\r?\n/).map((p) => p.trim()).filter(Boolean);

function htmlBlock(block: FrozenBlock, vars: { firstName: string | null }): string {
  switch (block.type) {
    case 'heading':
      return `<h2 style="margin:24px 0 8px;font-size:22px;line-height:1.3;color:#111827">${escapeHtml(applyVariables(block.text, vars))}</h2>`;
    case 'paragraph':
      return paragraphs(applyVariables(block.text, vars))
        .map((p) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.55;color:#1f2937">${escapeHtml(p).replace(/\r?\n/g, '<br>')}</p>`)
        .join('');
    case 'image':
      return `<p style="margin:0 0 14px"><img src="${escapeHtml(block.url)}" alt="${escapeHtml(applyVariables(block.alt, vars))}" width="560" style="display:block;width:100%;max-width:560px;height:auto;border:0;border-radius:8px"></p>`;
    case 'button':
      return `<p style="margin:8px 0 20px"><a href="${escapeHtml(block.url)}" style="display:inline-block;background:#e11d48;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:8px">${escapeHtml(applyVariables(block.label, vars))}</a></p>`;
    case 'divider':
      return '<hr style="border:0;border-top:1px solid #e5e7eb;margin:20px 0">';
    case 'publication': {
      const s = block.snapshot;
      const img = s.imageUrl ? `<img src="${escapeHtml(s.imageUrl)}" alt="${escapeHtml(s.title)}" width="560" style="display:block;width:100%;max-width:560px;height:auto;border:0">` : '';
      return (
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden"><tr><td>${img}` +
        `<div style="padding:14px 16px"><div style="font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:#6b7280">${escapeHtml(s.typeLabel)}</div>` +
        `<div style="font-size:18px;font-weight:700;color:#111827;margin:4px 0">${escapeHtml(s.title)}</div>` +
        (s.description ? `<div style="font-size:14px;color:#374151;margin-bottom:6px">${escapeHtml(s.description)}</div>` : '') +
        (s.commercialInfo ? `<div style="font-size:14px;font-weight:600;color:#be123c;margin-bottom:10px">${escapeHtml(s.commercialInfo)}</div>` : '') +
        `<a href="${escapeHtml(s.url)}" style="display:inline-block;background:#e11d48;color:#ffffff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:8px">${s.contentType === 'GASTRO_LOCATION' ? 'Visitar local' : 'Ver publicación'}</a></div></td></tr></table>`
      );
    }
  }
}

function textBlock(block: FrozenBlock, vars: { firstName: string | null }): string {
  switch (block.type) {
    case 'heading':
      return applyVariables(block.text, vars).toUpperCase();
    case 'paragraph':
      return applyVariables(block.text, vars);
    case 'image':
      return `[Imagen: ${applyVariables(block.alt, vars)}]`;
    case 'button':
      return `${applyVariables(block.label, vars)}: ${block.url}`;
    case 'divider':
      return '----------';
    case 'publication': {
      const s = block.snapshot;
      return [s.typeLabel.toUpperCase(), s.title, s.description, s.commercialInfo, s.url].filter(Boolean).join('\n');
    }
  }
}

export function renderCampaignEmail(input: RenderInput): RenderedEmail {
  const vars = { firstName: input.firstName };
  const width = input.viewport === 'mobile' ? 360 : 600;
  const body = input.content.blocks.map((b) => htmlBlock(b, vars)).join('\n');
  const pre = input.content.preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(input.content.preheader)}</div>` : '';
  const html =
    `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(input.content.subject)}</title></head>` +
    `<body style="margin:0;padding:0;background:#f3f4f6;font-family:Arial,Helvetica,sans-serif">${pre}` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:16px 8px">` +
    `<table role="presentation" width="${width}" cellpadding="0" cellspacing="0" style="width:100%;max-width:${width}px;background:#ffffff;border-radius:12px;overflow:hidden">` +
    `<tr><td style="background:#111827;color:#ffffff;padding:16px 24px;font-size:20px;font-weight:700">${BRAND}</td></tr>` +
    `<tr><td style="padding:24px">${body}</td></tr>` +
    `<tr><td style="padding:16px 24px;background:#f9fafb;font-size:12px;line-height:1.5;color:#6b7280">` +
    `Recibís este email porque diste tu consentimiento para recibir novedades de ${BRAND}.<br>` +
    `<a href="${escapeHtml(input.unsubscribeUrl)}" style="color:#6b7280">Darme de baja de los emails promocionales</a>` +
    ` · Consultas: ${escapeHtml(input.supportEmail)}</td></tr></table></td></tr></table></body></html>`;
  const text = [
    BRAND,
    '',
    ...input.content.blocks.map((b) => textBlock(b, vars)),
    '',
    `Recibís este email porque diste tu consentimiento para recibir novedades de ${BRAND}.`,
    `Darme de baja: ${input.unsubscribeUrl}`,
    `Consultas: ${input.supportEmail}`,
  ].join('\n');
  return { subject: input.content.subject, html, text };
}
