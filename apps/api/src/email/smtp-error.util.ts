import type { SendFailureKind } from '@yo-te-invito/shared';

/** Shape of the nodemailer error fields we read (all optional: any provider may omit them). */
export interface SmtpErrorLike {
  code?: string;
  responseCode?: number;
  command?: string;
  response?: string;
  rejected?: unknown[];
}

const RECIPIENT_TEXT = /5\.1\.[1-6]|user unknown|unknown user|no such (user|mailbox|recipient)|mailbox (not found|unavailable|does not exist)|recipient (address )?(rejected|not found)|does not exist|invalid (recipient|mailbox)/i;

/**
 * M5-S4 (D-MKT-42) — Classifies an SMTP failure into what we can KNOW about it. Conservative by design:
 *  - only a 550/551/553 at `RCPT TO` that talks about the MAILBOX is a confirmed rejection of the recipient (the only case that may
 *    become a HARD_BOUNCE suppression);
 *  - authentication, configuration, reputation/policy blocks (e.g. 554) and quota are OUR problems (never suppress anybody);
 *  - a timeout after the connection was established is UNCERTAIN: the provider may have accepted the message.
 * Clasificación conservadora del error SMTP.
 */
export function classifySmtpError(err: unknown): SendFailureKind {
  const e = (err && typeof err === 'object' ? err : {}) as SmtpErrorLike;
  const rc = typeof e.responseCode === 'number' ? e.responseCode : null;
  const text = `${e.response ?? ''}`;
  if (e.code === 'EAUTH' || rc === 535 || rc === 534 || rc === 530) return 'AUTH';
  if (rc !== null && rc >= 500 && e.command === 'RCPT TO') {
    return [550, 551, 553].includes(rc) && RECIPIENT_TEXT.test(text) ? 'RECIPIENT_REJECTED' : 'CONFIG';
  }
  if (rc !== null && rc >= 500) return /quota|limit|too many|rate/i.test(text) ? 'QUOTA' : 'CONFIG';
  if (rc !== null && rc >= 400) return /quota|limit|too many|rate/i.test(text) ? 'QUOTA' : 'TEMPORARY';
  if (e.code === 'ECONNECTION' || e.code === 'ESOCKET' || e.code === 'EDNS' || e.code === 'ECONNREFUSED' || e.code === 'ENOTFOUND') return 'CONNECTION';
  if (e.code === 'ETIMEDOUT') return e.command === 'CONN' ? 'CONNECTION' : 'TIMEOUT';
  if (e.code === 'ECONNRESET' || e.code === 'EPIPE') return 'TIMEOUT';
  if (e.code === 'EENVELOPE' || e.code === 'EMESSAGE') return 'CONFIG';
  return 'UNKNOWN';
}
