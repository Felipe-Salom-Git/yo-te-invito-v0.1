import { MIN_COMMERCIAL_AGE, calculateAge, validateBirthDate, type ConfirmationConfirmResponse } from '@yo-te-invito/shared';

/**
 * M5.2-S3 — Pure logic of the PUBLIC double opt-in pages (no React, no network). The server decides everything; this only prepares what
 * the person typed and translates the (uniform) answers into text. Lógica pura de las páginas públicas de suscripción.
 */

/** The e-mail link carries the token in the URL fragment (`#t=…`): browsers never send it to a server. */
export function readTokenFromHash(hash: string): string | null {
  const m = /^#t=([A-Za-z0-9_-]{43})$/.exec(hash ?? '');
  return m ? m[1] : null;
}

export function isPlausibleEmail(value: string): boolean {
  const v = value.trim();
  return v.length >= 3 && v.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);
}

export type BirthDateProblem = 'REQUIRED' | 'INVALID' | 'UNDER_AGE';

/** Early feedback only: the server validates the real date and the age again. */
export function birthDateProblem(value: string, today: Date = new Date()): BirthDateProblem | null {
  if (!value) return 'REQUIRED';
  const parsed = validateBirthDate(value, today);
  if (!parsed.ok) return 'INVALID';
  const age = calculateAge(parsed.value, today);
  return age === null ? 'INVALID' : age < MIN_COMMERCIAL_AGE ? 'UNDER_AGE' : null;
}

export const BIRTH_DATE_MESSAGES: Record<BirthDateProblem, string> = {
  REQUIRED: 'Ingresá tu fecha de nacimiento.',
  INVALID: 'La fecha de nacimiento no es válida.',
  UNDER_AGE: `Para recibir comunicaciones comerciales tenés que ser mayor de ${MIN_COMMERCIAL_AGE} años.`,
};

/** One answer for every outcome of the subscription form: it never says whether the address is known, subscribed or suppressed. */
export const SUBSCRIBE_RECEIVED_MESSAGE =
  'Recibimos tu solicitud. Si el email es válido, te vamos a enviar un mensaje para que confirmes tu suscripción. Hasta que lo confirmes no vas a recibir novedades.';

export type ConfirmOutcome =
  | { kind: 'DONE'; message: string }
  | { kind: 'TEXT_CHANGED'; textVersionId: string; version: number; text: string; message: string }
  | { kind: 'NOT_COMPLETED'; message: string };

/** The server's generic answer is shown generically: no reason is invented. */
export function describeConfirmation(res: ConfirmationConfirmResponse): ConfirmOutcome {
  if (res.status === 'CONFIRMED') return { kind: 'DONE', message: '¡Listo! Confirmaste tu suscripción. Podés darte de baja cuando quieras desde cualquier email que te enviemos.' };
  if (res.status === 'TEXT_CHANGED') {
    return { kind: 'TEXT_CHANGED', textVersionId: res.text.textVersionId, version: res.text.version, text: res.text.text, message: 'El texto cambió. Leelo y volvé a aceptar.' };
  }
  return { kind: 'NOT_COMPLETED', message: 'No pudimos completar la suscripción. El enlace puede haber vencido o ya no ser válido; si querés, pedí uno nuevo.' };
}
