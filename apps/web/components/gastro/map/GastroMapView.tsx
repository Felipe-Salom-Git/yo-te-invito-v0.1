'use client';

import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { useTenant } from '@/hooks/useTenant';
import { useGastroMapPoints } from '@/lib/query/useGastroMapPoints';
import { buildGastroMapCardModel } from '@/lib/gastro/map/gastroMapCard';
import {
  EMPTY_GASTRO_MAP_SELECTION,
  resolveGastroMapSelection,
  selectGastroMapGroup,
  selectGastroMapPoint,
  type GastroMapSelectionState,
} from '@/lib/gastro/map/gastroMapSelection';
import { GastroMapCard } from './GastroMapCard';
import { GastroMapGroupChooser } from './GastroMapGroupChooser';
import { GastroMapList } from './GastroMapList';
import { GastroMapStage } from './GastroMapStage';

/** Public entry of the gastro map (`/gastronomicos/mapa`). */
export function GastroMapView() {
  const { tenantId } = useTenant();
  const { data, isLoading, isError, refetch, isFetching } = useGastroMapPoints();
  const points = useMemo(() => data?.data ?? [], [data]);
  const [rawSelection, setRawSelection] = useState<GastroMapSelectionState>(EMPTY_GASTRO_MAP_SELECTION);

  const visibleIds = useMemo(() => new Set(points.map((p) => p.id)), [points]);
  const selection = useMemo(
    () => resolveGastroMapSelection(rawSelection, visibleIds),
    [rawSelection, visibleIds],
  );
  const models = useMemo(
    () => points.map((p) => buildGastroMapCardModel(p, tenantId)),
    [points, tenantId],
  );
  const modelById = useMemo(() => new Map(models.map((m) => [m.id, m])), [models]);

  const handleSelectPoint = useCallback((id: string) => setRawSelection(selectGastroMapPoint(id)), []);
  const handleSelectGroup = useCallback(
    (ids: string[]) => setRawSelection(selectGastroMapGroup(ids)),
    [],
  );
  const handleClear = useCallback(() => setRawSelection(EMPTY_GASTRO_MAP_SELECTION), []);
  const fitKey = useMemo(() => points.map((p) => p.id).join('|'), [points]);

  const selectedModel = selection.selectedId ? (modelById.get(selection.selectedId) ?? null) : null;
  const groupModels = selection.groupIds
    ? selection.groupIds.map((id) => modelById.get(id)).filter((m) => m != null)
    : null;

  return (
    <div className="min-h-screen bg-black pb-8 text-white">
      <header className="border-b border-white/10 px-4 py-4 sm:px-6 md:px-10 lg:px-12">
        <Link
          href="/categoria/gastro"
          className="inline-flex min-h-[44px] items-center text-sm font-medium text-accent hover:underline"
        >
          ← Volver a Gastronomía
        </Link>
        <h1 className="mt-1 text-xl font-bold uppercase tracking-wide sm:text-2xl">Mapa de locales</h1>
      </header>

      <div className="relative mx-auto mt-4 h-[calc(100dvh-var(--public-navbar-height)-9rem)] min-h-[360px] w-full max-w-7xl overflow-hidden sm:rounded-xl">
        {isLoading ? (
          <div
            role="status"
            aria-live="polite"
            className="flex h-full w-full animate-pulse items-center justify-center bg-neutral-900"
          >
            <p className="text-sm text-white/60">Cargando locales…</p>
          </div>
        ) : isError ? (
          <div
            role="alert"
            className="flex h-full w-full flex-col items-center justify-center gap-3 bg-neutral-900 px-6 text-center"
          >
            <p className="text-sm font-semibold">No pudimos cargar los locales</p>
            <button
              type="button"
              onClick={() => void refetch()}
              disabled={isFetching}
              className="min-h-[44px] rounded-xl border border-white/20 px-5 text-sm font-semibold hover:bg-white/10 disabled:opacity-60"
            >
              Reintentar
            </button>
          </div>
        ) : points.length === 0 ? (
          <div className="flex h-full w-full items-center justify-center bg-neutral-900 px-6 text-center">
            <p className="text-sm text-white/70">Todavía no hay locales para mostrar en el mapa.</p>
          </div>
        ) : (
          <>
            <GastroMapStage
              points={points}
              selectedId={selection.selectedId}
              fitKey={fitKey}
              onSelectPoint={handleSelectPoint}
              onSelectGroup={handleSelectGroup}
              onBackgroundClick={handleClear}
            />
            {selectedModel || groupModels ? (
              <div className="pointer-events-none absolute inset-x-2 bottom-2 top-2 flex items-end sm:inset-x-3 sm:bottom-3 sm:top-3 sm:justify-start">
                <div className="pointer-events-auto max-h-full w-full sm:max-w-[380px]">
                  {selectedModel ? (
                    <GastroMapCard model={selectedModel} onClose={handleClear} />
                  ) : groupModels ? (
                    <GastroMapGroupChooser
                      models={groupModels}
                      onPick={handleSelectPoint}
                      onClose={handleClear}
                    />
                  ) : null}
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>

      {models.length > 0 ? (
        <section className="mx-auto mt-4 w-full max-w-7xl px-4 sm:px-6" aria-label="Listado de locales">
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-white/80">
            Locales ({models.length})
          </h2>
          <div className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">
            <GastroMapList
              models={models}
              selectedId={selection.selectedId}
              onSelect={handleSelectPoint}
            />
          </div>
        </section>
      ) : null}
    </div>
  );
}
