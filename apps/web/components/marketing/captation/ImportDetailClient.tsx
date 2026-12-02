'use client';

import { useState } from 'react';
import Link from 'next/link';
import type { ImportDetailView, RequestConfirmationsResult } from '@yo-te-invito/shared';
import { Button, QueryError, SectionTitle, Select } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { formatDateTime } from '@/lib/marketing/contactsView';
import {
  BASIS_LABELS,
  EVIDENCE_KIND_LABELS,
  FIELD_LABELS,
  ISSUE_LABELS,
  REVIEW_REASON_OPTIONS,
  SKIP_LABELS,
  SOURCE_LABELS,
  captationErrorMessage,
  importHeadline,
} from '@/lib/marketing/captation';
import { useCaptationMutations, useConfirmationSummary, useImportDetail } from '@/lib/query/marketing-captation';
import { useMarketingIdentity } from '../MarketingIdentityContext';
import { ImportCountsGrid, ImportStatusBadge, ReviewBadge } from './ImportBits';

const card = 'rounded-xl border border-border p-4';

/** ADMIN only: approve or reject the structured evidence. Approving authorizes ASKING for confirmation; it is NOT consent. */
function EvidenceReviewPanel({ detail, userId }: { detail: ImportDetailView; userId: string }) {
  const { reviewImport } = useCaptationMutations(userId);
  const [reason, setReason] = useState('NOT_VERIFIABLE');
  return (
    <section className={`${card} space-y-3`} aria-label="Revisión de evidencia">
      <h3 className="text-sm font-semibold text-text">Revisar evidencia</h3>
      <p className="text-sm text-text-muted">
        Aprobar autoriza a Marketing a <strong>pedir</strong> la confirmación de los contactos de esta importación. No es un consentimiento: cada persona tiene que confirmar por su cuenta.
        La decisión es definitiva y alcanza solo a estos contactos.
      </p>
      <Select label="Motivo (si rechazás)" value={reason} onChange={(e) => setReason(e.target.value)} options={REVIEW_REASON_OPTIONS} />
      <div className="flex gap-2">
        <Button size="sm" disabled={reviewImport.isPending} onClick={() => reviewImport.mutate({ id: detail.id, body: { decision: 'APPROVED' } })}>Aprobar evidencia</Button>
        <Button size="sm" variant="outline" disabled={reviewImport.isPending} onClick={() => reviewImport.mutate({ id: detail.id, body: { decision: 'REJECTED', reasonCode: reason } })}>Rechazar</Button>
      </div>
      {reviewImport.isError ? <p className="text-sm text-red-300" role="alert">{captationErrorMessage(reviewImport.error)}</p> : null}
    </section>
  );
}

/** MARKETING: ask the confirmation of the covered contacts. Counts only; closed by configuration until the operator enables it. */
function ConfirmationRequestsPanel({ detail, userId }: { detail: ImportDetailView; userId: string }) {
  const summary = useConfirmationSummary(userId, detail.id, true);
  const { requestConfirmations } = useCaptationMutations(userId);
  const [result, setResult] = useState<RequestConfirmationsResult | null>(null);
  const s = summary.data;
  return (
    <section className={`${card} space-y-3`} aria-label="Solicitudes de confirmación">
      <h3 className="text-sm font-semibold text-text">Solicitudes de confirmación</h3>
      {summary.isError ? <QueryError message={getErrorMessage(summary.error)} onRetry={() => summary.refetch()} /> : null}
      {s ? (
        <>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {([['Cubiertos', s.covered], ['Sin pedir', s.notRequested], ['Pendientes', s.pending], ['Confirmados', s.confirmed], ['Vencidos o reemplazados', s.expired + s.invalidated]] as const).map(([label, value]) => (
              <div key={label} className="rounded-lg border border-border p-3">
                <dt className="text-xs text-text-muted">{label}</dt>
                <dd className="text-lg font-semibold text-text">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-text-muted">
            Se envía un correo fijo de confirmación (no es una campaña) a las personas cubiertas por la evidencia. No se pide a quienes se dieron de baja, tienen una supresión, una cuenta o ya están suscriptas.
          </p>
          {!s.sendingAvailable ? <p className="rounded border border-border bg-bg-muted/40 p-2 text-sm text-text-muted" role="note">Los correos de confirmación no están habilitados en este entorno.</p> : null}
          <Button size="sm" disabled={!s.canRequest || !s.sendingAvailable || requestConfirmations.isPending || s.notRequested === 0} onClick={() => requestConfirmations.mutate({ importId: detail.id, limit: 200 }, { onSuccess: setResult })}>
            {requestConfirmations.isPending ? 'Enviando…' : 'Pedir confirmación'}
          </Button>
        </>
      ) : summary.isLoading ? <div className="h-16 animate-pulse rounded bg-bg-muted/40" aria-busy="true" /> : null}
      {requestConfirmations.isError ? <p className="text-sm text-red-300" role="alert">{captationErrorMessage(requestConfirmations.error)}</p> : null}
      {result ? (
        <div className="space-y-1 text-sm" role="status">
          <p className="text-text">{result.requested} solicitud(es) enviada(s) de {result.considered} contacto(s) considerado(s). Quedan {result.remaining} sin pedir.</p>
          <ul className="text-text-muted">
            {Object.entries(result.skipped).map(([k, v]) => <li key={k}>{SKIP_LABELS[k as keyof typeof SKIP_LABELS] ?? k}: {v}</li>)}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/** Detail of an import: counts, provenance, evidence, row-level codes (owner and ADMIN only) and the confirmation requests. */
export function ImportDetailClient({ id }: { id: string }) {
  const identity = useMarketingIdentity();
  const q = useImportDetail(identity.id, id);
  if (q.isError) return <QueryError message={getErrorMessage(q.error)} onRetry={() => q.refetch()} />;
  if (!q.data) return <div className="h-40 animate-pulse rounded-xl bg-bg-muted/40" aria-busy="true" />;
  const d = q.data;
  const finished = d.status === 'COMPLETED' || d.status === 'PARTIAL';
  return (
    <div className="max-w-4xl space-y-4">
      <Link href="/marketing/importaciones" className="text-sm underline">← Importaciones</Link>
      <header className="space-y-2">
        <SectionTitle>Importación del {formatDateTime(d.startedAt)}</SectionTitle>
        <div className="flex flex-wrap gap-2"><ImportStatusBadge status={d.status} /><ReviewBadge status={d.evidenceReviewStatus} /></div>
        <p className="text-sm text-text">{importHeadline(d)}</p>
      </header>
      <ImportCountsGrid counts={d.counts} />
      <section className={`${card} space-y-1`} aria-label="Procedencia declarada">
        <h3 className="text-sm font-semibold text-text">Procedencia declarada</h3>
        <p className="text-sm text-text-muted">Una declaración del equipo no es prueba de consentimiento.</p>
        <dl className="grid gap-2 sm:grid-cols-2 text-sm">
          <div><dt className="text-xs text-text-muted">Fuente</dt><dd className="text-text">{SOURCE_LABELS[d.declaredSource]}</dd></div>
          <div><dt className="text-xs text-text-muted">Base</dt><dd className="text-text">{BASIS_LABELS[d.captureBasis]}</dd></div>
          <div><dt className="text-xs text-text-muted">Responsable</dt><dd className="text-text">{d.createdByName ?? 'Marketing'}</dd></div>
          <div><dt className="text-xs text-text-muted">Formato</dt><dd className="text-text">{d.format}</dd></div>
          {d.evidenceKind ? <div><dt className="text-xs text-text-muted">Evidencia</dt><dd className="text-text">{EVIDENCE_KIND_LABELS[d.evidenceKind]} · {d.evidenceRef} · {d.evidenceDate}</dd></div> : null}
        </dl>
      </section>
      {identity.role === 'ADMIN' && d.evidenceReviewStatus === 'PENDING' && finished ? <EvidenceReviewPanel detail={d} userId={identity.id} /> : null}
      {identity.role === 'MARKETING' && d.captureBasis === 'PRIOR_REQUEST_EVIDENCED' && d.evidenceReviewStatus === 'APPROVED' && finished ? <ConfirmationRequestsPanel detail={d} userId={identity.id} /> : null}
      {d.evidenceReviewStatus === 'PENDING' && identity.role === 'MARKETING' ? <p className="text-sm text-text-muted" role="note">Un administrador tiene que revisar la evidencia antes de que se pueda pedir la confirmación.</p> : null}
      {d.issues === null ? (
        <p className="text-sm text-text-muted" role="note">El detalle por fila lo ven solo quien hizo la importación y los administradores.</p>
      ) : d.issues.length > 0 ? (
        <section className={`${card} space-y-2`} aria-label="Incidencias">
          <h3 className="text-sm font-semibold text-text">Incidencias por fila</h3>
          <ul className="max-h-72 space-y-1 overflow-auto text-sm text-text-muted">
            {d.issues.map((i, n) => <li key={`${i.row}-${n}`}>Fila {i.row}{i.field ? ` · ${FIELD_LABELS[i.field]}` : ''}: {ISSUE_LABELS[i.code]}</li>)}
          </ul>
          <p className="text-xs text-text-muted">Corregí el archivo y volvé a importarlo: las filas ya incorporadas no se duplican. El informe nunca incluye los datos de las personas.</p>
        </section>
      ) : null}
    </div>
  );
}
