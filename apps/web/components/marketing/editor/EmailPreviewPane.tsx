'use client';

import { useState } from 'react';
import type { CampaignPreviewBody } from '@yo-te-invito/shared';
import { Button } from '@/components';
import { getErrorMessage } from '@/lib/errors';
import { PREVIEW_REFERRER_POLICY, PREVIEW_SANDBOX, PREVIEW_WIDTHS, isolatePreviewHtml } from '@/lib/marketing/previewFrame';
import { useCampaignPreview } from '@/lib/query/marketing-campaigns';

const WARNING_LABELS: Record<string, string> = {
  URL_HOST_NOT_ALLOWED: 'Hay un enlace o imagen de un sitio que no está autorizado: el servidor no te dejará confirmar la campaña.',
};
const warningLabel = (w: string) => (w.startsWith('PUBLICATION_UNAVAILABLE') ? 'Una publicación ya no está disponible: se muestra como marcador y no se podrá confirmar.' : WARNING_LABELS[w] ?? w);

/**
 * Preview of the e-mail EXACTLY as the server renders it (single renderer; there is no client-side copy). It uses a sample greeting,
 * never a real contact. The frame is isolated: no scripts, no session access, no outside requests but https images, no navigation.
 * Vista previa fiel del servidor, en un iframe aislado. Se actualiza a pedido (el endpoint tiene límite de frecuencia).
 */
export function EmailPreviewPane({ buildBody, disabledReason }: { buildBody: (viewport: 'desktop' | 'mobile') => CampaignPreviewBody; disabledReason?: string }) {
  const preview = useCampaignPreview();
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const run = (v: 'desktop' | 'mobile') => preview.mutate(buildBody(v));
  const data = preview.data;

  return (
    <section className="space-y-3" aria-label="Vista previa del email">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => run(viewport)} disabled={preview.isPending || Boolean(disabledReason)}>
          {preview.isPending ? 'Generando…' : data ? 'Actualizar vista previa' : 'Generar vista previa'}
        </Button>
        <div className="inline-flex overflow-hidden rounded border border-border" role="group" aria-label="Tamaño de la vista previa">
          {(['desktop', 'mobile'] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={viewport === v}
              onClick={() => {
                setViewport(v);
                if (data) run(v);
              }}
              className={`px-3 py-1.5 text-sm ${viewport === v ? 'bg-bg-muted text-text' : 'text-text-muted hover:bg-bg-muted/60'}`}
            >
              {v === 'desktop' ? 'Escritorio' : 'Móvil'}
            </button>
          ))}
        </div>
      </div>
      {disabledReason ? <p className="text-sm text-text-muted">{disabledReason}</p> : null}
      <p className="text-xs text-text-muted">Ejemplo con el saludo «Nombre» y un enlace de baja de muestra. No se envía nada ni se usan datos de personas reales.</p>
      {preview.isError ? <p className="text-sm text-red-300" role="alert">{getErrorMessage(preview.error)}</p> : null}
      {data?.warnings.length ? (
        <ul className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-200" role="status">
          {data.warnings.map((w) => <li key={w}>{warningLabel(w)}</li>)}
        </ul>
      ) : null}
      {data ? (
        <div className="overflow-x-auto rounded-xl border border-border bg-white/5 p-2">
          <iframe
            title={`Vista previa (${data.viewport === 'mobile' ? 'móvil' : 'escritorio'}): ${data.subject}`}
            sandbox={PREVIEW_SANDBOX}
            referrerPolicy={PREVIEW_REFERRER_POLICY}
            srcDoc={isolatePreviewHtml(data.html)}
            className="mx-auto h-[640px] max-w-full rounded bg-white"
            style={{ width: PREVIEW_WIDTHS[data.viewport] }}
          />
        </div>
      ) : null}
    </section>
  );
}
