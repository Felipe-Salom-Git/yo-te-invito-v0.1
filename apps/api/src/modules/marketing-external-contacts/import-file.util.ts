import { inflateRawSync } from 'node:zlib';
import { parse as parseCsv } from 'csv-parse/sync';
import { readSheet } from 'read-excel-file/node';
import type { ContactImportFormat } from '@yo-te-invito/shared';
import { ExternalContactError } from './external-contact-errors';

/**
 * M5.2 (D-MKT-56/57) — Reading of import files. PURE (no database, no network, no disk): the file lives only in memory for the request.
 * Safety rules / Reglas de seguridad:
 *  - the real format is decided by the CONTENT (magic bytes), the extension must agree; `.xls`, `.xlsm`, `.xlsb`, `.ods`, `.zip` are refused;
 *  - XLSX is a ZIP: BEFORE the library sees it, the central directory is inspected (entry count, names, flags, declared sizes) and every
 *    entry is really inflated with a hard output cap, so a header that lies about its size (ZIP bomb) is detected;
 *  - macros (`vbaProject.bin`), external links, embeddings and ActiveX parts are refused; the library only returns VALUES (formulas are
 *    never evaluated, links are never followed);
 *  - rows are capped while parsing; every cell is converted to text and capped.
 */

const ZIP_LOCAL_SIG = 0x04034b50;
const ZIP_CENTRAL_SIG = 0x02014b50;
const ZIP_EOCD_SIG = 0x06054b50;
export const ZIP_MAX_ENTRIES = 200;
export const ZIP_MAX_ENTRY_BYTES = 10 * 1024 * 1024;
export const ZIP_MAX_TOTAL_BYTES = 20 * 1024 * 1024;
export const CELL_MAX_CHARS = 1000;

const BLOCKED_PARTS = [/(^|\/)vbaProject\.bin$/i, /^xl\/externalLinks\//i, /^xl\/embeddings\//i, /^xl\/activeX\//i, /^xl\/macrosheets\//i, /\.exe$/i, /\.dll$/i];
const BLOCKED_EXTENSIONS = ['.xls', '.xlsm', '.xlsb', '.xltm', '.ods', '.zip', '.xlam'];

export interface ParsedImportFile {
  format: ContactImportFormat;
  /** Row 0 is the header. Every cell is a string (possibly empty). */
  rows: string[][];
}

const fail = (code: ConstructorParameters<typeof ExternalContactError>[0]): never => {
  throw new ExternalContactError(code);
};

/** Decides the format from the name AND the content; the two must agree. */
export function detectImportFormat(buffer: Buffer, filename: string): ContactImportFormat {
  const name = (filename ?? '').toLowerCase();
  if (BLOCKED_EXTENSIONS.some((e) => name.endsWith(e))) return fail('FORMAT_NOT_ALLOWED');
  const isZip = buffer.length >= 4 && buffer.readUInt32LE(0) === ZIP_LOCAL_SIG;
  const isOle = buffer.length >= 4 && buffer.readUInt32BE(0) === 0xd0cf11e0;
  if (isOle) return fail('FORMAT_NOT_ALLOWED');
  if (name.endsWith('.xlsx')) return isZip ? 'XLSX' : fail('FORMAT_NOT_ALLOWED');
  if (name.endsWith('.csv')) {
    if (isZip) return fail('FORMAT_NOT_ALLOWED');
    // A text file never contains NUL bytes (binary content disguised as CSV).
    if (buffer.subarray(0, 8192).includes(0)) return fail('FORMAT_NOT_ALLOWED');
    return 'CSV';
  }
  return fail('FORMAT_NOT_ALLOWED');
}

interface ZipEntry {
  name: string;
  flags: number;
  method: number;
  compSize: number;
  uncompSize: number;
  localOffset: number;
}

function readCentralDirectory(buf: Buffer): ZipEntry[] {
  const minEocd = 22;
  const from = Math.max(0, buf.length - (65535 + minEocd));
  let eocd = -1;
  for (let i = buf.length - minEocd; i >= from; i -= 1) {
    if (buf.readUInt32LE(i) === ZIP_EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return fail('FILE_MALFORMED');
  const total = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  // ZIP64 (sizes beyond 4 GB) has no place in a 2 MB import.
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) return fail('FILE_UNSAFE');
  if (total === 0 || total > ZIP_MAX_ENTRIES) return fail('FILE_UNSAFE');
  if (cdOffset + cdSize > buf.length) return fail('FILE_MALFORMED');
  const entries: ZipEntry[] = [];
  let p = cdOffset;
  for (let n = 0; n < total; n += 1) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== ZIP_CENTRAL_SIG) return fail('FILE_MALFORMED');
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    if (p + 46 + nameLen > buf.length) return fail('FILE_MALFORMED');
    entries.push({
      name: buf.toString('utf8', p + 46, p + 46 + nameLen),
      flags: buf.readUInt16LE(p + 8),
      method: buf.readUInt16LE(p + 10),
      compSize: buf.readUInt32LE(p + 20),
      uncompSize: buf.readUInt32LE(p + 24),
      localOffset: buf.readUInt32LE(p + 42),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/**
 * Throws `FILE_UNSAFE` / `FILE_MALFORMED` / `FORMAT_NOT_ALLOWED` unless the ZIP is a plain OOXML workbook of sane size.
 * Really inflates every entry with a cap: the declared sizes are not trusted.
 */
export function assertSafeXlsxZip(buf: Buffer): void {
  const entries = readCentralDirectory(buf);
  const names = new Set(entries.map((e) => e.name));
  if (!names.has('[Content_Types].xml') || !names.has('xl/workbook.xml')) return fail('FORMAT_NOT_ALLOWED');
  let total = 0;
  for (const e of entries) {
    if (e.name.includes('..') || e.name.startsWith('/') || e.name.includes('\\')) return fail('FILE_UNSAFE');
    if (BLOCKED_PARTS.some((re) => re.test(e.name))) return fail('FILE_UNSAFE');
    if ((e.flags & 0x1) !== 0) return fail('FILE_UNSAFE'); // encrypted
    if (e.method !== 0 && e.method !== 8) return fail('FILE_UNSAFE');
    if (e.uncompSize > ZIP_MAX_ENTRY_BYTES) return fail('FILE_UNSAFE');
    if (e.name.endsWith('/')) continue; // directory entry
    if (e.localOffset + 30 > buf.length || buf.readUInt32LE(e.localOffset) !== ZIP_LOCAL_SIG) return fail('FILE_MALFORMED');
    const dataStart = e.localOffset + 30 + buf.readUInt16LE(e.localOffset + 26) + buf.readUInt16LE(e.localOffset + 28);
    if (dataStart + e.compSize > buf.length) return fail('FILE_MALFORMED');
    const slice = buf.subarray(dataStart, dataStart + e.compSize);
    let actual: number;
    if (e.method === 0) {
      actual = slice.length;
    } else {
      try {
        // `maxOutputLength` makes Node abort the inflation instead of allocating more: a lying header cannot exhaust memory.
        actual = inflateRawSync(slice, { maxOutputLength: Math.min(ZIP_MAX_ENTRY_BYTES, e.uncompSize + 1) }).length;
      } catch {
        return fail('FILE_UNSAFE');
      }
    }
    if (actual !== e.uncompSize) return fail('FILE_UNSAFE');
    total += actual;
    if (total > ZIP_MAX_TOTAL_BYTES) return fail('FILE_UNSAFE');
  }
}

function decodeCsv(buffer: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    // Spreadsheet programs often save CSV in the Windows code page.
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

function detectDelimiter(text: string): string {
  const firstLine = text.replace(/^\uFEFF/, '').split(/\r?\n/, 1)[0] ?? '';
  const candidates = [',', ';', '\t'];
  const scored = candidates.map((d) => [d, firstLine.split(d).length - 1] as const);
  scored.sort((a, b) => b[1] - a[1]);
  return scored[0][1] > 0 ? scored[0][0] : ',';
}

const cellText = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString().slice(0, 10);
  if (typeof value === 'string') return value.slice(0, CELL_MAX_CHARS);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
};

function dropTrailingEmptyRows(rows: string[][]): string[][] {
  let end = rows.length;
  while (end > 0 && rows[end - 1].every((c) => c.trim() === '')) end -= 1;
  return rows.slice(0, end);
}

/**
 * Parses CSV or XLSX from memory. `maxRows` counts DATA rows (the header is extra). Throws `ExternalContactError`, never a raw error:
 * a malformed file must not leak parser internals.
 */
export async function parseImportFile(buffer: Buffer, filename: string, limits: { maxBytes: number; maxRows: number }): Promise<ParsedImportFile> {
  if (!buffer || buffer.length === 0) return fail('FILE_EMPTY');
  if (buffer.length > limits.maxBytes) return fail('FILE_TOO_LARGE');
  const format = detectImportFormat(buffer, filename);
  let rows: string[][];
  if (format === 'CSV') {
    const text = decodeCsv(buffer);
    try {
      const records = parseCsv(text, {
        delimiter: detectDelimiter(text),
        bom: true,
        relax_column_count: true,
        skip_empty_lines: true,
        max_record_size: 20_000,
        // One more than allowed is enough to know the limit was crossed, without reading the whole file.
        to: limits.maxRows + 2,
      }) as unknown[][];
      rows = records.map((r) => r.map((c) => cellText(c)));
    } catch {
      return fail('FILE_MALFORMED');
    }
  } else {
    assertSafeXlsxZip(buffer);
    try {
      const sheet = (await readSheet(buffer)) as unknown[][];
      rows = sheet.map((r) => r.map((c) => cellText(c)));
    } catch {
      return fail('FILE_MALFORMED');
    }
  }
  rows = dropTrailingEmptyRows(rows);
  if (rows.length === 0) return fail('FILE_EMPTY');
  if (rows.length - 1 > limits.maxRows) return fail('ROW_LIMIT_EXCEEDED');
  return { format, rows };
}
