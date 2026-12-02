import { createHash } from 'node:crypto';
import {
  CONTACT_CITY_MAX,
  CONTACT_FULL_NAME_MAX,
  IMPORT_FORMAT_VERSION,
  IMPORT_HEADER_ALIASES,
  IMPORT_MAX_ISSUES,
  normalizeEmail,
  type ColumnMapping,
  type ImportField,
  type ImportIssue,
  type ImportIssueCode,
  type ImportProvenance,
} from '@yo-te-invito/shared';
import { normalizePhone } from '@yo-te-invito/shared/phone';

/**
 * M5.2 (D-MKT-57) — Pure evaluation of import rows (no database): column suggestion, per-row validation, duplicates inside the file and
 * the idempotency key. NEVER keeps nor returns cell values in issues: only the row number, the field and a code.
 * Evaluación pura de filas; los informes llevan códigos y números de fila, nunca valores personales.
 */

const normalizeHeader = (h: string) => h.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();

/** A header is shown only if it looks like a column label; anything else (an email, a long text) becomes `Columna N`. */
export function sanitizeHeaders(raw: string[]): string[] {
  return raw.map((h, i) => {
    const v = (h ?? '').trim();
    return v.length > 0 && v.length <= 60 && /^[\p{L}\p{N} _.\-/()]+$/u.test(v) ? v : `Columna ${i + 1}`;
  });
}

/** Suggests (never imposes) a mapping from the header names; the person confirms it. */
export function suggestMapping(rawHeaders: string[]): Partial<ColumnMapping> {
  const out: Partial<Record<ImportField, number>> = {};
  const used = new Set<number>();
  const fields = Object.keys(IMPORT_HEADER_ALIASES) as ImportField[];
  const normalized = rawHeaders.map((h) => normalizeHeader(h ?? ''));
  for (const field of fields) {
    const aliases = IMPORT_HEADER_ALIASES[field].map(normalizeHeader);
    const idx = normalized.findIndex((h, i) => !used.has(i) && aliases.includes(h));
    if (idx >= 0) {
      out[field] = idx;
      used.add(idx);
    }
  }
  if (out.fullName !== undefined && (out.firstName !== undefined || out.lastName !== undefined)) delete out.fullName;
  return out;
}

/** Cells that a spreadsheet program could run as a formula. Phones may start with `+`. */
export function isFormulaLike(value: string, field: ImportField): boolean {
  const v = value.trimStart();
  if (v === '') return false;
  if (/^[=@]/.test(v)) return true;
  if (field === 'phone') return /^-/.test(v) && !/^-\d/.test(v);
  return /^[+-]/.test(v);
}

export interface EvaluatedRow {
  /** 1-based row number in the file (the header is row 1). */
  row: number;
  status: 'OK' | 'INVALID' | 'DUPLICATE';
  issues: ImportIssue[];
  /** Present only for OK rows. */
  person: { email: string; fullName: string | null; phone: string | null; city: string | null } | null;
}

const clean = (v: string) => v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Evaluates the data rows (header excluded). Empty rows are skipped and do not count. An invalid value REJECTS the row (it is never
 * silently dropped); the second occurrence of an email inside the file is a duplicate.
 */
export function evaluateRows(dataRows: string[][], mapping: ColumnMapping, phoneCountry: string): EvaluatedRow[] {
  const seen = new Set<string>();
  const out: EvaluatedRow[] = [];
  dataRows.forEach((cells, index) => {
    if (cells.every((c) => c.trim() === '')) return;
    const row = index + 2;
    const cell = (field: ImportField): string => {
      const col = mapping[field];
      return col === undefined ? '' : clean(cells[col] ?? '');
    };
    const issues: ImportIssue[] = [];
    const add = (field: ImportField | null, code: ImportIssueCode) => issues.push({ row, field, code });

    for (const field of ['email', 'firstName', 'lastName', 'fullName', 'phone', 'city'] as const) {
      if (isFormulaLike(cell(field), field)) add(field, 'FORMULA_LIKE');
    }
    const rawEmail = cell('email');
    let email: string | null = null;
    if (rawEmail === '') add('email', 'EMAIL_REQUIRED');
    else {
      email = normalizeEmail(rawEmail);
      if (!email) add('email', 'EMAIL_INVALID');
    }
    const fullName = mapping.fullName !== undefined ? cell('fullName') : clean(`${cell('firstName')} ${cell('lastName')}`);
    if (fullName.length > CONTACT_FULL_NAME_MAX) add('fullName', 'NAME_TOO_LONG');
    const city = cell('city');
    if (city.length > CONTACT_CITY_MAX) add('city', 'CITY_TOO_LONG');
    let phone: string | null = null;
    if (cell('phone') !== '') {
      const p = normalizePhone(cell('phone'), phoneCountry);
      if (p.ok) phone = p.e164;
      else add('phone', 'PHONE_INVALID');
    }
    if (issues.length > 0) {
      out.push({ row, status: 'INVALID', issues, person: null });
      return;
    }
    if (seen.has(email as string)) {
      out.push({ row, status: 'DUPLICATE', issues: [{ row, field: 'email', code: 'DUPLICATE_IN_FILE' }], person: null });
      return;
    }
    seen.add(email as string);
    out.push({ row, status: 'OK', issues: [], person: { email: email as string, fullName: fullName || null, phone, city: city || null } });
  });
  return out;
}

/** Keeps the first `IMPORT_MAX_ISSUES` issues; says if some were left out. */
export function capIssues(issues: ImportIssue[]): { issues: ImportIssue[]; truncated: boolean } {
  return { issues: issues.slice(0, IMPORT_MAX_ISSUES), truncated: issues.length > IMPORT_MAX_ISSUES };
}

/**
 * Idempotency key of a confirmed import: ties tenant + actor + file + mapping + provenance + evidence + options + format version.
 * The file hash alone is NEVER the key (D-MKT-57): the same file with another mapping or source is another import.
 */
export function computeConfirmKey(parts: { tenantId: string; actorUserId: string; fileSha256: string; mapping: ColumnMapping; provenance: ImportProvenance; phoneCountry: string }): string {
  const mapping = Object.fromEntries(Object.entries(parts.mapping).sort(([a], [b]) => (a < b ? -1 : 1)));
  const prov = Object.fromEntries(Object.entries(parts.provenance).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));
  return createHash('sha256')
    .update(JSON.stringify(['import', IMPORT_FORMAT_VERSION, parts.tenantId, parts.actorUserId, parts.fileSha256, mapping, prov, parts.phoneCountry]))
    .digest('hex');
}

export const sha256Hex = (buffer: Buffer): string => createHash('sha256').update(buffer).digest('hex');
