'use client';

import type { ContactImportStatus, EvidenceReviewStatus, ImportCounts } from '@yo-te-invito/shared';
import { COUNT_ROWS, IMPORT_STATUS_LABELS, REVIEW_LABELS } from '@/lib/marketing/captation';

export function ImportCountsGrid({ counts }: { counts: ImportCounts }) {
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <div className="rounded-lg border border-border p-3">
        <dt className="text-xs text-text-muted">Filas con datos</dt>
        <dd className="text-lg font-semibold text-text">{counts.totalRows}</dd>
      </div>
      {COUNT_ROWS.map((r) => (
        <div key={r.key} className={`rounded-lg border p-3 ${r.problem && counts[r.key] > 0 ? 'border-amber-400/60' : 'border-border'}`}>
          <dt className="text-xs text-text-muted">{r.label}</dt>
          <dd className="text-lg font-semibold text-text">{counts[r.key]}</dd>
        </div>
      ))}
    </dl>
  );
}

const badge = 'inline-block rounded-full border border-border px-2 py-0.5 text-xs';

export function ImportStatusBadge({ status }: { status: ContactImportStatus }) {
  return <span className={`${badge} ${status === 'COMPLETED' ? 'text-text' : 'border-amber-400/60 text-text'}`}>{IMPORT_STATUS_LABELS[status]}</span>;
}

export function ReviewBadge({ status }: { status: EvidenceReviewStatus }) {
  return <span className={`${badge} text-text-muted`}>{REVIEW_LABELS[status]}</span>;
}
