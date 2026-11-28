/**
 * V3.4-E2 — Selection state of the gastro map (pure).
 * Estado de selección del mapa (puro, testeable).
 *
 * One selection at a time: either a single local (card) or a group of locals that share a spot
 * (chooser). Filters can remove the selected local → the selection disappears instead of
 * leaving a card for a pin that is no longer on the map.
 */

export type GastroMapSelectionState = {
  selectedId: string | null;
  groupIds: string[] | null;
};

export const EMPTY_GASTRO_MAP_SELECTION: GastroMapSelectionState = {
  selectedId: null,
  groupIds: null,
};

export function selectGastroMapPoint(id: string): GastroMapSelectionState {
  return { selectedId: id, groupIds: null };
}

export function selectGastroMapGroup(ids: readonly string[]): GastroMapSelectionState {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return EMPTY_GASTRO_MAP_SELECTION;
  if (unique.length === 1) return selectGastroMapPoint(unique[0]!);
  return { selectedId: null, groupIds: unique };
}

/** Drops whatever is no longer visible; a group that shrinks to one becomes a plain selection. */
export function resolveGastroMapSelection(
  state: GastroMapSelectionState,
  visibleIds: ReadonlySet<string>,
): GastroMapSelectionState {
  if (state.selectedId) {
    return visibleIds.has(state.selectedId) ? state : EMPTY_GASTRO_MAP_SELECTION;
  }
  if (state.groupIds) {
    return selectGastroMapGroup(state.groupIds.filter((id) => visibleIds.has(id)));
  }
  return state;
}
