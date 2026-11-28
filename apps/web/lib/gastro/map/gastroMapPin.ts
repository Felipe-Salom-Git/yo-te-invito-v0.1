/**
 * V3.4-E2 — Official Yo Te Invito map pin (real asset, never recreated in CSS/SVG/emoji).
 * Pin oficial de Yo Te Invito: el archivo real, nunca recreado con CSS/SVG/emoji.
 *
 * Asset: `public/maps/yti-gastro-pin.png` — cropped to the pin silhouette (no empty canvas),
 * transparent background, 120×163 px (≈3× the default display size, sharp on retina).
 * Source art 1024×1024 → optimized without touching colors, face or border.
 * Process and measurements: docs/components/gastro-map.md.
 */

export const GASTRO_MAP_PIN_SRC = '/maps/yti-gastro-pin.png';

/** Intrinsic pixel size of the optimized asset. */
export const GASTRO_MAP_PIN_INTRINSIC = { width: 120, height: 163 } as const;

/**
 * The tip of the artwork sits at 48.56% of the width (measured on the source: tip row
 * x = 490–503 inside a 623 px crop starting at x = 194) and on the very bottom edge.
 * La punta del dibujo está al 48,56 % del ancho y en el borde inferior.
 */
export const GASTRO_MAP_PIN_ANCHOR_RATIO = { x: 0.4856, y: 1 } as const;

export type GastroMapPinState = 'default' | 'selected';

/** Display widths in CSS px. Height follows the asset aspect ratio. */
export const GASTRO_MAP_PIN_WIDTH: Record<GastroMapPinState, number> = {
  default: 40,
  selected: 52,
};

export type GastroMapPinIcon = {
  url: string;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
};

export function buildGastroMapPinIcon(state: GastroMapPinState): GastroMapPinIcon {
  const width = GASTRO_MAP_PIN_WIDTH[state];
  const height = Math.round(
    (width * GASTRO_MAP_PIN_INTRINSIC.height) / GASTRO_MAP_PIN_INTRINSIC.width,
  );
  return {
    url: GASTRO_MAP_PIN_SRC,
    width,
    height,
    anchorX: Math.round(width * GASTRO_MAP_PIN_ANCHOR_RATIO.x),
    anchorY: Math.round(height * GASTRO_MAP_PIN_ANCHOR_RATIO.y),
  };
}

export type GastroMapClusterIcon = {
  url: string;
  size: number;
  anchor: number;
};

/**
 * Cluster bubble (NOT a pin): a plain brand-green circle with the count, so it never gets
 * confused with a single restaurant. Size grows slowly with the count.
 * Burbuja de grupo (no es un pin): círculo verde de marca con el número.
 */
export function buildGastroMapClusterIcon(count: number): GastroMapClusterIcon {
  const safe = Math.max(2, Math.floor(count));
  const size = safe < 10 ? 44 : safe < 50 ? 52 : 60;
  const label = safe > 99 ? '99+' : String(safe);
  const fontSize = label.length > 2 ? 16 : 18;
  const r = size / 2;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">` +
    `<circle cx="${r}" cy="${r}" r="${r - 2}" fill="#15803D" stroke="#FFFFFF" stroke-width="3"/>` +
    `<text x="${r}" y="${r}" fill="#FFFFFF" font-family="Arial,Helvetica,sans-serif" font-weight="700" ` +
    `font-size="${fontSize}" text-anchor="middle" dominant-baseline="central">${label}</text></svg>`;
  return { url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`, size, anchor: r };
}
