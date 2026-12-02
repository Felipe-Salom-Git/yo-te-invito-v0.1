import type { SendFailureKind } from '@yo-te-invito/shared';

export interface SendEmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
  /** Override default `MAIL_FROM` / `EMAIL_FROM`. */
  from?: string;
  /** Override default `MAIL_REPLY_TO`. */
  replyTo?: string;
  /** Extra headers (M5: `List-Unsubscribe`, `List-Unsubscribe-Post`). Transactional mail does not use them. */
  headers?: Record<string, string>;
  /** Stable `Message-ID` (M5: reused by every retry of a recipient; it does NOT guarantee deduplication by the provider). */
  messageId?: string;
}

export type SendEmailResult =
  | { ok: true; providerMessageId?: string }
  | {
      ok: false;
      errorCode: string;
      retryable: boolean;
      message?: string;
      /** M5 (additive): what the provider told us, when it can tell. `retryable` keeps its previous meaning for transactional mail. */
      failureKind?: SendFailureKind;
    };
