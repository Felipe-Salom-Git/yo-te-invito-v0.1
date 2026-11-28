'use client';

import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { useGastroMapPoints } from '@/lib/query/useGastroMapPoints';
import { GastroMapStage } from './GastroMapStage';

/** Public entry of the gastro map (`/gastronomicos/mapa`). */
export function GastroMapView() {
  const { data, isLoading, isError, refetch, isFetching } = useGastroMapPoints();
  const points = useMemo(() => data?.data ?? [], [data]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const handleSelectPoint = useCallback((id: string) => setSelectedId(id), []);
  const handleBackgroundClick = useCallback(() => setSelectedId(null), []);
  const handleSelectGroup = useCallback((ids: string[]) => setSelectedId(ids[0] ?? null), []);
  const fitKey = useMemo(() => points.map((p) => p.id).join('|'), [points]);

  return (
    <div className="min-h-screen bg-black pb-8 text-white">
      <header className="border-b border-white/10 px-4 py-4 sm:px-6 md:px-10 lg:px-12">
        <Link
          href="/categoria/gastro"
          className="inline-flex min-h-[44px] items-center text-sm font-medium text-accent hover:underline"
        >
          ← Volver a Gastronomía
        </Link>
        <h1 className="mt-1 text-xl font-bold uppercase tracking-wide sm:text-2xl">
          Mapa de locales
        </h1>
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
          <GastroMapStage
            points={points}
            selectedId={selectedId}
            fitKey={fitKey}
            onSelectPoint={handleSelectPoint}
            onSelectGroup={handleSelectGroup}
            onBackgroundClick={handleBackgroundClick}
          />
        )}
      </div>
    </div>
  );
}
