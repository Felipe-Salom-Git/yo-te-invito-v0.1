import { createHash, randomBytes } from 'node:crypto';
import { COMMERCIAL_PROMOTIONS_PURPOSE, DOI_TOKEN_BYTES } from '@yo-te-invito/shared';

/**
 * M5.2-S3 — Pure helpers of the double opt-in (no database). Tokens are 256-bit CSPRNG values, shown only inside the e-mail link
 * and stored ONLY as sha-256. Helpers puros: el token nunca se guarda ni se registra en claro.
 */

/** A fresh opaque token (base64url, 43 chars) and its storable hash. */
export function newConfirmationToken(): { token: string; tokenHash: string } {
  const token = randomBytes(DOI_TOKEN_BYTES).toString('base64url');
  return { token, tokenHash: hashConfirmationToken(token) };
}

export const hashConfirmationToken = (token: string): string => createHash('sha256').update(token, 'utf8').digest('hex');

/** `activeKey` of a pending request: one open request per identity, channel and purpose (a unique index in the database). */
export const requestActiveKey = (contactId: string, identityId: string): string => `${contactId}:${identityId}:EMAIL:${COMMERCIAL_PROMOTIONS_PURPOSE}`;

/**
 * The token travels in the URL FRAGMENT (`#t=`): fragments are never sent to the server, so they cannot reach access logs, proxies or the
 * `Referer` header. The page reads it in the browser and posts it in a body.
 */
export function buildConfirmationLink(webAppUrl: string, token: string): string {
  return `${webAppUrl.replace(/\/+$/, '')}/confirmar-suscripcion#t=${token}`;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Fixed message of the confirmation request. It is NOT a campaign: no promotion, no content chosen by Marketing, no tracking. It says who
 * asks, what for, that nothing is sent without the person's own confirmation and how to ignore it.
 */
export function buildConfirmationEmail(params: { link: string; ttlHours: number }): { subject: string; html: string; text: string } {
  const subject = 'Confirmá tu suscripción a Yo Te Invito';
  const text = [
    'Hola,',
    '',
    'Alguien pidió recibir novedades y promociones de Yo Te Invito por email con esta dirección.',
    'Si fuiste vos, confirmalo desde este enlace (vale por ' + params.ttlHours + ' horas):',
    params.link,
    '',
    'Si no fuiste vos, ignorá este mensaje: no vas a recibir nada y no se guarda ninguna suscripción.',
    '',
    'Este es un mensaje de confirmación; no contiene publicidad.',
  ].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.5;color:#1c1b1f;max-width:520px">
<p>Hola,</p>
<p>Alguien pidió recibir novedades y promociones de <strong>Yo Te Invito</strong> por email con esta dirección.</p>
<p>Si fuiste vos, confirmalo desde este enlace (vale por ${params.ttlHours} horas):</p>
<p><a href="${esc(params.link)}" style="display:inline-block;background:#1c1b1f;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Confirmar mi suscripción</a></p>
<p style="font-size:13px;color:#555">Si el botón no funciona, copiá y pegá este enlace en tu navegador:<br>${esc(params.link)}</p>
<p>Si no fuiste vos, ignorá este mensaje: no vas a recibir nada y no se guarda ninguna suscripción.</p>
<p style="font-size:12px;color:#777">Este es un mensaje de confirmación; no contiene publicidad.</p>
</div>`;
  return { subject, html, text };
}
