import { ConflictException, ForbiddenException, HttpException, HttpStatus, NotFoundException, UnprocessableEntityException } from '@nestjs/common';

export type CampaignErrorCode =
  | 'NOT_FOUND'
  | 'FORBIDDEN_ROLE'
  | 'FORBIDDEN_OWNER'
  | 'INVALID_STATE'
  | 'INVALID_CONTENT'
  | 'INVALID_LINK'
  | 'INVALID_IMAGE'
  | 'PUBLICATION_UNAVAILABLE'
  | 'SENDER_NOT_ALLOWED'
  | 'SENDER_REQUIRED'
  | 'SENDER_NOT_FOUND'
  | 'SENDER_EXISTS'
  | 'TEMPLATE_NOT_FOUND'
  | 'TEMPLATE_NAME_TAKEN'
  | 'SEGMENT_NOT_FOUND'
  | 'AUDIENCE_REQUIRED'
  | 'AUDIENCE_INCOMPLETE'
  | 'AUDIENCE_EMPTY'
  | 'AUDIENCE_TOO_LARGE'
  | 'SCHEDULE_INVALID'
  | 'STALE_CONFIRMATION'
  | 'SENDING_BLOCKED'
  | 'LIMIT_REACHED'
  | 'RESEND_NOT_ALLOWED'
  | 'RESEND_LIMIT';

/** Domain error of the campaigns module. Mapped to HTTP with fixed messages (never ids, values or other tenants' state). */
export class CampaignError extends Error {
  constructor(
    readonly code: CampaignErrorCode,
    readonly detail?: Record<string, unknown>,
  ) {
    super(code);
    this.name = 'CampaignError';
  }
}

const MESSAGES: Record<CampaignErrorCode, string> = {
  NOT_FOUND: 'No encontrado.',
  FORBIDDEN_ROLE: 'Esta operación es exclusiva de las cuentas de Marketing.',
  FORBIDDEN_OWNER: 'Solo quien creó la campaña puede modificarla.',
  INVALID_STATE: 'La campaña no está en un estado que permita esta operación.',
  INVALID_CONTENT: 'El contenido no es válido o está incompleto.',
  INVALID_LINK: 'Un enlace no usa un dominio autorizado.',
  INVALID_IMAGE: 'Una imagen no usa un origen autorizado.',
  PUBLICATION_UNAVAILABLE: 'Una publicación ya no está disponible. Revisá la campaña.',
  SENDER_NOT_ALLOWED: 'La dirección no está autorizada por la configuración del servidor.',
  SENDER_REQUIRED: 'Elegí un remitente autorizado.',
  SENDER_NOT_FOUND: 'El remitente no existe o no está activo.',
  SENDER_EXISTS: 'Ya existe un remitente con esa dirección.',
  TEMPLATE_NOT_FOUND: 'La plantilla no existe.',
  TEMPLATE_NAME_TAKEN: 'Ya existe una plantilla activa con ese nombre.',
  SEGMENT_NOT_FOUND: 'El segmento no existe.',
  AUDIENCE_REQUIRED: 'Elegí un segmento o filtros para la audiencia.',
  AUDIENCE_INCOMPLETE: 'No se pudo calcular la audiencia completa. Acotá los filtros.',
  AUDIENCE_EMPTY: 'La audiencia no tiene destinatarios elegibles.',
  AUDIENCE_TOO_LARGE: 'La audiencia supera el máximo de destinatarios por campaña.',
  SCHEDULE_INVALID: 'La fecha de envío no es válida.',
  STALE_CONFIRMATION: 'La campaña cambió desde que viste el resumen. Revisalo de nuevo.',
  SENDING_BLOCKED: 'El envío no está habilitado en este entorno.',
  LIMIT_REACHED: 'Se alcanzó el máximo permitido.',
  RESEND_NOT_ALLOWED: 'Esos destinatarios no se pueden reenviar.',
  RESEND_LIMIT: 'Se alcanzó el límite de reenvíos.',
};

export function campaignErrorToHttp(error: unknown): unknown {
  if (!(error instanceof CampaignError)) return error;
  const body = { code: error.code, message: MESSAGES[error.code], ...(error.detail ? { details: error.detail } : {}) };
  switch (error.code) {
    case 'NOT_FOUND':
    case 'SENDER_NOT_FOUND':
    case 'TEMPLATE_NOT_FOUND':
    case 'SEGMENT_NOT_FOUND':
      // Same answer for «does not exist» and «belongs to another tenant» (anti-enumeration).
      return new NotFoundException(body);
    case 'FORBIDDEN_ROLE':
    case 'FORBIDDEN_OWNER':
      return new ForbiddenException(body);
    case 'INVALID_STATE':
    case 'SENDER_EXISTS':
    case 'TEMPLATE_NAME_TAKEN':
    case 'STALE_CONFIRMATION':
    case 'LIMIT_REACHED':
    case 'RESEND_NOT_ALLOWED':
    case 'RESEND_LIMIT':
      return new ConflictException(body);
    case 'SENDING_BLOCKED':
      return new HttpException(body, HttpStatus.SERVICE_UNAVAILABLE);
    default:
      return new UnprocessableEntityException(body);
  }
}
