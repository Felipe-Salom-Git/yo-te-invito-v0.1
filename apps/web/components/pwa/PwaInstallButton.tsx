'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { shouldShowPwaInstallAction, type PwaInstallMode } from '@/lib/pwa/pwaInstall';
import { usePwaInstall } from '@/lib/pwa/usePwaInstall';

type PwaInstallButtonProps = {
  /** `pill` matches the public share action; `menuitem` fits the account menu. */
  appearance?: 'pill' | 'menuitem';
  className?: string;
  /** Only render when the browser prompt is available (menus that unmount on click). */
  nativeOnly?: boolean;
  onAction?: () => void;
};

const PILL_CLASS =
  'inline-flex min-h-[40px] items-center gap-2 rounded-full border border-border bg-bg-muted/60 px-4 py-2 text-sm font-medium text-text transition-colors hover:border-accent/60 hover:text-accent focus:outline-none focus:ring-2 focus:ring-accent/60 disabled:opacity-50';

const MENUITEM_CLASS =
  'block w-full px-3 py-2.5 text-left text-sm text-text transition-colors hover:bg-bg-muted focus:bg-bg-muted focus:outline-none';

function InstallIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
      <path d="M12 3v12m0 0l-4-4m4 4l4-4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5 17v2a2 2 0 002 2h10a2 2 0 002-2v-2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * "Instalar Yo Te Invito": native prompt on Chromium, "Agregar a inicio" steps on iOS,
 * "abrí en el navegador" hint inside in-app browsers. Hidden when installed or not installable.
 * Nunca abre nada por sí solo: solo responde al clic.
 */
export function PwaInstallButton({
  appearance = 'pill',
  className = '',
  nativeOnly = false,
  onAction,
}: PwaInstallButtonProps) {
  const { mode, promptInstall } = usePwaInstall();
  const [helpMode, setHelpMode] = useState<PwaInstallMode | null>(null);
  const [busy, setBusy] = useState(false);

  if (nativeOnly && mode !== 'native') return null;
  if (!shouldShowPwaInstallAction(mode) && helpMode === null) return null;

  const onClick = async () => {
    onAction?.();
    if (mode !== 'native') {
      setHelpMode(mode);
      return;
    }
    setBusy(true);
    try {
      await promptInstall();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {shouldShowPwaInstallAction(mode) ? (
        <button
          type="button"
          onClick={() => void onClick()}
          disabled={busy}
          role={appearance === 'menuitem' ? 'menuitem' : undefined}
          className={`${appearance === 'menuitem' ? MENUITEM_CLASS : PILL_CLASS} ${className}`.trim()}
        >
          {appearance === 'pill' ? <InstallIcon /> : null}
          <span>Instalar Yo Te Invito</span>
        </button>
      ) : null}
      <PwaInstallHelpModal mode={helpMode} onClose={() => setHelpMode(null)} />
    </>
  );
}

function PwaInstallHelpModal({ mode, onClose }: { mode: PwaInstallMode | null; onClose: () => void }) {
  const isInApp = mode === 'in-app';
  return (
    <Modal
      isOpen={mode === 'ios-manual' || isInApp}
      onClose={onClose}
      title="Instalar Yo Te Invito"
      footer={
        <Button type="button" variant="secondary" size="sm" onClick={onClose}>
          Entendido
        </Button>
      }
    >
      {isInApp ? (
        <div className="space-y-2 text-sm text-text-muted">
          <p>Este navegador integrado no permite instalar apps.</p>
          <p>
            Abrí <span className="font-medium text-text">yoteinvito.club</span> en Safari o Chrome (menú ⋯ →
            «Abrir en el navegador») y tocá «Instalar Yo Te Invito».
          </p>
        </div>
      ) : (
        <ol className="list-decimal space-y-2 pl-5 text-sm text-text-muted">
          <li>
            Abrí esta página en <span className="font-medium text-text">Safari</span>.
          </li>
          <li>
            Tocá el botón <span className="font-medium text-text">Compartir</span> (el cuadrado con la flecha hacia
            arriba).
          </li>
          <li>
            Elegí <span className="font-medium text-text">«Agregar a inicio»</span> y confirmá con «Agregar».
          </li>
        </ol>
      )}
    </Modal>
  );
}
