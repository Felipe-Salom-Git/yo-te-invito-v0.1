import { Injectable } from '@nestjs/common';
import {
  IMPORT_DEFAULT_MAX_BYTES,
  IMPORT_DEFAULT_MAX_ROWS,
  IMPORT_DEFAULT_PER_HOUR_USER,
  IMPORT_DEFAULT_TENANT_ROWS_PER_DAY,
  IMPORT_HARD_MAX_BYTES,
  IMPORT_HARD_MAX_ROWS,
} from '@yo-te-invito/shared';

export interface ImportLimits {
  maxBytes: number;
  maxRows: number;
  perHourPerUser: number;
  tenantRowsPerDay: number;
}

function readInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  // A value outside the allowed range is ignored (the safe default applies), never clamped silently to something unexpected.
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

/**
 * Import limits (D-MKT-57). Pure so it can be tested. ONLY the technical operator can change them (environment); MARKETING cannot.
 * Values outside the hard ceilings are ignored. Límites configurables solo por el operador.
 */
export function readImportLimits(env: NodeJS.ProcessEnv): ImportLimits {
  return {
    maxBytes: readInt(env.CONTACT_IMPORT_MAX_BYTES, IMPORT_DEFAULT_MAX_BYTES, 1024, IMPORT_HARD_MAX_BYTES),
    maxRows: readInt(env.CONTACT_IMPORT_MAX_ROWS, IMPORT_DEFAULT_MAX_ROWS, 1, IMPORT_HARD_MAX_ROWS),
    perHourPerUser: readInt(env.CONTACT_IMPORT_PER_HOUR_USER, IMPORT_DEFAULT_PER_HOUR_USER, 1, 100),
    tenantRowsPerDay: readInt(env.CONTACT_IMPORT_TENANT_ROWS_PER_DAY, IMPORT_DEFAULT_TENANT_ROWS_PER_DAY, 1, 1_000_000),
  };
}

@Injectable()
export class ExternalContactsConfigService {
  limits(): ImportLimits {
    return readImportLimits(process.env);
  }
}
