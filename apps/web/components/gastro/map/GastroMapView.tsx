'use client';

import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';
import { useTenant } from '@/hooks/useTenant';
import { useGastroMapPoints } from '@/lib/query/useGastroMapPoints';
import { buildGastroMapCardModel } from '@/lib/gastro/map/gastroMapCard';
import {
  buildGastroMapFilterOptions,
  EMPTY_GASTRO_MAP_FILTERS,
  filterGastroMapPoints,
  type GastroMapFilters as GastroMapFiltersState,
} from '@/lib/gastro/map/gastroMapFilters';
import {
  EMPTY_GASTRO_MAP_SELECTION,
  resolveGastroMapSelection,
  selectGastroMapGroup,
  selectGastroMapPoint,
  type GastroMapSelectionState,
} from '@/lib/gastro/map/gastroMapSelection';
import { GastroMapCard } from './GastroMapCard';
import { GastroMapFilters } from './GastroMapFilters';
import { GastroMapGroupChooser } from './GastroMapGroupChooser';
import { GastroMapList } from './GastroMapList';
import { GastroMapNotice } from './GastroMapNotice';
import { GastroMapStage } from './GastroMapStage';
import { GastroMapStatePanel } from './GastroMapStatePanel';
import { GastroMapModeControls } from './GastroMapModeControls';
import { useGastroMapFocus } from './useGastroMapFocus';
import { useGastroMapEscape, useGastroMapMode } from './useGastroMapMode';
import { gastroMapLayoutClasses } from '@/lib/gastro/map/gastroMapMode';

/**
 * Public entry of the gastro map (`/gastronomicos/mapa`).
 * One query → filters/selection in memory → pins, clusters, card and list all read the same
 * filtered list, so they can never disagree.
 */
export function GastroMapView() {
  const { tenantId } = useTenant();
  const { data, isLoading, isError, refetch, isFetching } = useGastroMapPoints();
  const allPoints = useMemo(() => data?.data ?? [], [data]);

  const [filters, setFilters] = useState<GastroMapFiltersState>(EMPTY_GASTRO_MAP_FILTERS);
  const [rawSelection, setRawSelection] = useState<GastroMapSelectionState>(EMPTY_GASTRO_MAP_SELECTION);

  const options = useMemo(() => buildGastroMapFilterOptions(allPoints), [allPoints]);
  const points = useMemo(() => filterGastroMapPoints(allPoints, filters), [allPoints, filters]);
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
  const fitKey = useMemo(() => points.map((p) => p.id).join('|'), [points]);

  const { mapSectionRef, focusRequest, requestFocus } = useGastroMapFocus();
  const {
    mode,
    state: modeState,
    native,
    toggleExpanded,
    toggleFullscreen,
    exitMode,
    expandButtonRef,
    fullscreenButtonRef,
  } = useGastroMapMode(mapSectionRef);
  const layout = gastroMapLayoutClasses(modeState);
  const fullscreen = mode === 'fullscreen';
  const [filtersOpen, setFiltersOpen] = useState(false);

  const handleSelectPoint = useCallback((id: string) => setRawSelection(selectGastroMapPoint(id)), []);
  /** From the list only: select + center the map (+ scroll to it when it is not on screen). */
  const handleSelectFromList = useCallback(
    (id: string) => {
      setRawSelection(selectGastroMapPoint(id));
      requestFocus(id, mode);
    },
    [requestFocus, mode],
  );
  const handleSelectGroup = useCallback(
    (ids: string[]) => setRawSelection(selectGastroMapGroup(ids)),
    [],
  );
  const handleClear = useCallback(() => setRawSelection(EMPTY_GASTRO_MAP_SELECTION), []);
  const handleReset = useCallback(() => setFilters(EMPTY_GASTRO_MAP_FILTERS), []);

  const selectedModel = selection.selectedId ? (modelById.get(selection.selectedId) ?? null) : null;
  const groupModels = selection.groupIds
    ? selection.groupIds.map((id) => modelById.get(id)).filter((m) => m != null)
    : null;
  const filteredOut = allPoints.length > 0 && points.length === 0;
  // Never trap the user: the way out must stay available in an enlarged mode even if data fails to load.
  const showModeControls = mode !== 'normal' || (!isLoading && !isError && allPoints.length > 0);

  useGastroMapEscape({
    hasSelection: Boolean(selection.selectedId || selection.groupIds),
    filtersOpen,
    mode,
    onCloseSelection: handleClear,
    onCloseFilters: () => setFiltersOpen(false),
    onExitMode: exitMode,
  });

  return (
    <div className="min-h-screen bg-black pb-8 text-white">
      <header className="flex flex-wrap items-center justify-between gap-x-4 border-b border-white/10 px-4 py-2 sm:px-6 md:px-10 lg:px-12">
        <h1 className="text-lg font-bold uppercase tracking-wide sm:text-2xl">Mapa de locales</h1>
        <Link
          href="/categoria/gastro"
          className="inline-flex min-h-[44px] items-center text-sm font-medium text-accent hover:underline"
        >
          Ver listado de Gastronomía
        </Link>
      </header>

      <div className={`mx-auto w-full max-w-7xl px-4 py-3 sm:px-6 ${layout.grid}`} data-map-mode={mode}>
        {allPoints.length > 0 ? (
          <div className={`min-w-0 ${layout.filters}`}>
            <GastroMapFilters
              options={options}
              filters={filters}
              onChange={setFilters}
              onReset={handleReset}
              resultCount={points.length}
              open={filtersOpen}
              onOpenChange={setFiltersOpen}
            />
          </div>
        ) : null}

        <div
          ref={mapSectionRef}
          data-testid="gastro-map-section"
          role={fullscreen && !native ? 'dialog' : undefined}
          aria-modal={fullscreen && !native ? true : undefined}
          aria-label={fullscreen && !native ? 'Mapa a pantalla completa' : undefined}
          className={`scroll-mt-2 min-w-0 overflow-hidden rounded-xl bg-black ${layout.map}`}
        >
          {isLoading ? (
            <GastroMapStatePanel variant="loading" />
          ) : isError ? (
            <GastroMapStatePanel variant="error" onRetry={() => void refetch()} retrying={isFetching} />
          ) : allPoints.length === 0 ? (
            <GastroMapStatePanel variant="empty" />
          ) : (
            <>
              <GastroMapStage
                points={points}
                selectedId={selection.selectedId}
                fitKey={fitKey}
                focusRequest={focusRequest}
                fullscreen={fullscreen}
                onSelectPoint={handleSelectPoint}
                onSelectGroup={handleSelectGroup}
                onBackgroundClick={handleClear}
              />
              {filteredOut ? (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
                  <div
                    role="status"
                    className="pointer-events-auto max-w-xs rounded-2xl border border-white/15 bg-neutral-950/95 p-4 text-center shadow-2xl"
                  >
                    <p className="text-sm font-semibold text-white">No hay locales para estos filtros</p>
                    <p className="mt-1 text-xs text-white/60">Probá con otra búsqueda o quitá algún filtro.</p>
                    <button
                      type="button"
                      onClick={handleReset}
                      className="mt-3 min-h-[44px] rounded-lg bg-accent px-5 text-sm font-semibold text-bg hover:bg-accent-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
                    >
                      Restablecer filtros
                    </button>
                  </div>
                </div>
              ) : null}
              {selectedModel || groupModels ? (
                <div className="pointer-events-none absolute inset-2 flex items-end sm:inset-3 sm:justify-start">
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
          {showModeControls ? (
            <GastroMapModeControls
              mode={mode}
              onToggleExpanded={toggleExpanded}
              onToggleFullscreen={toggleFullscreen}
              expandButtonRef={expandButtonRef}
              fullscreenButtonRef={fullscreenButtonRef}
            />
          ) : null}
        </div>

        {models.length > 0 ? (
          <section
            aria-label="Listado de locales"
            className={`min-w-0 overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] ${layout.list}`}
          >
            <GastroMapList models={models} selectedId={selection.selectedId} onSelect={handleSelectFromList} />
          </section>
        ) : null}

        {data ? (
          <GastroMapNotice
            withoutCoordinates={data.withoutCoordinates}
            truncated={data.truncated}
            className={layout.notice}
          />
        ) : null}
      </div>
    </div>
  );
}
