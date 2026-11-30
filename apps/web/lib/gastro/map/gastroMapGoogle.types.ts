/**
 * V3.4-E2 — Minimal typings for the parts of Google Maps the gastro map uses.
 * Tipos mínimos de Google Maps que usa el mapa gastronómico (sin dependencia `@types/google.maps`).
 * The SDK itself is loaded by the shared `useGoogleMaps` hook (`components/location`).
 */

export type GmLatLngLiteral = { lat: number; lng: number };

export type GmMap = {
  getZoom: () => number | undefined;
  setCenter: (c: GmLatLngLiteral) => void;
  setZoom: (z: number) => void;
  panTo: (c: GmLatLngLiteral) => void;
  getCenter: () => { lat: () => number; lng: () => number } | undefined;
  setOptions: (options: object) => void;
  getBounds: () => { contains: (p: GmLatLngLiteral) => boolean } | undefined;
  fitBounds: (
    bounds: object,
    padding?: number | { top: number; right: number; bottom: number; left: number },
  ) => void;
};

export type GmMarker = {
  setMap: (m: GmMap | null) => void;
  setIcon: (icon: object) => void;
  setZIndex: (z: number) => void;
  setTitle: (t: string) => void;
  addListener: (event: string, fn: () => void) => { remove: () => void };
};

export type GmListener = { remove: () => void };

export type GmMapsNamespace = {
  Map: new (el: HTMLElement, opts: object) => GmMap;
  Marker: new (opts: object) => GmMarker;
  LatLngBounds: new (sw?: GmLatLngLiteral, ne?: GmLatLngLiteral) => {
    extend: (p: GmLatLngLiteral) => void;
  };
  Size: new (w: number, h: number) => object;
  Point: new (x: number, y: number) => object;
  event: {
    addListener: (instance: object, event: string, fn: () => void) => GmListener;
    clearInstanceListeners: (instance: object) => void;
    /** Optional: only used to nudge Google to re-measure its container (`'resize'`). */
    trigger?: (instance: object, event: string) => void;
  };
};

/** Cast `window.google` once; returns null when the SDK is not available. */
export function getGoogleMapsNamespace(): GmMapsNamespace | null {
  if (typeof window === 'undefined') return null;
  const g = (window as unknown as { google?: { maps?: GmMapsNamespace } }).google;
  return g?.maps ?? null;
}
