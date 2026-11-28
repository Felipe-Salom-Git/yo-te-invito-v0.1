/**
 * V3.4-E2 — Pixel-grid clustering for the gastro map (no external library).
 * Agrupación por celdas de píxeles para el mapa gastronómico (sin librería externa).
 *
 * Pure and deterministic: same input → same output, so it is unit-testable without Google Maps.
 * Pura y determinista: se prueba sin Google Maps.
 *
 * Rules:
 * - One input point is in exactly ONE group (never duplicated, never dropped).
 * - A group of 1 is a normal pin. A group of 2+ is a cluster bubble.
 * - The pinned (selected) point is always its own group, so selecting a pin never hides it.
 * - Points that fall in the same cell at any zoom (even identical coordinates) are grouped:
 *   that is how "very close" locales are handled instead of drawing pins on top of each other.
 */

export type GastroMapPointLike = { id: string; lat: number; lng: number };

export type GastroMapGroup<T extends GastroMapPointLike> = {
  /** Stable key for marker diffing: sorted member ids. */
  key: string;
  lat: number;
  lng: number;
  points: T[];
};

export const GASTRO_MAP_CLUSTER_CELL_PX = 56;
/** Zoom from which a cluster can no longer be separated by zooming in. */
export const GASTRO_MAP_CLUSTER_MAX_ZOOM = 18;

const TILE_SIZE = 256;

/** Web-Mercator world pixel at a zoom level (same projection Google Maps uses). */
export function projectToWorldPixel(
  lat: number,
  lng: number,
  zoom: number,
): { x: number; y: number } {
  const scale = TILE_SIZE * 2 ** zoom;
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const sin = Math.sin((clampedLat * Math.PI) / 180);
  return {
    x: ((lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
}

/** Inverse of projectToWorldPixel. */
export function unprojectFromWorldPixel(
  x: number,
  y: number,
  zoom: number,
): { lat: number; lng: number } {
  const scale = TILE_SIZE * 2 ** zoom;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  return {
    lat: (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))),
    lng: (x / scale) * 360 - 180,
  };
}

/**
 * Map center that makes point appear offsetPx ABOVE the visual center of the map.
 * On phones the selected card covers the lower part of the map; centering on this value keeps
 * the pin visible above the card instead of hidden behind it.
 * Centro del mapa que deja el pin offsetPx por encima del centro visual (la tarjeta tapa abajo).
 */
export function centerAbovePoint(
  point: { lat: number; lng: number },
  zoom: number,
  offsetPx: number,
): { lat: number; lng: number } {
  const { x, y } = projectToWorldPixel(point.lat, point.lng, zoom);
  return unprojectFromWorldPixel(x, y + offsetPx, zoom);
}
export function clusterGastroMapPoints<T extends GastroMapPointLike>(
  points: readonly T[],
  options: { zoom: number; cellSizePx?: number; pinnedId?: string | null },
): Array<GastroMapGroup<T>> {
  const cell = Math.max(8, options.cellSizePx ?? GASTRO_MAP_CLUSTER_CELL_PX);
  const zoom = Number.isFinite(options.zoom) ? options.zoom : 0;
  const buckets = new Map<string, T[]>();

  for (const point of points) {
    // The selected point never joins a cluster.
    const bucketKey =
      options.pinnedId && point.id === options.pinnedId
        ? `pinned:${point.id}`
        : (() => {
            const { x, y } = projectToWorldPixel(point.lat, point.lng, zoom);
            return `${Math.floor(x / cell)}:${Math.floor(y / cell)}`;
          })();
    const bucket = buckets.get(bucketKey);
    if (bucket) bucket.push(point);
    else buckets.set(bucketKey, [point]);
  }

  const groups: Array<GastroMapGroup<T>> = [];
  for (const members of buckets.values()) {
    const sorted = [...members].sort((a, b) => a.id.localeCompare(b.id));
    const lat = sorted.reduce((sum, p) => sum + p.lat, 0) / sorted.length;
    const lng = sorted.reduce((sum, p) => sum + p.lng, 0) / sorted.length;
    groups.push({
      key: sorted.map((p) => p.id).join('|'),
      // A singleton keeps its exact coordinates (the tip of the pin must be on the real place).
      lat: sorted.length === 1 ? sorted[0]!.lat : lat,
      lng: sorted.length === 1 ? sorted[0]!.lng : lng,
      points: sorted,
    });
  }
  return groups.sort((a, b) => a.key.localeCompare(b.key));
}

export type GastroMapBounds = { south: number; west: number; north: number; east: number };

export function boundsOfGastroMapPoints(
  points: readonly GastroMapPointLike[],
): GastroMapBounds | null {
  if (points.length === 0) return null;
  let south = Infinity;
  let north = -Infinity;
  let west = Infinity;
  let east = -Infinity;
  for (const p of points) {
    south = Math.min(south, p.lat);
    north = Math.max(north, p.lat);
    west = Math.min(west, p.lng);
    east = Math.max(east, p.lng);
  }
  return { south, west, north, east };
}

/**
 * What a click on a cluster should do.
 * - `zoom`: members can still be separated by zooming in.
 * - `list`: they cannot (same spot or max zoom) → show them as a chooser list.
 */
export function resolveGastroMapClusterAction(
  points: readonly GastroMapPointLike[],
  zoom: number,
): 'zoom' | 'list' {
  const bounds = boundsOfGastroMapPoints(points);
  if (!bounds) return 'list';
  const sameSpot = bounds.north - bounds.south < 1e-6 && bounds.east - bounds.west < 1e-6;
  if (sameSpot || zoom >= GASTRO_MAP_CLUSTER_MAX_ZOOM) return 'list';
  return 'zoom';
}
