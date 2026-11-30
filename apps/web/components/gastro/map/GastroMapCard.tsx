'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { RatingBadge } from '@/components/home/RatingBadge';
import { GASTRO_MAP_PIN_SRC } from '@/lib/gastro/map/gastroMapPin';
import {
  formatGastroMapDiscountLabel,
  type GastroMapCardModel,
} from '@/lib/gastro/map/gastroMapCard';

const CHIP = 'rounded-md border border-white/15 bg-white/[0.06] px-2 py-0.5 text-[11px] text-white/80';

/**
 * Cover of the local (canonical `bannerUrl`) shared by the list rows and the selected card.
 * Falls back to the brand-pin placeholder when there is no cover or it fails to load.
 * Portada compartida por listado y tarjeta; placeholder si falta o no carga.
 */
export function GastroMapCardImage({ model, className }: { model: GastroMapCardModel; className: string }) {
  // Remember WHICH url failed, so a different cover (after a refetch) gets a fresh attempt.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showCover = Boolean(model.imageUrl) && failedUrl !== model.imageUrl;
  return showCover ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={model.imageUrl as string}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailedUrl(model.imageUrl)}
      className={`${className} object-cover`}
    />
  ) : (
    <div className={`${className} flex items-center justify-center bg-black/40`}>
      {/* Real brand pin as placeholder, never an emoji. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={GASTRO_MAP_PIN_SRC} alt="" className="h-1/2 w-auto opacity-60" draggable={false} />
    </div>
  );
}

/** Rating + subcategories + tags + discount, laid out on the full card width. */
export function GastroMapCardChips({ model }: { model: GastroMapCardModel }) {
  return (
    <>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {model.rating ? <RatingBadge ratingAvg={model.rating.avg} ratingCount={model.rating.count} /> : null}
        {model.subcategories.visible.map((name) => (
          <span key={name} className={CHIP}>
            {name}
          </span>
        ))}
        {model.subcategories.hiddenCount > 0 ? (
          <span className={CHIP}>+{model.subcategories.hiddenCount}</span>
        ) : null}
        {model.tags.map((name) => (
          <span key={`tag-${name}`} className={`hidden sm:inline-flex ${CHIP}`}>
            {name}
          </span>
        ))}
        {model.discount ? (
          <span className="rounded-md border border-accent/40 bg-accent/15 px-2 py-0.5 text-[11px] font-semibold text-accent">
            {formatGastroMapDiscountLabel(model.discount)}
          </span>
        ) : null}
      </div>
    </>
  );
}

export type GastroMapCardProps = {
  model: GastroMapCardModel;
  onClose: () => void;
};

/**
 * V3.4-E2 — Card of the selected local. Exactly one is mounted at a time (the page keeps one
 * selection), so selecting another pin replaces it instead of stacking popups.
 * Tarjeta del local seleccionado: una sola a la vez, se reemplaza al elegir otro pin.
 */
export function GastroMapCard({ model, onClose }: GastroMapCardProps) {
  const ref = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Move focus into the card so keyboard users reach "Ver local" / "Cerrar" right away.
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, [model.id]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCloseRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <article
      ref={ref}
      tabIndex={-1}
      aria-label={`Local seleccionado: ${model.name}`}
      className="relative max-h-full overflow-y-auto rounded-2xl border border-white/15 bg-neutral-950/95 p-3 shadow-2xl backdrop-blur focus:outline-none"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Cerrar tarjeta del local"
        className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-full text-xl text-white/80 hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
      >
        <span aria-hidden>×</span>
      </button>
      <div className="flex gap-3 pr-9">
        <GastroMapCardImage model={model} className="h-14 w-14 shrink-0 rounded-xl sm:h-24 sm:w-24" />
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-base font-semibold leading-snug text-white">{model.name}</p>
          {model.locationLine ? (
            <p className="mt-0.5 line-clamp-1 text-xs text-white/65 sm:line-clamp-2">{model.locationLine}</p>
          ) : null}
        </div>
      </div>
      <GastroMapCardChips model={model} />
      <Link
        href={model.href}
        className="mt-3 flex min-h-[44px] w-full items-center justify-center rounded-lg bg-accent px-5 py-2 text-sm font-semibold text-bg transition-colors hover:bg-accent-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 focus-visible:ring-offset-2 focus-visible:ring-offset-black"
      >
        Ver local
      </Link>
    </article>
  );
}
