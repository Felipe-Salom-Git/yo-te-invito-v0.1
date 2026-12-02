import type { ContactImport } from '@prisma/client';
import type { ImportCounts, ImportDetailView, ImportIssue, ImportSummaryView } from '@yo-te-invito/shared';

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function countsOf(row: Pick<ContactImport, 'totalRows' | 'createdCount' | 'matchedCount' | 'duplicateInFileCount' | 'invalidCount' | 'conflictCount' | 'suppressedCount' | 'skippedCount'>): ImportCounts {
  return {
    totalRows: row.totalRows,
    created: row.createdCount,
    matched: row.matchedCount,
    duplicateInFile: row.duplicateInFileCount,
    invalid: row.invalidCount,
    conflict: row.conflictCount,
    suppressed: row.suppressedCount,
    skipped: row.skippedCount,
  };
}

/** Summary visible to the whole team: counts and provenance only, never row-level issues. */
export function toImportSummary(row: ContactImport, ctx: { userId: string }): ImportSummaryView {
  const counts = countsOf(row);
  return {
    id: row.id,
    status: row.status,
    format: row.format,
    declaredSource: row.declaredSource,
    captureBasis: row.captureBasis,
    evidenceKind: row.evidenceKind,
    evidenceReviewStatus: row.evidenceReviewStatus,
    counts,
    processedRows: row.processedRows,
    createdByName: row.createdByName,
    mine: row.createdByUserId === ctx.userId,
    startedAt: row.startedAt.toISOString(),
    finishedAt: iso(row.finishedAt),
    // Only an import where EVERY row was incorporated or recognized is complete: a partial one is never shown as a full success.
    complete: row.status === 'COMPLETED',
  };
}

/** Detail: row-level codes (never values) only for the owner and for ADMIN. */
export function toImportDetail(row: ContactImport, ctx: { userId: string; role: string }): ImportDetailView {
  const summary = toImportSummary(row, ctx);
  return {
    ...summary,
    issues: summary.mine || ctx.role === 'ADMIN' ? ((row.issues as unknown as ImportIssue[]) ?? []) : null,
    evidenceRef: row.evidenceRef,
    evidenceDate: row.evidenceDate ? row.evidenceDate.toISOString().slice(0, 10) : null,
    reviewedAt: iso(row.reviewedAt),
  };
}
