'use client';

import {
  CATEGORY_LANDING_ERROR_MESSAGE,
  CATEGORY_LANDING_RETRY_LABEL,
} from '@/lib/categories/categoryLandingStatus';

/** Error block for category rails (never shown as "no content"). Bloque de error con reintento. */
export function CategoryLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-4 text-center sm:px-6">
      <p className="text-sm text-red-400">{CATEGORY_LANDING_ERROR_MESSAGE}</p>
      <button
        type="button"
        onClick={onRetry}
        className="min-h-[44px] rounded-full border border-white/20 px-5 text-sm font-semibold text-white hover:bg-white/10"
      >
        {CATEGORY_LANDING_RETRY_LABEL}
      </button>
    </div>
  );
}
