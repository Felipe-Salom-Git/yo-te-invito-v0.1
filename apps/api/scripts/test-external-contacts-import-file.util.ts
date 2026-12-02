/**
 * M5.2-S2 — Pure tests: import contracts, limits, file reader (CSV / XLSX, hostile ZIPs) and row evaluation. No database, no network, no disk.
 * Run: pnpm --filter api run test:external-contacts-import-file
 */
import {
  columnMappingSchema,
  contactCorrectionBodySchema,
  identityChangeBodySchema,
  importConfirmOptionsSchema,
  importProvenanceSchema,
  importReviewBodySchema,
  manualContactBodySchema,
  importListQuerySchema,
} from '@yo-te-invito/shared';
import { ExternalContactError } from '../src/modules/marketing-external-contacts/external-contact-errors';
import { readImportLimits } from '../src/modules/marketing-external-contacts/external-contacts.config';
import { parseImportFile, ZIP_MAX_ENTRIES } from '../src/modules/marketing-external-contacts/import-file.util';
import { computeConfirmKey, evaluateRows, isFormulaLike, sanitizeHeaders, suggestMapping } from '../src/modules/marketing-external-contacts/import-rows.util';
import { buildXlsx, buildZip } from './zip-fixture.util';

function assert(cond: boolean, msg: string) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exit(1);
  }
  console.log('OK:', msg);
}
async function code(fn: () => Promise<unknown> | unknown): Promise<string> {
  try {
    await fn();
    return 'NO_ERROR';
  } catch (e) {
    return e instanceof ExternalContactError ? e.code : `OTHER:${(e as Error).message}`;
  }
}
const LIM = { maxBytes: 2 * 1024 * 1024, maxRows: 5 };
const csv = (s: string, name = 'c.csv') => parseImportFile(Buffer.from(s, 'utf8'), name, LIM);
const KEY = 'abcdefghijklmnop1234';

async function main() {
  // ============================================================ A. contracts (strict bodies)
  {
    const ok = manualContactBodySchema.safeParse({ submissionKey: KEY, email: 'a@b.com', declaredSource: 'IN_PERSON' });
    assert(ok.success, 'a minimal manual body is valid');
    for (const extra of ['tenantId', 'role', 'status', 'captureBasis', 'consent', 'actorUserId', 'birthDate']) {
      assert(!manualContactBodySchema.safeParse({ submissionKey: KEY, email: 'a@b.com', declaredSource: 'IN_PERSON', [extra]: 'x' }).success, `manual body rejects «${extra}» (decided by the server / never collected)`);
    }
    assert(!manualContactBodySchema.safeParse({ submissionKey: KEY, email: 'a@b.com', declaredSource: 'PUBLIC_SIGNUP' }).success, 'an employee cannot declare the PUBLIC_SIGNUP source');
    assert(!manualContactBodySchema.safeParse({ submissionKey: 'short', email: 'a@b.com', declaredSource: 'OTHER' }).success, 'the submission key has a minimum entropy shape');
    assert(!importProvenanceSchema.safeParse({ declaredSource: 'WEB_FORM', captureBasis: 'SUBJECT_REQUEST' }).success, 'an import can never claim «the holder asked» (SUBJECT_REQUEST)');
    assert(!importProvenanceSchema.safeParse({ declaredSource: 'WEB_FORM', captureBasis: 'PRIOR_REQUEST_EVIDENCED' }).success, 'a prior-request claim needs structured evidence');
    assert(!importProvenanceSchema.safeParse({ declaredSource: 'WEB_FORM', captureBasis: 'NO_COMMUNICATION_BASIS', evidenceKind: 'WRITTEN_REQUEST_RECORD', evidenceRef: 'x', evidenceDate: '2026-01-01' }).success, 'evidence is not accepted without a prior-request claim');
    assert(importProvenanceSchema.safeParse({ declaredSource: 'WEB_FORM', captureBasis: 'PRIOR_REQUEST_EVIDENCED', evidenceKind: 'SIGNUP_FORM_RECORD', evidenceRef: 'form-2026-03', evidenceDate: '2026-03-01' }).success, 'a structured evidence reference is accepted');
    assert(!importProvenanceSchema.safeParse({ declaredSource: 'WEB_FORM', captureBasis: 'PRIOR_REQUEST_EVIDENCED', evidenceKind: 'SIGNUP_FORM_RECORD', evidenceRef: 'ana@example.com solicitó', evidenceDate: '2026-03-01' }).success, 'the evidence reference is a code: no free text or addresses');
    assert(!columnMappingSchema.safeParse({ email: 0, phone: 0 }).success, 'a column cannot feed two fields');
    assert(!columnMappingSchema.safeParse({ email: 0, fullName: 1, firstName: 2 }).success, 'full name and first/last name are exclusive');
    assert(!columnMappingSchema.safeParse({ phone: 1 }).success, 'the email column is mandatory');
    assert(!importConfirmOptionsSchema.safeParse({ mapping: { email: 0 } }).success, 'confirming needs the provenance');
    assert(!contactCorrectionBodySchema.safeParse({ submissionKey: KEY }).success, 'a correction needs something to correct');
    assert(!contactCorrectionBodySchema.safeParse({ submissionKey: KEY, email: 'x@y.com' }).success, 'an email is not corrected by editing: only through the identity change');
    assert(!contactCorrectionBodySchema.safeParse({ submissionKey: KEY, birthDate: '2000-01-01' }).success, 'the birth date is not editable by Marketing');
    assert(!identityChangeBodySchema.safeParse({ submissionKey: KEY, identityId: 'i1', newValue: 'a@b.com', consent: true }).success, 'the identity change carries no consent');
    assert(importReviewBodySchema.safeParse({ decision: 'APPROVED' }).success && !importReviewBodySchema.safeParse({ decision: 'APPROVED', reasonCode: 'X' }).success, 'the reason only applies to a rejection');
    assert(importListQuerySchema.parse({}).limit === 20 && !importListQuerySchema.safeParse({ tenantId: 't2' }).success, 'the list query is strict (no tenant from the client)');
  }

  // ============================================================ B. limits (operator only)
  {
    const d = readImportLimits({});
    assert(d.maxBytes === 2 * 1024 * 1024 && d.maxRows === 2000 && d.perHourPerUser === 5 && d.tenantRowsPerDay === 10_000, 'defaults: 2 MB, 2.000 rows, 5 per hour, tenant ceiling');
    const o = readImportLimits({ CONTACT_IMPORT_MAX_ROWS: '500', CONTACT_IMPORT_PER_HOUR_USER: '3' } as never);
    assert(o.maxRows === 500 && o.perHourPerUser === 3, 'the operator can lower the limits');
    const bad = readImportLimits({ CONTACT_IMPORT_MAX_ROWS: '999999', CONTACT_IMPORT_MAX_BYTES: '999999999', CONTACT_IMPORT_PER_HOUR_USER: 'abc' } as never);
    assert(bad.maxRows === 2000 && bad.maxBytes === 2 * 1024 * 1024 && bad.perHourPerUser === 5, 'values above the hard ceilings or malformed are ignored (safe default)');
  }

  // ============================================================ C. CSV
  {
    const a = await csv('email,nombre\r\nana@x.com,Ana\r\nbob@x.com,Bob\r\n');
    assert(a.format === 'CSV' && a.rows.length === 3 && a.rows[1][0] === 'ana@x.com', 'a comma CSV is read');
    const b = await csv('email;nombre\nana@x.com;Ana\n');
    assert(b.rows[1][1] === 'Ana', 'a semicolon CSV (Excel in Spanish) is read');
    const t = await csv('email\tnombre\nana@x.com\tAna\n');
    assert(t.rows[1][1] === 'Ana', 'a tab-separated file is read');
    const bom = await csv('﻿email,nombre\nana@x.com,Ana\n');
    assert(bom.rows[0][0] === 'email', 'the UTF-8 BOM is removed');
    const q = await csv('email,nombre\nana@x.com,"Pérez, Ana"\n');
    assert(q.rows[1][1] === 'Pérez, Ana', 'quoted fields are read');
    const latin = await parseImportFile(Buffer.from([0x65, 0x6d, 0x61, 0x69, 0x6c, 0x2c, 0x6e, 0x0a, 0x61, 0x40, 0x62, 0x2e, 0x63, 0x2c, 0x4a, 0x6f, 0x73, 0xe9, 0x0a]), 'l.csv', LIM);
    assert(latin.rows[1][1] === 'José', 'a Windows-1252 CSV is decoded');
    assert((await code(() => csv(''))) === 'FILE_EMPTY', 'an empty file is rejected');
    assert((await code(() => csv('\n\n,,\n'))) === 'FILE_EMPTY', 'a file of empty rows is empty');
    assert((await code(() => csv('email\n' + 'a@b.com\n'.repeat(6)))) === 'ROW_LIMIT_EXCEEDED', 'more rows than the limit are rejected');
    assert((await csv('email\n' + 'a@b.com\n'.repeat(5))).rows.length === 6, 'exactly the limit is accepted');
    assert((await code(() => csv('email,nombre\n"sin cerrar,Ana\n'))) === 'FILE_MALFORMED', 'an unterminated quote is a malformed file (no parser internals leak)');
    assert((await code(() => parseImportFile(Buffer.alloc(100, 1), 'c.csv', { maxBytes: 50, maxRows: 5 }))) === 'FILE_TOO_LARGE', 'a file over the byte limit is rejected');
    assert((await code(() => parseImportFile(Buffer.from([0x65, 0, 0x6d, 0]), 'x.csv', LIM))) === 'FORMAT_NOT_ALLOWED', 'binary content disguised as CSV is rejected');
    for (const name of ['x.xls', 'x.xlsm', 'x.xlsb', 'x.ods', 'x.zip', 'x.txt', 'x', 'x.csv.exe']) {
      assert((await code(() => parseImportFile(Buffer.from('a,b\n1,2\n'), name, LIM))) === 'FORMAT_NOT_ALLOWED', `the extension of «${name}» is not allowed`);
    }
    assert((await code(() => parseImportFile(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3, 4]), 'old.xlsx', LIM))) === 'FORMAT_NOT_ALLOWED', 'a legacy OLE (.xls) disguised as .xlsx is rejected');
    assert((await code(() => parseImportFile(buildXlsx([['email']]), 'x.csv', LIM))) === 'FORMAT_NOT_ALLOWED', 'a ZIP named .csv is rejected (the content decides)');
    assert((await code(() => parseImportFile(Buffer.from('plain text'), 'x.xlsx', LIM))) === 'FORMAT_NOT_ALLOWED', 'plain text named .xlsx is rejected');
  }

  // ============================================================ D. XLSX and hostile ZIPs
  {
    const ok = await parseImportFile(buildXlsx([['email', 'nombre', 'telefono'], ['ana@x.com', 'Ana', 5491155550000], ['bob@x.com', 'Bob', '']]), 'c.xlsx', LIM);
    assert(ok.format === 'XLSX' && ok.rows.length === 3 && ok.rows[1][0] === 'ana@x.com' && ok.rows[1][1] === 'Ana', 'a valid XLSX is read from memory');
    assert(ok.rows[1][2] === '5491155550000', 'numbers become text');
    const f = await parseImportFile(buildXlsx([['email', 'nombre'], ['ana@x.com', { formula: 'HYPERLINK("http://evil.test","x")', cached: 'ok' }]]), 'f.xlsx', LIM);
    assert(f.rows[1][1] === 'ok', 'a formula cell yields only its cached VALUE (the formula is never evaluated nor returned)');
    const big = (n: number) => Buffer.alloc(n, 0x61);
    assert((await code(() => parseImportFile(buildXlsx([['email']], [{ name: 'xl/vbaProject.bin', data: Buffer.from('macro') }]), 'm.xlsx', LIM))) === 'FILE_UNSAFE', 'a workbook with macros is rejected');
    assert((await code(() => parseImportFile(buildXlsx([['email']], [{ name: 'xl/externalLinks/externalLink1.xml', data: Buffer.from('<x/>') }]), 'l.xlsx', LIM))) === 'FILE_UNSAFE', 'a workbook with external links is rejected (nothing is followed)');
    assert((await code(() => parseImportFile(buildXlsx([['email']], [{ name: 'xl/embeddings/o.bin', data: Buffer.from('x') }]), 'e.xlsx', LIM))) === 'FILE_UNSAFE', 'embedded objects are rejected');
    assert((await code(() => parseImportFile(buildXlsx([['email']], [{ name: '../evil.txt', data: Buffer.from('x') }]), 'p.xlsx', LIM))) === 'FILE_UNSAFE', 'path traversal entries are rejected');
    assert((await code(() => parseImportFile(buildXlsx([['email']], [{ name: 'xl/secret.bin', data: Buffer.from('x'), flags: 1 }]), 'enc.xlsx', LIM))) === 'FILE_UNSAFE', 'encrypted entries are rejected');
    // ZIP bomb with a lying header: declares 100 bytes, inflates to 11 MB. The library never sees it.
    const lying = buildXlsx([['email']], [{ name: 'xl/bomb.xml', data: big(11 * 1024 * 1024), declaredUncompressed: 100 }]);
    assert(lying.length < 100_000, 'the bomb is tiny on disk');
    assert((await code(() => parseImportFile(lying, 'b.xlsx', { maxBytes: 2_000_000, maxRows: 5 }))) === 'FILE_UNSAFE', 'a lying size header (ZIP bomb) is detected by really inflating with a cap');
    const honestBig = buildXlsx([['email']], [{ name: 'xl/a.xml', data: big(9 * 1024 * 1024) }, { name: 'xl/b.xml', data: big(9 * 1024 * 1024) }, { name: 'xl/c.xml', data: big(9 * 1024 * 1024) }]);
    assert((await code(() => parseImportFile(honestBig, 'h.xlsx', { maxBytes: 2_000_000, maxRows: 5 }))) === 'FILE_UNSAFE', 'honest but huge total uncompressed size is rejected');
    const oneBig = buildXlsx([['email']], [{ name: 'xl/a.xml', data: big(11 * 1024 * 1024) }]);
    assert((await code(() => parseImportFile(oneBig, 'o.xlsx', { maxBytes: 2_000_000, maxRows: 5 }))) === 'FILE_UNSAFE', 'a single huge entry is rejected');
    const many = buildXlsx([['email']], Array.from({ length: ZIP_MAX_ENTRIES + 1 }, (_, i) => ({ name: `xl/x${i}.xml`, data: Buffer.from('<x/>') })));
    assert((await code(() => parseImportFile(many, 'many.xlsx', { maxBytes: 2_000_000, maxRows: 5 }))) === 'FILE_UNSAFE', 'too many entries are rejected');
    const noBook = buildZip([{ name: '[Content_Types].xml', data: Buffer.from('<x/>') }]);
    assert((await code(() => parseImportFile(noBook, 'n.xlsx', LIM))) === 'FORMAT_NOT_ALLOWED', 'a ZIP that is not a workbook is rejected');
    const truncated = ok.rows.length > 0 ? buildXlsx([['email']]).subarray(0, 60) : Buffer.alloc(0);
    assert(['FILE_MALFORMED', 'FORMAT_NOT_ALLOWED'].includes(await code(() => parseImportFile(truncated, 't.xlsx', LIM))), 'a truncated ZIP is rejected without a raw parser error');
    const rowsXlsx = buildXlsx([['email'], ...Array.from({ length: 6 }, (_, i) => [`a${i}@x.com`])]);
    assert((await code(() => parseImportFile(rowsXlsx, 'r.xlsx', LIM))) === 'ROW_LIMIT_EXCEEDED', 'the row limit also applies to XLSX');
  }

  // ============================================================ E. rows
  {
    assert(JSON.stringify(suggestMapping(['Correo electrónico', 'Nombre', 'Apellido', 'Teléfono', 'Ciudad'])) === JSON.stringify({ email: 0, firstName: 1, lastName: 2, phone: 3, city: 4 }), 'Spanish headers are mapped (as a SUGGESTION)');
    assert(Object.keys(suggestMapping(['x', 'y'])).length === 0, 'unknown headers suggest nothing');
    const h = sanitizeHeaders(['email', 'ana@example.com', 'x'.repeat(80), 'Nombre completo']);
    assert(h[0] === 'email' && h[1] === 'Columna 2' && h[2] === 'Columna 3' && h[3] === 'Nombre completo', 'a header that looks like data is never echoed');
    assert(isFormulaLike('=CMD()', 'city') && isFormulaLike('@SUM(A1)', 'fullName') && isFormulaLike('+1+1', 'city') && isFormulaLike('-2', 'fullName'), 'formula-like cells are detected');
    assert(!isFormulaLike('+5491155550000', 'phone') && !isFormulaLike('Ana', 'fullName') && isFormulaLike('=1', 'phone'), 'a phone may start with +; anything may not start with =');
    const mapping = { email: 0, firstName: 1, lastName: 2, phone: 3, city: 4 };
    const rows = [
      ['ana@x.com', 'Ana', 'Pérez', '11 5555 0000', 'Rosario'],
      ['', '', '', '', ''],
      ['bad', 'Bob', '', '', ''],
      ['ANA@X.COM', 'Otra', '', '', ''],
      ['carl@x.com', '=HYPERLINK("x")', '', '', ''],
      ['dan@x.com', 'Dan', '', '12', ''],
      ['', 'Sin mail', '', '', ''],
      ['eva@x.com', 'E'.repeat(201), '', '', ''],
    ];
    const ev = evaluateRows(rows, mapping, 'AR');
    assert(ev.length === 7, 'empty rows are skipped and not counted');
    assert(ev[0].status === 'OK' && ev[0].row === 2 && ev[0].person?.phone === '+541155550000' && ev[0].person?.fullName === 'Ana Pérez', 'a valid row is normalized (phone to E.164, name joined)');
    assert(ev[1].status === 'INVALID' && ev[1].row === 4 && ev[1].issues[0].code === 'EMAIL_INVALID', 'an invalid email rejects the row (never silently dropped); numbering is the file row');
    assert(ev[2].status === 'DUPLICATE' && ev[2].issues[0].code === 'DUPLICATE_IN_FILE', 'the second occurrence of an email (case-insensitive) is a duplicate');
    assert(ev[3].status === 'INVALID' && ev[3].issues.some((i) => i.code === 'FORMULA_LIKE'), 'a formula-like cell rejects the row');
    assert(ev[4].status === 'INVALID' && ev[4].issues.some((i) => i.code === 'PHONE_INVALID'), 'an invalid phone rejects the row');
    assert(ev[5].status === 'INVALID' && ev[5].issues[0].code === 'EMAIL_REQUIRED', 'a row without email is invalid (email identifies and deduplicates)');
    assert(ev[6].status === 'INVALID' && ev[6].issues.some((i) => i.code === 'NAME_TOO_LONG'), 'a name over the limit is rejected');
    const dump = JSON.stringify(ev.flatMap((r) => r.issues));
    assert(!/ana@|bob|carl|dan|Pérez|HYPERLINK|Rosario/i.test(dump), 'issues carry row, field and code only: never values');
    const base = { tenantId: 't1', actorUserId: 'u1', fileSha256: 'a'.repeat(64), mapping: { email: 0 }, provenance: { declaredSource: 'WEB_FORM', captureBasis: 'NO_COMMUNICATION_BASIS' } as never, phoneCountry: 'AR' };
    const k0 = computeConfirmKey(base);
    assert(/^[0-9a-f]{64}$/.test(k0) && k0 === computeConfirmKey({ ...base }), 'the confirm key is a stable sha-256');
    const variants: Array<[string, Parameters<typeof computeConfirmKey>[0]]> = [
      ['tenant', { ...base, tenantId: 't2' }],
      ['actor', { ...base, actorUserId: 'u2' }],
      ['file', { ...base, fileSha256: 'b'.repeat(64) }],
      ['mapping', { ...base, mapping: { email: 1 } }],
      ['source', { ...base, provenance: { declaredSource: 'IN_PERSON', captureBasis: 'NO_COMMUNICATION_BASIS' } as never }],
      ['basis', { ...base, provenance: { declaredSource: 'WEB_FORM', captureBasis: 'PRIOR_REQUEST_EVIDENCED', evidenceKind: 'SIGNUP_FORM_RECORD', evidenceRef: 'r', evidenceDate: '2026-01-01' } as never }],
      ['country', { ...base, phoneCountry: 'CL' }],
    ];
    for (const [name, v] of variants) assert(computeConfirmKey(v) !== k0, `the confirm key changes with the ${name} (the file hash alone is never the key)`);
  }

  console.log('\nALL EXTERNAL CONTACTS IMPORT FILE TESTS PASSED (pure; no database, Redis, HTTP or browser)');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
