import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, NotFoundException } from '@nestjs/common';
import { ConsentDomainError } from './consent.util';
import { ContactDomainError } from '../contacts/contacts.util';

/**
 * M3-S4 — Maps the internal consent/contact domain errors to HTTP. Bodies carry a code and a fixed message only: never ids,
 * values or the state of other contacts (anti-enumeration; each caller only ever acts on its own contact).
 */
export function consentErrorToHttp(error: unknown): unknown {
  if (error instanceof ConsentDomainError) {
    const body = { code: error.code, message: 'No se pudo completar la operación de consentimiento.' };
    switch (error.code) {
      case 'INVALID_INPUT':
        return new BadRequestException({ ...body, message: 'Datos inválidos.' });
      case 'ACTOR_NOT_ALLOWED':
      case 'ACTOR_TENANT_MISMATCH':
      case 'SUBJECT_PROOF_REQUIRED':
        return new ForbiddenException({ code: 'FORBIDDEN', message: 'No tenés permiso para esta operación.' });
      case 'TEXT_VERSION_NOT_FOUND':
        return new NotFoundException(body);
      case 'CHANNEL_UNAVAILABLE':
        return new BadRequestException({ ...body, message: 'Este canal todavía no está disponible.' });
      case 'CONCURRENCY_EXHAUSTED':
        return new HttpException(body, HttpStatus.SERVICE_UNAVAILABLE);
      default:
        return new ConflictException(body);
    }
  }
  if (error instanceof ContactDomainError) {
    return new ConflictException({ code: error.code, message: 'No se pudo completar la operación.' });
  }
  return error;
}
