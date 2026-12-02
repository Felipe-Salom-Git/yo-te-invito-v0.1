import { ApiClientError } from '@/lib/api/client';
import { getErrorMessage } from '@/lib/errors';

export type StaffOperationKind = 'create' | 'password' | 'other';

/**
 * User-facing message for a failed staff-account operation (M1.1-S3).
 * Mensaje para una operación de cuenta de staff fallida.
 *
 * The API commits state and audit atomically, so an HTTP error answer means "nothing happened". But a network
 * failure, timeout or 5xx from a proxy can ALSO happen after a successful commit, so for those the outcome is
 * UNKNOWN: we never invite a blind retry; we point to the list and to the safe recovery (reset the password,
 * which issues a new one and revokes every session).
 * Un error 4xx significa «no pasó nada»; ante red/5xx el resultado es desconocido: se guía a revisar y restablecer.
 */
export function describeStaffOperationError(error: unknown, kind: StaffOperationKind): string {
  if (error instanceof ApiClientError && error.status >= 400 && error.status < 500) {
    const base = getErrorMessage(error);
    if (kind === 'create' && error.status === 409) {
      return `${base} Si acabás de crearla y no llegaste a ver la contraseña, buscala en el listado y generá una nueva con «Contraseña».`;
    }
    return base;
  }
  if (kind === 'create') {
    return 'No pudimos confirmar el resultado. Antes de reintentar, revisá el listado: si la cuenta ya existe, generá una contraseña nueva desde «Contraseña» (la anterior queda anulada).';
  }
  if (kind === 'password') {
    return 'No pudimos confirmar el resultado. Generá una contraseña nueva: anula la anterior y cierra todas las sesiones de la cuenta.';
  }
  return 'No pudimos confirmar el resultado. Recargá el listado para ver el estado actual de la cuenta antes de reintentar.';
}
