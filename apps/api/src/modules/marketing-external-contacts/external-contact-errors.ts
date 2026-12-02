import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { ExternalContactErrorCode } from '@yo-te-invito/shared';

/** Domain error of external contacts and imports. The message is fixed per code: never values, ids of other tenants or file content. */
export class ExternalContactError extends Error {
  constructor(
    readonly code: ExternalContactErrorCode,
    readonly detail?: Record<string, unknown>,
  ) {
    super(code);
    this.name = 'ExternalContactError';
  }
}

const MESSAGES: Record<ExternalContactErrorCode, string> = {
  FORMAT_NOT_ALLOWED: 'Formato no permitido. Usá un archivo .csv o .xlsx sin macros.',
  FILE_REQUIRED: 'Adjuntá un archivo.',
  FILE_TOO_LARGE: 'El archivo supera el tamaño máximo permitido.',
  FILE_EMPTY: 'El archivo está vacío.',
  FILE_MALFORMED: 'No se pudo leer el archivo. Revisá que no esté dañado.',
  FILE_UNSAFE: 'El archivo no cumple las condiciones de seguridad y no se procesó.',
  ROW_LIMIT_EXCEEDED: 'El archivo supera la cantidad máxima de filas permitida.',
  NO_ROWS: 'El archivo no tiene filas de datos.',
  MAPPING_INVALID: 'La asignación de columnas no es válida.',
  OPTIONS_INVALID: 'Las opciones de importación no son válidas.',
  EVIDENCE_REQUIRED: 'Declarar una solicitud previa requiere una referencia de evidencia.',
  IMPORT_NOT_FOUND: 'No encontrado.',
  IMPORT_IN_PROGRESS: 'Hay una importación en curso. Esperá a que termine.',
  IMPORT_NOT_REVIEWABLE: 'Esta importación no admite revisión de evidencia.',
  IMPORT_ALREADY_REVIEWED: 'La evidencia de esta importación ya fue revisada.',
  FORBIDDEN_ROLE: 'Tu rol no puede realizar esta operación.',
  CONTACT_NOT_FOUND: 'No encontrado.',
  CONTACT_NOT_EDITABLE: 'Ese contacto o dato ya no se puede corregir: fue confirmado por su titular o pertenece a una cuenta.',
  IDENTITY_NOT_EDITABLE: 'Esa identidad no se puede cambiar: está verificada o tiene historial de consentimiento.',
  IDENTITY_IN_USE: 'Ese dato ya pertenece a otro contacto. No se fusionan contactos.',
  IDENTITY_PREVIOUSLY_USED: 'Ese dato ya fue usado antes por este contacto.',
  NOTHING_TO_UPDATE: 'No hay cambios para guardar.',
  LIMIT_REACHED: 'Se alcanzó el máximo permitido.',
  LIMITER_UNAVAILABLE: 'No se puede completar la operación ahora. Reintentá más tarde.',
  INVALID_INPUT: 'Los datos no son válidos.',
};

export function externalContactErrorToHttp(error: unknown): unknown {
  if (!(error instanceof ExternalContactError)) return error;
  const body = { code: error.code, message: MESSAGES[error.code], ...(error.detail ? { details: error.detail } : {}) };
  switch (error.code) {
    case 'IMPORT_NOT_FOUND':
    case 'CONTACT_NOT_FOUND':
      return new NotFoundException(body);
    case 'FORBIDDEN_ROLE':
      return new ForbiddenException(body);
    case 'FILE_TOO_LARGE':
      return new HttpException(body, HttpStatus.PAYLOAD_TOO_LARGE);
    case 'LIMIT_REACHED':
      return new HttpException(body, HttpStatus.TOO_MANY_REQUESTS);
    case 'LIMITER_UNAVAILABLE':
      return new HttpException(body, HttpStatus.SERVICE_UNAVAILABLE);
    case 'IMPORT_IN_PROGRESS':
    case 'IMPORT_NOT_REVIEWABLE':
    case 'IMPORT_ALREADY_REVIEWED':
    case 'CONTACT_NOT_EDITABLE':
    case 'IDENTITY_NOT_EDITABLE':
    case 'IDENTITY_IN_USE':
    case 'IDENTITY_PREVIOUSLY_USED':
      return new ConflictException(body);
    default:
      return new UnprocessableEntityException(body);
  }
}
