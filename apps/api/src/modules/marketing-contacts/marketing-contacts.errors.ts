import { HttpException, HttpStatus, NotFoundException } from '@nestjs/common';

export type MarketingContactsErrorCode = 'NOT_FOUND' | 'SEGMENT_NOT_FOUND' | 'SEGMENT_NAME_TAKEN' | 'SEGMENT_FORBIDDEN' | 'SEGMENT_LIMIT' | 'SEGMENT_INVALID' | 'QUOTA_EXCEEDED' | 'QUOTA_UNAVAILABLE';

/** Domain error of the Marketing contacts module. Mapped to HTTP with fixed messages: never ids, values or other tenants' state. */
export class MarketingContactsError extends Error {
  constructor(readonly code: MarketingContactsErrorCode, readonly retryAfterSeconds?: number) {
    super(code);
    this.name = 'MarketingContactsError';
  }
}

export function marketingContactsErrorToHttp(error: unknown): unknown {
  if (!(error instanceof MarketingContactsError)) return error;
  switch (error.code) {
    case 'NOT_FOUND':
    case 'SEGMENT_NOT_FOUND':
      // Same answer for «does not exist» and «belongs to another tenant» (anti-enumeration).
      return new NotFoundException({ code: error.code, message: 'No encontrado.' });
    case 'SEGMENT_FORBIDDEN':
      return new HttpException({ code: error.code, message: 'Solo quien creó el segmento o un administrador puede modificarlo.' }, HttpStatus.FORBIDDEN);
    case 'SEGMENT_NAME_TAKEN':
      return new HttpException({ code: error.code, message: 'Ya existe un segmento activo con ese nombre.' }, HttpStatus.CONFLICT);
    case 'SEGMENT_INVALID':
      return new HttpException({ code: error.code, message: 'Los filtros guardados del segmento ya no son válidos: editalo para poder usarlo.' }, HttpStatus.CONFLICT);
    case 'SEGMENT_LIMIT':
      return new HttpException({ code: error.code, message: 'Se alcanzó el máximo de segmentos.' }, HttpStatus.CONFLICT);
    case 'QUOTA_UNAVAILABLE':
      return new HttpException({ code: 'RATE_LIMITER_UNAVAILABLE', message: 'No se puede completar la consulta ahora. Reintentá más tarde.' }, HttpStatus.SERVICE_UNAVAILABLE);
    case 'QUOTA_EXCEEDED':
      return new HttpException({ code: 'TOO_MANY_REQUESTS', message: 'Se alcanzó el límite de consultas. Probá de nuevo más tarde.', retryAfterSeconds: error.retryAfterSeconds }, HttpStatus.TOO_MANY_REQUESTS);
  }
}
