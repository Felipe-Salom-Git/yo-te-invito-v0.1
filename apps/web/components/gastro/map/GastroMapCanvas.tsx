'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GastroMapPoint } from '@yo-te-invito/shared';
import {
  buildGastroMapClusterIcon,
  buildGastroMapPinIcon,
} from '@/lib/gastro/map/gastroMapPin';
import {
  boundsOfGastroMapPoints,
  centerAbovePoint,
  clusterGastroMapPoints,
  resolveGastroMapClusterAction,
} from '@/lib/gastro/map/gastroMapCluster';
import { resolveGastroMapFocusZoom, type GastroMapFocusRequest } from '@/lib/gastro/map/gastroMapFocus';
import {
  getGoogleMapsNamespace,
  type GmListener,
  type GmMap,
  type GmMapsNamespace,
  type GmMarker,
} from '@/lib/gastro/map/gastroMapGoogle.types';

/** Bariloche — same default center as the location picker. */
const DEFAULT_CENTER = { lat: -41.1335, lng: -71.3103 };
const DEFAULT_ZOOM = 12;
const SINGLE_POINT_ZOOM = 15;
const FIT_PADDING_PX = 48;
const SELECTED_Z_INDEX = 10_000_000;
/** Below this width the selected card overlays the lower part of the map. */
const NARROW_MAP_PX = 640;
/** Share of the map height the pin is lifted by so the card does not cover it. */
const CARD_COVER_OFFSET_RATIO = 0.22;

type MarkerEntry = { marker: GmMarker; signature: string; listener: GmListener };

export type GastroMapCanvasProps = {
  /** Already-filtered points. One marker per point (or per cluster). */
  points: GastroMapPoint[];
  selectedId: string | null;
  /** Changes whenever the visible set changes (filters) → the viewport is refitted. */
  fitKey: string;
  /** «Elegir desde el listado»: center (and zoom in only if needed) on that local. */
  focusRequest?: GastroMapFocusRequest | null;
  /** Fullscreen: the page cannot scroll, so one finger pans the map (`greedy`) instead of `auto`. */
  fullscreen?: boolean;
  onSelectPoint: (id: string) => void;
  /** A cluster that cannot be separated by zooming → let the page offer a chooser. */
  onSelectGroup: (ids: string[]) => void;
  /** Click on the empty map. */
  onBackgroundClick: () => void;
};

/**
 * V3.4-E2 — Imperative Google Maps layer. Assumes the SDK is already loaded
 * (the parent gates on the shared `useGoogleMaps` hook). Renders markers with the
 * official pin asset, clusters nearby locals and highlights the selected one.
 * Capa imperativa de Google Maps: asume el SDK cargado (el padre lo verifica).
 */
export function GastroMapCanvas({
  points,
  selectedId,
  fitKey,
  focusRequest = null,
  fullscreen = false,
  onSelectPoint,
  onSelectGroup,
  onBackgroundClick,
}: GastroMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<GmMap | null>(null);
  const markersRef = useRef<Map<string, MarkerEntry>>(new Map());
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const handledFocusNonceRef = useRef<number | null>(null);
  const centerRef = useRef<{ lat: number; lng: number } | null>(null);

  // Always-fresh callbacks / data without re-running the effects below.
  const pointsRef = useRef(points);
  const handlersRef = useRef({ onSelectPoint, onSelectGroup, onBackgroundClick });
  const zoomRef = useRef(zoom);
  pointsRef.current = points;
  handlersRef.current = { onSelectPoint, onSelectGroup, onBackgroundClick };
  zoomRef.current = zoom;

  const fitTo = useCallback(
    (gm: GmMapsNamespace, map: GmMap, target: ReadonlyArray<{ lat: number; lng: number }>) => {
      const bounds = boundsOfGastroMapPoints(target.map((p, i) => ({ id: String(i), ...p })));
      if (!bounds) return;
      if (target.length === 1) {
        map.setCenter({ lat: bounds.south, lng: bounds.west });
        map.setZoom(SINGLE_POINT_ZOOM);
        return;
      }
      const box = new gm.LatLngBounds(
        { lat: bounds.south, lng: bounds.west },
        { lat: bounds.north, lng: bounds.east },
      );
      map.fitBounds(box, FIT_PADDING_PX);
    },
    [],
  );

  // 1) Create the map once.
  useEffect(() => {
    const gm = getGoogleMapsNamespace();
    const el = containerRef.current;
    if (!gm || !el) return;

    const map = new gm.Map(el, {
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: true,
      mapTypeControl: false,
      streetViewControl: false,
      fullscreenControl: false,
      // Own card instead of Google's POI popups.
      clickableIcons: false,
      // 'auto' = one-finger page scroll on mobile, two-finger map pan inside a scrolling page.
      gestureHandling: 'auto',
      keyboardShortcuts: true,
    });
    mapRef.current = map;
    const markers = markersRef.current;

    const idle = gm.event.addListener(map, 'idle', () => {
      const z = Math.round(map.getZoom() ?? DEFAULT_ZOOM);
      setZoom((prev) => (prev === z ? prev : z));
      const c = map.getCenter();
      if (c) centerRef.current = { lat: c.lat(), lng: c.lng() };
    });
    // Normal / expanded / fullscreen (or a window resize) change the container size: let Google
    // re-measure it and keep the same center and zoom instead of drifting.
    const observer = new ResizeObserver(() => {
      const keep = centerRef.current;
      if (!keep) return;
      gm.event.trigger?.(map, 'resize');
      map.setCenter(keep);
    });
    observer.observe(el);
    const click = gm.event.addListener(map, 'click', () => handlersRef.current.onBackgroundClick());

    return () => {
      observer.disconnect();
      idle.remove();
      click.remove();
      markers.forEach((entry) => {
        entry.listener.remove();
        entry.marker.setMap(null);
      });
      markers.clear();
      mapRef.current = null;
    };
  }, []);

  // 1b) Gesture handling follows the mode (the page cannot scroll in fullscreen).
  useEffect(() => {
    mapRef.current?.setOptions({ gestureHandling: fullscreen ? 'greedy' : 'auto' });
  }, [fullscreen]);

  // 2) Refit the viewport when the visible set changes (filters), never on selection.
  useEffect(() => {
    const gm = getGoogleMapsNamespace();
    const map = mapRef.current;
    if (!gm || !map) return;
    fitTo(gm, map, pointsRef.current);
  }, [fitKey, fitTo]);

  // 3) Cluster for the current zoom; the selected local is always its own marker.
  const groups = useMemo(
    () => clusterGastroMapPoints(points, { zoom, pinnedId: selectedId }),
    [points, zoom, selectedId],
  );

  // 4) Diff markers against the groups (create / update icon / remove).
  useEffect(() => {
    const gm = getGoogleMapsNamespace();
    const map = mapRef.current;
    if (!gm || !map) return;
    const markers = markersRef.current;
    const wanted = new Set<string>();

    for (const group of groups) {
      wanted.add(group.key);
      const isCluster = group.points.length > 1;
      const point = group.points[0]!;
      const selected = !isCluster && point.id === selectedId;
      const signature = isCluster
        ? `cluster:${group.points.length}`
        : `pin:${selected ? 'selected' : 'default'}`;

      const icon = isCluster
        ? (() => {
            const c = buildGastroMapClusterIcon(group.points.length);
            return {
              url: c.url,
              scaledSize: new gm.Size(c.size, c.size),
              anchor: new gm.Point(c.anchor, c.anchor),
            };
          })()
        : (() => {
            const p = buildGastroMapPinIcon(selected ? 'selected' : 'default');
            return {
              url: p.url,
              scaledSize: new gm.Size(p.width, p.height),
              anchor: new gm.Point(p.anchorX, p.anchorY),
            };
          })();
      // Southern pins in front (they read as "closer"); the selected one always on top.
      const zIndex = selected ? SELECTED_Z_INDEX : Math.round((90 - group.lat) * 10_000);
      const title = isCluster ? `${group.points.length} locales en esta zona` : point.name;

      const existing = markers.get(group.key);
      if (existing) {
        if (existing.signature !== signature) {
          existing.marker.setIcon(icon);
          existing.signature = signature;
        }
        existing.marker.setZIndex(zIndex);
        continue;
      }

      const marker = new gm.Marker({
        map,
        position: { lat: group.lat, lng: group.lng },
        title,
        icon,
        zIndex,
        // DOM markers: crisp scaled PNG + native title/keyboard support. Clustering keeps the count low.
        optimized: false,
      });
      const listener = marker.addListener('click', () => {
        if (!isCluster) {
          handlersRef.current.onSelectPoint(point.id);
          return;
        }
        const action = resolveGastroMapClusterAction(group.points, zoomRef.current);
        if (action === 'list') {
          handlersRef.current.onSelectGroup(group.points.map((p) => p.id));
        } else {
          fitTo(gm, map, group.points);
        }
      });
      markers.set(group.key, { marker, signature, listener });
    }

    for (const [key, entry] of markers) {
      if (wanted.has(key)) continue;
      entry.listener.remove();
      entry.marker.setMap(null);
      markers.delete(key);
    }
  }, [groups, selectedId, fitTo]);

  // 5) Keep the selected local visible. A list selection (`focusRequest`) always centers the local
  //    and only zooms in when the map is too far out. A pin click keeps the old behaviour: on phones
  //    the card covers the lower part of the map so the pin is moved above it; on wider screens it
  //    only pans when the pin is off-screen. If the SDK was not ready yet this effect runs on mount.
  useEffect(() => {
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container || !selectedId) return;
    const selected = pointsRef.current.find((p) => p.id === selectedId);
    if (!selected) return;
    const position = { lat: selected.lat, lng: selected.lng };
    const narrow = container.clientWidth < NARROW_MAP_PX;

    if (focusRequest && focusRequest.id === selectedId && focusRequest.nonce !== handledFocusNonceRef.current) {
      handledFocusNonceRef.current = focusRequest.nonce;
      const current = Math.round(map.getZoom() ?? zoomRef.current);
      const target = resolveGastroMapFocusZoom(current);
      const center = narrow
        ? centerAbovePoint(position, target, container.clientHeight * CARD_COVER_OFFSET_RATIO)
        : position;
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      if (target !== current) {
        map.setZoom(target);
        map.setCenter(center);
      } else if (reduced) {
        map.setCenter(center);
      } else {
        map.panTo(center);
      }
      return;
    }

    if (narrow) {
      const z = Math.round(map.getZoom() ?? zoomRef.current);
      map.panTo(centerAbovePoint(position, z, container.clientHeight * CARD_COVER_OFFSET_RATIO));
      return;
    }
    if (!map.getBounds()?.contains(position)) map.panTo(position);
  }, [selectedId, focusRequest]);

  return (
    <div
      ref={containerRef}
      className="h-full w-full bg-neutral-900"
      role="region"
      aria-label="Mapa de locales gastronómicos"
    />
  );
}
