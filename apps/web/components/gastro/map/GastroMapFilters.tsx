'use client';

import { useId, useState } from 'react';
import {
  PUBLIC_FILTER_CHIP_BASE,
  publicFilterChipStateClass,
} from '@/components/categories/SubcategoryFilterChip';
import {
  countActiveGastroMapFilters,
  hasActiveGastroMapFilters,
  toggleGastroMapFilterValue,
  type GastroMapFilterOptions,
  type GastroMapFilters,
} from '@/lib/gastro/map/gastroMapFilters';

const FIELD =
  'min-h-[44px] w-full rounded-xl border border-white/15 bg-white/[0.06] px-3 text-sm text-white placeholder:text-white/40 focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent';

export type GastroMapFiltersProps = {
  options: GastroMapFilterOptions;
  filters: GastroMapFilters;
  onChange: (next: GastroMapFilters) => void;
  onReset: () => void;
  /** Locals matching the filters right now (announced to screen readers). */
  resultCount: number;
  /** Optional controlled state of the mobile «Filtros» panel. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

function ChipGroup({
  label,
  items,
  selected,
  onToggle,
}: {
  label: string;
  items: Array<{ id: string; name: string; count: number }>;
  selected: string[];
  onToggle: (id: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-white/60">{label}</legend>
      {/* Wraps instead of scrolling sideways: nothing can push the page wider on 320 px. */}
      <div className="flex flex-wrap gap-2">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={selected.includes(item.id)}
            onClick={() => onToggle(item.id)}
            className={`${PUBLIC_FILTER_CHIP_BASE} ${publicFilterChipStateClass(selected.includes(item.id))} max-w-full`}
          >
            <span className="truncate">{item.name}</span>
            <span className="ml-1.5 text-[11px] font-normal text-white/50">{item.count}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * V3.4-E2 — Search + city + subcategories + tags. On mobile only the search box is always
 * visible; the rest collapses behind a "Filtros" button so the map keeps the screen.
 * En mobile solo la búsqueda queda visible; el resto se despliega con «Filtros».
 */
export function GastroMapFilters({
  options,
  filters,
  onChange,
  onReset,
  resultCount,
  open: openProp,
  onOpenChange,
}: GastroMapFiltersProps) {
  // The panel state can be owned by the page (so Escape can close it); uncontrolled by default.
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = onOpenChange ?? setOpenState;
  const panelId = useId();
  const searchId = useId();
  const cityId = useId();
  const active = hasActiveGastroMapFilters(filters);
  const activeCount = countActiveGastroMapFilters(filters);
  const hasAdvanced =
    options.cities.length > 1 || options.subcategories.length > 0 || options.tags.length > 0;

  return (
    <section aria-label="Filtros del mapa" className="space-y-3">
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor={searchId} className="sr-only">
            Buscar local por nombre
          </label>
          <input
            id={searchId}
            type="search"
            value={filters.query}
            onChange={(e) => onChange({ ...filters, query: e.target.value })}
            placeholder="Buscar por nombre"
            autoComplete="off"
            className={FIELD}
          />
        </div>
        {hasAdvanced ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen(!open)}
            className="min-h-[44px] shrink-0 rounded-xl border border-white/15 bg-white/[0.06] px-4 text-sm font-semibold text-white hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 md:hidden"
          >
            Filtros{activeCount > 0 ? ` (${activeCount})` : ''}
          </button>
        ) : null}
      </div>

      {hasAdvanced ? (
        <div id={panelId} className={`${open ? 'block' : 'hidden'} space-y-3 md:block`}>
          {options.cities.length > 1 ? (
            <div>
              <label htmlFor={cityId} className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-white/60">
                Ciudad
              </label>
              <select
                id={cityId}
                value={filters.city ?? ''}
                onChange={(e) => onChange({ ...filters, city: e.target.value || null })}
                className={FIELD}
              >
                <option value="">Todas las ciudades</option>
                {options.cities.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label} ({c.count})
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <ChipGroup
            label="Subcategorías"
            items={options.subcategories}
            selected={filters.subcategoryIds}
            onToggle={(id) =>
              onChange({ ...filters, subcategoryIds: toggleGastroMapFilterValue(filters.subcategoryIds, id) })
            }
          />
          <ChipGroup
            label="Etiquetas"
            items={options.tags}
            selected={filters.tagIds}
            onToggle={(id) => onChange({ ...filters, tagIds: toggleGastroMapFilterValue(filters.tagIds, id) })}
          />
        </div>
      ) : null}

      <div className="flex min-h-[44px] items-center justify-between gap-3">
        <p className="text-sm text-white/70" role="status" aria-live="polite">
          {resultCount === 1 ? '1 local' : `${resultCount} locales`}
        </p>
        {active ? (
          <button
            type="button"
            onClick={onReset}
            className="min-h-[44px] rounded-lg px-3 text-sm font-semibold text-accent hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
          >
            Restablecer filtros
          </button>
        ) : null}
      </div>
    </section>
  );
}
