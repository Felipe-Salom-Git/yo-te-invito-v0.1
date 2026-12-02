import { ConflictException, ForbiddenException, HttpException, HttpStatus, NotFoundException, UnprocessableEntityException } from '@nestjs/common';

export type DoubleOptInErrorCode = 'FORBIDDEN_ROLE' | 'SENDING_DISABLED' | 'IMPORT_NOT_FOUND' | 'IMPORT_NOT_APPROVED' | 'INVALID_INPUT';

/** Domain error of the Marketing side of the double opt-in. Fixed messages; never ids, values or other tenants' state. */
export class DoubleOptInError extends Error {
  constructor(readonly code: DoubleOptInErrorCode) {
    super(code);
    this.name = 'DoubleOptInError';
  }
}

const MESSAGES: Record<DoubleOptInErrorCode, string> = {
  FORBIDDEN_ROLE: 'Esta operación es exclusiva de las cuentas de Marketing.',
  SENDING_DISABLED: 'Los correos de confirmación no están habilitados en este entorno.',
  IMPORT_NOT_FOUND: 'No encontrado.',
  IMPORT_NOT_APPROVED: 'La evidencia de esta importación no está aprobada: no se pueden pedir confirmaciones.',
  INVALID_INPUT: 'Los datos no son válidos.',
};

export function doubleOptInErrorToHttp(error: unknown): unknown {
  if (!(error instanceof DoubleOptInError)) return error;
  const body = { code: error.code, message: MESSAGES[error.code] };
  switch (error.code) {
    case 'IMPORT_NOT_FOUND':
      return new NotFoundException(body);
    case 'FORBIDDEN_ROLE':
      return new ForbiddenException(body);
    case 'IMPORT_NOT_APPROVED':
      return new ConflictException(body);
    case 'SENDING_DISABLED':
      return new HttpException(body, HttpStatus.SERVICE_UNAVAILABLE);
    default:
      return new UnprocessableEntityException(body);
  }
}
