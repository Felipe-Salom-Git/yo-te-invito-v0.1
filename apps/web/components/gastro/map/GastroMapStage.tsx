'use client';

import type { GastroMapPoint } from '@yo-te-invito/shared';
import { getGoogleMapsApiKey, useGoogleMaps } from '@/components/location/useGoogleMaps';
import { GastroMapCanvas, type GastroMapCanvasProps } from './GastroMapCanvas';

export type GastroMapStageProps = Omit<GastroMapCanvasProps, 'points'> & {
  points: GastroMapPoint[];
};

export type GastroMapUnavailableReason = 'missing-key' | 'load-error';

export function resolveGastroMapUnavailableReason(input: {
  hasApiKey: boolean;
  loadError: string | null;
}): GastroMapUnavailableReason | null {
  if (!input.hasApiKey) return 'missing-key';
  if (input.loadError) return 'load-error';
  return null;
}

/**
 * V3.4-E2 — Loads the shared Google Maps SDK (lazily: this component only mounts once the page
 * has locals to draw) and renders the canvas, or a clear fallback when Google is unavailable.
 * Carga el SDK compartido (solo al montarse) y muestra el mapa o un estado claro si no está disponible.
 */
export function GastroMapStage(props: GastroMapStageProps) {
  const { ready, error } = useGoogleMaps();
  const reason = resolveGastroMapUnavailableReason({
    hasApiKey: Boolean(getGoogleMapsApiKey()),
    loadError: error,
  });

  if (reason) {
    return (
      <div
        role="alert"
        className="flex h-full w-full flex-col items-center justify-center gap-2 bg-neutral-900 px-6 text-center"
      >
        <p className="text-sm font-semibold text-white">El mapa no está disponible por ahora</p>
        <p className="max-w-sm text-xs text-white/60">
          {reason === 'missing-key'
            ? 'La conexión con Google Maps no está configurada.'
            : 'No pudimos cargar Google Maps. Revisá tu conexión e intentá de nuevo más tarde.'}{' '}
          Podés seguir explorando los locales desde el listado.
        </p>
      </div>
    );
  }

  if (!ready) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex h-full w-full animate-pulse items-center justify-center bg-neutral-900"
      >
        <p className="text-sm text-white/60">Cargando mapa…</p>
      </div>
    );
  }

  return <GastroMapCanvas {...props} />;
}
