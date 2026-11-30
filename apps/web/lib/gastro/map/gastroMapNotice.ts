/**
 * V3.5-UX S4 — Copy of the "locals without a location" note (pure).
 * Aviso de locales sin ubicación: singular/plural y oculto cuando no hay nada que avisar.
 * The count itself comes from the API (`withoutCoordinates`); nothing is recomputed here.
 */
export type GastroMapNoticeInput = { withoutCoordinates: number; truncated: boolean };

export function formatGastroMapUnlocatedNotice(count: number): string | null {
  const n = Number.isFinite(count) ? Math.floor(count) : 0;
  if (n <= 0) return null;
  return n === 1
    ? '1 local todavía no tiene ubicación en el mapa.'
    : `${n} locales todavía no tienen ubicación en el mapa.`;
}

/** Sentences of the note, or `null` when there is nothing to say (the note is not rendered). */
export function buildGastroMapNotice(input: GastroMapNoticeInput): string[] | null {
  const lines = [
    formatGastroMapUnlocatedNotice(input.withoutCoordinates),
    input.truncated ? 'Se muestran los primeros resultados.' : null,
  ].filter((l): l is string => l != null);
  return lines.length > 0 ? lines : null;
}
