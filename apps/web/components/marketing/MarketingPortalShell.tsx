'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Role } from '@yo-te-invito/shared';
import { PORTAL_BODY_CLASS } from '@/lib/navigation/portalLayoutClasses';
import { navFocusRing } from '@/lib/navigation/navA11yClasses';
import { MARKETING_LOGOUT_HREF } from '@/lib/marketing/marketingNavConfig';
import { MarketingNavList } from './MarketingNavList';
import {
  MARKETING_ROLE_LABELS,
  marketingDisplayName,
  useMarketingIdentity,
} from './MarketingIdentityContext';

const headerLinkClass = `inline-flex items-center rounded border border-border bg-bg-muted px-3 py-1.5 text-sm text-text transition-colors hover:bg-border ${navFocusRing}`;

/**
 * Chrome of the internal Marketing portal: identity header, desktop sidebar, mobile panel.
 * Only staff tools are offered; ADMIN additionally gets a way back to its own portal.
 * Solo se ofrecen herramientas de staff; ADMIN además puede volver a su portal.
 */
export function MarketingPortalShell({ children }: { children: React.ReactNode }) {
  const identity = useMarketingIdentity();
  const [mobileOpen, setMobileOpen] = useState(false);

  // Escape closes the mobile panel (keyboard users).
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen]);
  const isAdmin = identity.role === Role.ADMIN;
  // ADMIN keeps the standard sign-out; internal staff returns to its own sign-in.
  const logoutHref = isAdmin ? '/logout' : MARKETING_LOGOUT_HREF;

  return (
    <div className={PORTAL_BODY_CLASS}>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-bg-muted/40 p-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-text-muted">Portal Marketing</p>
          <p className="truncate text-sm font-semibold text-text">{marketingDisplayName(identity)}</p>
          <p className="text-xs text-text-muted">{MARKETING_ROLE_LABELS[identity.role]}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {isAdmin ? (
            <Link href="/admin" className={headerLinkClass}>
              ← Volver a Administración
            </Link>
          ) : null}
          <Link href={logoutHref} className={headerLinkClass}>
            Cerrar sesión
          </Link>
          <button
            type="button"
            className={`${headerLinkClass} md:hidden`}
            aria-expanded={mobileOpen}
            aria-controls="marketing-mobile-nav"
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? 'Cerrar menú' : 'Menú'}
          </button>
        </div>
      </header>

      {mobileOpen ? (
        <nav
          id="marketing-mobile-nav"
          aria-label="Menú de Marketing"
          className="mb-4 rounded-xl border border-border bg-bg p-3 md:hidden"
        >
          <MarketingNavList onNavigate={() => setMobileOpen(false)} />
        </nav>
      ) : null}

      <div className="flex min-h-0 flex-1 flex-col md:flex-row md:gap-6">
        <aside className="hidden md:block md:w-60 md:shrink-0 md:border-r md:border-border md:pr-4">
          <nav className="sticky top-20 py-2" aria-label="Menú de Marketing">
            <MarketingNavList />
          </nav>
        </aside>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
