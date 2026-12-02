import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  calendarDateToDbDate,
  columnMappingSchema,
  importConfirmOptionsSchema,
  importValidateOptionsSchema,
  type ColumnMapping,
  type ContactImportStatus,
  type ImportCounts,
  type ImportDetailView,
  type ImportIssue,
  type ImportPreviewView,
} from '@yo-te-invito/shared';
import { CONSUMER_DEFAULT_PHONE_COUNTRY } from '@yo-te-invito/shared/consumer-profile';
import { RATE_RULES, importConfirmRule, importTenantRowsRule } from '../../common/rate-limit/rate-limit.rules';
import { RateLimiterService } from '../../common/rate-limit/rate-limiter.service';
import { PrismaService } from '../../prisma/prisma.service';
import { ContactsCaptureService } from '../contacts/contacts-capture.service';
import { ContactDomainError } from '../contacts/contacts.util';
import { MarketingAudit } from '../marketing-contacts/marketing-audit';
import type { MarketingContext } from '../marketing/marketing-access.util';
import { displayName } from '../marketing-campaigns/campaign-policy';
import { ExternalContactError } from './external-contact-errors';
import { ExternalContactLookupService, conflictsWithRestricted, type EmailState } from './external-contact-lookup.service';
import { ExternalContactsConfigService } from './external-contacts.config';
import { parseImportFile } from './import-file.util';
import { capIssues, computeConfirmKey, evaluateRows, sanitizeHeaders, sha256Hex, suggestMapping, type EvaluatedRow } from './import-rows.util';
import { toImportDetail } from './import-views';

export interface UploadedImportFile {
  buffer: Buffer;
  originalname: string;
  size: number;
}

/** An import with no progress for this long is considered abandoned and can be resumed by the same person with the same file. */
const LEASE_MS = 90_000;
const CHECKPOINT_EVERY = 50;

const emptyCounts = (): Omit<ImportCounts, 'totalRows'> => ({ created: 0, matched: 0, duplicateInFile: 0, invalid: 0, conflict: 0, suppressed: 0, skipped: 0 });

function parseOptions<T>(schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ path: Array<string | number> }> } } }, raw: unknown): T {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      throw new ExternalContactError('OPTIONS_INVALID');
    }
  }
  const parsed = schema.safeParse(value ?? {});
  if (parsed.success) return parsed.data;
  const evidence = parsed.error.issues.some((i) => i.path[0] === 'provenance' && String(i.path[1]).startsWith('evidence'));
  const mapping = parsed.error.issues.some((i) => i.path[0] === 'mapping');
  throw new ExternalContactError(mapping ? 'MAPPING_INVALID' : evidence ? 'EVIDENCE_REQUIRED' : 'OPTIONS_INVALID');
}

/** Only MARKETING writes commercial data (D-MKT-39): ADMIN reads and reviews evidence. */
export function assertImportWriter(ctx: Pick<MarketingContext, 'role'>): void {
  if (ctx.role !== 'MARKETING') throw new ExternalContactError('FORBIDDEN_ROLE');
}

/**
 * M5.2-S2 (D-MKT-57/58) — Import of external contacts: VALIDATE (read-only preview) and CONFIRM (the file is sent again and everything
 * is re-validated). The file is never stored: only counters and structured codes. Rows go through `ContactsCaptureService`, so the
 * deduplication (email), the precedence rules and the idempotency per row are the ones that already exist. An import NEVER grants
 * consent and never reactivates a suppressed contact. Un archivo importado no es consentimiento.
 */
@Injectable()
export class ContactImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly capture: ContactsCaptureService,
    private readonly lookup: ExternalContactLookupService,
    private readonly limiter: RateLimiterService,
    private readonly audit: MarketingAudit,
    private readonly config: ExternalContactsConfigService,
  ) {}

  async validate(ctx: MarketingContext, file: UploadedImportFile | undefined, rawOptions: unknown): Promise<ImportPreviewView> {
    assertImportWriter(ctx);
    if (!file) throw new ExternalContactError('FILE_REQUIRED');
    const options = parseOptions(importValidateOptionsSchema, rawOptions);
    await this.limiter.enforce(RATE_RULES.IMPORT_VALIDATE, { tenantId: ctx.tenantId, subject: ctx.userId });
    const parsed = await parseImportFile(file.buffer, file.originalname, this.config.limits());
    const header = parsed.rows[0];
    const data = parsed.rows.slice(1);
    const headers = sanitizeHeaders(header);
    await this.audit.record(ctx, {
      action: 'MARKETING_IMPORT_VALIDATED',
      entityType: 'ContactImportFile',
      entityId: `sha256:${sha256Hex(file.buffer).slice(0, 16)}`,
      metadata: { format: parsed.format, rows: data.length },
    });
    if (!options.mapping) {
      return { stage: 'NEEDS_MAPPING', format: parsed.format, totalRows: data.filter((r) => r.some((c) => c.trim() !== '')).length, headers, suggestedMapping: suggestMapping(header), counts: null, issues: [], issuesTruncated: false, clean: false };
    }
    this.assertMappingFits(options.mapping, header.length);
    const evaluated = evaluateRows(data, options.mapping, CONSUMER_DEFAULT_PHONE_COUNTRY);
    const states = await this.lookup.classifyEmails(ctx.tenantId, evaluated.flatMap((r) => (r.person ? [r.person.email] : [])));
    const { counts, issues } = this.tally(evaluated, states);
    const capped = capIssues(issues);
    const clean = counts.invalid + counts.conflict + counts.suppressed + counts.skipped + counts.duplicateInFile === 0;
    return { stage: 'PREVIEW', format: parsed.format, totalRows: counts.totalRows, headers, suggestedMapping: options.mapping, counts, issues: capped.issues, issuesTruncated: capped.truncated, clean };
  }

  async confirm(ctx: MarketingContext, file: UploadedImportFile | undefined, rawOptions: unknown): Promise<ImportDetailView> {
    assertImportWriter(ctx);
    if (!file) throw new ExternalContactError('FILE_REQUIRED');
    const options = parseOptions(importConfirmOptionsSchema, rawOptions);
    const limits = this.config.limits();
    if (file.buffer.length > limits.maxBytes) throw new ExternalContactError('FILE_TOO_LARGE');
    const { mapping, provenance } = options;
    const fileSha256 = sha256Hex(file.buffer);
    const confirmKey = computeConfirmKey({ tenantId: ctx.tenantId, actorUserId: ctx.userId, fileSha256, mapping, provenance, phoneCountry: CONSUMER_DEFAULT_PHONE_COUNTRY });

    // Replay: the same person confirming the same file with the same choices gets the stored outcome, nothing is re-run or re-charged.
    const existing = await this.prisma.contactImport.findFirst({ where: { tenantId: ctx.tenantId, confirmKey } });
    if (existing && (existing.status === 'COMPLETED' || existing.status === 'PARTIAL')) return toImportDetail(existing, ctx);
    const cut = new Date(Date.now() - LEASE_MS);
    if (existing && existing.status === 'PROCESSING' && existing.lastProgressAt > cut) throw new ExternalContactError('IMPORT_IN_PROGRESS');
    // One import at a time per tenant (a concurrent run would race on the same contacts).
    const busy = await this.prisma.contactImport.count({ where: { tenantId: ctx.tenantId, status: 'PROCESSING', lastProgressAt: { gt: cut } } });
    if (busy > 0) throw new ExternalContactError('IMPORT_IN_PROGRESS');

    const userReservation = await this.limiter.enforce(importConfirmRule(limits.perHourPerUser), { tenantId: ctx.tenantId, subject: ctx.userId });
    let tenantReservation: Awaited<ReturnType<RateLimiterService['enforce']>> | null = null;
    let started = false;
    try {
      const parsed = await parseImportFile(file.buffer, file.originalname, limits);
      const header = parsed.rows[0];
      this.assertMappingFits(mapping, header.length);
      const evaluated = evaluateRows(parsed.rows.slice(1), mapping, CONSUMER_DEFAULT_PHONE_COUNTRY);
      if (evaluated.length === 0) throw new ExternalContactError('NO_ROWS');
      tenantReservation = await this.limiter.enforce(importTenantRowsRule(limits.tenantRowsPerDay), { tenantId: ctx.tenantId, subject: 'tenant' }, evaluated.length);
      const row = await this.openImport(ctx, existing, {
        format: parsed.format,
        fileSha256,
        confirmKey,
        mapping,
        provenance,
        totalRows: evaluated.length,
      });
      started = true;
      return await this.run(ctx, row.id, confirmKey, evaluated, provenance);
    } catch (error) {
      // Nothing was started (rejected file, mapping, quota): give the quota back. Once the import started the charge stays.
      if (!started) {
        await this.limiter.release(userReservation);
        if (tenantReservation) await this.limiter.release(tenantReservation);
      }
      throw error;
    }
  }

  private assertMappingFits(mapping: ColumnMapping, columns: number): void {
    const parsed = columnMappingSchema.safeParse(mapping);
    if (!parsed.success || Object.values(mapping).some((i) => typeof i === 'number' && i >= columns)) throw new ExternalContactError('MAPPING_INVALID');
  }

  /** Counts a preview from the classification of each email (no writes). Same rules as the real run. */
  private tally(evaluated: EvaluatedRow[], states: Map<string, EmailState>): { counts: ImportCounts; issues: ImportIssue[] } {
    const c = { ...emptyCounts(), totalRows: evaluated.length };
    const issues: ImportIssue[] = [];
    for (const r of evaluated) {
      if (r.status === 'INVALID') {
        c.invalid += 1;
        issues.push(...r.issues);
        continue;
      }
      if (r.status === 'DUPLICATE') {
        c.duplicateInFile += 1;
        issues.push(...r.issues);
        continue;
      }
      const person = r.person as NonNullable<EvaluatedRow['person']>;
      const s = states.get(person.email) ?? { state: 'NEW' as const };
      if (s.state === 'NEW') c.created += 1;
      else if (s.state === 'EXISTING') c.matched += 1;
      else if (s.state === 'SUPPRESSED') {
        c.suppressed += 1;
        issues.push({ row: r.row, field: 'email', code: 'SUPPRESSED' });
      } else if (s.state === 'UNAVAILABLE') {
        c.skipped += 1;
        issues.push({ row: r.row, field: 'email', code: 'CONTACT_UNAVAILABLE' });
      } else if (conflictsWithRestricted(s, person)) {
        c.conflict += 1;
        issues.push({ row: r.row, field: null, code: 'DATA_DIFFERS_FROM_VERIFIED' });
      } else c.matched += 1;
    }
    return { counts: c, issues };
  }

  private async openImport(
    ctx: MarketingContext,
    existing: Awaited<ReturnType<PrismaService['contactImport']['findFirst']>>,
    d: { format: 'CSV' | 'XLSX'; fileSha256: string; confirmKey: string; mapping: ColumnMapping; provenance: { declaredSource: string; captureBasis: string; evidenceKind?: string; evidenceRef?: string; evidenceDate?: string }; totalRows: number },
  ) {
    const now = new Date();
    if (existing) {
      // FAILED or abandoned PROCESSING: resume. Rows already captured replay by their request key, so nothing is duplicated.
      const res = await this.prisma.contactImport.updateMany({
        where: { id: existing.id, tenantId: ctx.tenantId, status: { in: ['FAILED', 'PROCESSING'] } },
        data: { status: 'PROCESSING', finishedAt: null, lastProgressAt: now },
      });
      if (res.count !== 1) throw new ExternalContactError('IMPORT_IN_PROGRESS');
      return existing;
    }
    const withEvidence = d.provenance.captureBasis === 'PRIOR_REQUEST_EVIDENCED';
    try {
      return await this.prisma.contactImport.create({
        data: {
          tenantId: ctx.tenantId,
          createdByUserId: ctx.userId,
          createdByRole: ctx.role,
          createdByName: displayName(ctx),
          format: d.format,
          fileSha256: d.fileSha256,
          confirmKey: d.confirmKey,
          columnMapping: d.mapping as unknown as Prisma.InputJsonObject,
          declaredSource: d.provenance.declaredSource as never,
          captureBasis: d.provenance.captureBasis as never,
          evidenceKind: (d.provenance.evidenceKind as never) ?? null,
          evidenceRef: d.provenance.evidenceRef ?? null,
          evidenceDate: d.provenance.evidenceDate ? calendarDateToDbDate(d.provenance.evidenceDate) : null,
          evidenceReviewStatus: withEvidence ? 'PENDING' : 'NOT_REQUIRED',
          totalRows: d.totalRows,
          issues: [] as unknown as Prisma.InputJsonArray,
        },
      });
    } catch (error) {
      // A concurrent confirmation of the same import won the unique key: only one may run.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ExternalContactError('IMPORT_IN_PROGRESS');
      throw error;
    }
  }

  private async run(
    ctx: MarketingContext,
    importId: string,
    confirmKey: string,
    evaluated: EvaluatedRow[],
    provenance: { declaredSource: string; captureBasis: string; evidenceKind?: string },
  ): Promise<ImportDetailView> {
    const c = emptyCounts();
    const issues: ImportIssue[] = [];
    let processed = 0;
    const states = await this.lookup.classifyEmails(ctx.tenantId, evaluated.flatMap((r) => (r.person ? [r.person.email] : [])));
    const checkpoint = async () => {
      const res = await this.prisma.contactImport.updateMany({
        where: { id: importId, tenantId: ctx.tenantId, status: 'PROCESSING' },
        data: { processedRows: processed, createdCount: c.created, matchedCount: c.matched, duplicateInFileCount: c.duplicateInFile, invalidCount: c.invalid, conflictCount: c.conflict, suppressedCount: c.suppressed, skippedCount: c.skipped, lastProgressAt: new Date() },
      });
      if (res.count !== 1) throw new ExternalContactError('IMPORT_IN_PROGRESS');
    };
    try {
      for (const r of evaluated) {
        if (r.status === 'INVALID') {
          c.invalid += 1;
          issues.push(...r.issues);
        } else if (r.status === 'DUPLICATE') {
          c.duplicateInFile += 1;
          issues.push(...r.issues);
        } else {
          await this.processRow(ctx, importId, confirmKey, r, states, provenance, c, issues);
        }
        processed += 1;
        if (processed % CHECKPOINT_EVERY === 0) await checkpoint();
      }
    } catch (error) {
      await this.finish(ctx, importId, 'FAILED', processed, c, issues, false).catch(() => undefined);
      throw error;
    }
    const complete = c.invalid + c.duplicateInFile + c.conflict + c.suppressed + c.skipped === 0;
    const row = await this.finish(ctx, importId, complete ? 'COMPLETED' : 'PARTIAL', processed, c, issues, true);
    return toImportDetail(row, ctx);
  }

  private async processRow(
    ctx: MarketingContext,
    importId: string,
    confirmKey: string,
    r: EvaluatedRow,
    states: Map<string, EmailState>,
    provenance: { declaredSource: string; captureBasis: string; evidenceKind?: string },
    c: Omit<ImportCounts, 'totalRows'>,
    issues: ImportIssue[],
  ): Promise<void> {
    const person = r.person as NonNullable<EvaluatedRow['person']>;
    const s = states.get(person.email) ?? { state: 'NEW' as const };
    if (s.state === 'SUPPRESSED') {
      c.suppressed += 1;
      issues.push({ row: r.row, field: 'email', code: 'SUPPRESSED' });
      return;
    }
    if (s.state === 'UNAVAILABLE') {
      c.skipped += 1;
      issues.push({ row: r.row, field: 'email', code: 'CONTACT_UNAVAILABLE' });
      return;
    }
    try {
      const result = await this.capture.capture({
        tenantId: ctx.tenantId,
        kind: 'MARKETING_IMPORT_CAPTURE',
        channel: 'MARKETING_IMPORT',
        requestKey: `imp-${confirmKey.slice(0, 40)}-${r.row}`,
        sourceEntityType: 'ContactImport',
        sourceEntityId: importId,
        actorUserId: ctx.userId,
        defaultPhoneCountry: CONSUMER_DEFAULT_PHONE_COUNTRY,
        person: { fullName: person.fullName, email: person.email, phone: person.phone, city: person.city },
        provenance: { declaredSource: provenance.declaredSource as never, captureBasis: provenance.captureBasis as never, evidenceKind: (provenance.evidenceKind as never) ?? null },
      });
      if (result.status !== 'OK') {
        c.skipped += 1;
        issues.push({ row: r.row, field: 'email', code: 'CONTACT_UNAVAILABLE' });
      } else if (result.outcome === 'CONTACT_CREATED') c.created += 1;
      else if (result.outcome === 'CONTACT_MATCHED_RESTRICTED' && result.ignoredFields.length > 0) {
        c.conflict += 1;
        issues.push({ row: r.row, field: null, code: 'DATA_DIFFERS_FROM_VERIFIED' });
      } else c.matched += 1;
    } catch (error) {
      if (!(error instanceof ContactDomainError)) throw error;
      if (error.code === 'INVALID_INPUT') {
        c.invalid += 1;
        issues.push({ row: r.row, field: null, code: 'ROW_ERROR' });
      } else {
        c.skipped += 1;
        issues.push({ row: r.row, field: null, code: 'ROW_ERROR' });
      }
    }
  }

  private async finish(ctx: MarketingContext, importId: string, status: ContactImportStatus, processed: number, c: Omit<ImportCounts, 'totalRows'>, issues: ImportIssue[], audit: boolean) {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.contactImport.update({
        where: { id: importId },
        data: {
          status,
          processedRows: processed,
          createdCount: c.created,
          matchedCount: c.matched,
          duplicateInFileCount: c.duplicateInFile,
          invalidCount: c.invalid,
          conflictCount: c.conflict,
          suppressedCount: c.suppressed,
          skippedCount: c.skipped,
          issues: capIssues(issues).issues as unknown as Prisma.InputJsonArray,
          finishedAt: new Date(),
          lastProgressAt: new Date(),
        },
      });
      if (audit) {
        await this.audit.record(
          ctx,
          { action: 'MARKETING_IMPORT_COMPLETED', entityType: 'ContactImport', entityId: importId, metadata: { status, rows: processed, created: c.created, matched: c.matched, invalid: c.invalid, conflict: c.conflict, suppressed: c.suppressed, skipped: c.skipped, duplicateInFile: c.duplicateInFile } },
          tx,
        );
      }
      return row;
    });
  }
}
