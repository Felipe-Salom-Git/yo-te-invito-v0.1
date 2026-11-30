import { buildGastroMapNotice, type GastroMapNoticeInput } from '@/lib/gastro/map/gastroMapNotice';

/**
 * V3.5-UX S4 — Note about locals without a location. A regular grid item (never
 * overlaid), so it can't overlap the filters or the map controls in any layout.
 * Aviso integrado en el flujo del layout; no se renderiza si no hay nada que avisar.
 */
export function GastroMapNotice(props: GastroMapNoticeInput & { className?: string }) {
  const lines = buildGastroMapNotice(props);
  if (!lines) return null;
  return (
    <p
      data-testid="gastro-map-notice"
      className={`min-w-0 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs leading-snug text-white/60 ${props.className ?? ''}`}
    >
      {lines.join(' ')}
    </p>
  );
}
