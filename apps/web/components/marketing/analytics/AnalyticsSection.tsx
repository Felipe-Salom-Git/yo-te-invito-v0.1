'use client';

import type { AnalyticsCategory, AnalyticsData, AnalyticsEnvelope, AnalyticsQuery } from '@yo-te-invito/shared';
import { QueryError } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { comparisonNote, periodLabel } from '@/lib/marketing/analyticsView';
import { useMarketingAnalytics } from '@/lib/query/marketing';
import { useMarketingIdentity } from '../MarketingIdentityContext';
import { SkeletonGrid } from './AnalyticsBits';

/**
 * Loads ONE category (the active tab only) and handles loading, error and the period header. A load error is never shown as «empty»;
 * the previous data stays visible (and is flagged) while a new period loads.
 * Carga una sola categoría y resuelve carga, error y encabezado del período.
 */
export function AnalyticsSection<T extends AnalyticsData>({ category, query, children }: { category: AnalyticsCategory; query: AnalyticsQuery; children: (env: AnalyticsEnvelope<T>) => React.ReactNode }) {
  const identity = useMarketingIdentity();
  const q = useMarketingAnalytics(identity.id, category, query);
  // `keepPreviousData` may hand over the data of ANOTHER tab while this one loads: never render it under the wrong panel.
  const data = q.data && q.data.category === category ? q.data : undefined;
  if (q.isError && !data) return <QueryError message={getErrorMessage(q.error)} onRetry={() => q.refetch()} />;
  if (!data) return <SkeletonGrid count={8} />;
  const env = data as AnalyticsEnvelope<T>;
  return (
    <div className="space-y-5" aria-busy={q.isFetching}>
      <div className="space-y-1 text-xs text-text-muted" aria-live="polite">
        <p><strong className="text-text">Período:</strong> {periodLabel(env.period)}</p>
        <p>{comparisonNote(env.comparison)}</p>
        <p>Actualizado: {new Date(env.generatedAt).toLocaleString('es-AR')}{q.isFetching ? ' · actualizando…' : ''}</p>
        {q.isError ? <p className="text-amber-300">No se pudo actualizar: {getErrorMessage(q.error)} Se muestran los datos anteriores.</p> : null}
      </div>
      {children(env)}
    </div>
  );
}
