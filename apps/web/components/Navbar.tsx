'use client';

import Link from 'next/link';
import { Logo } from './brand/Logo';
import { NavbarUserMenu } from './NavbarUserMenu';
import { NavbarCartButton } from './navbar/NavbarCartButton';
import { NavbarHomeButton } from './navbar/NavbarHomeButton';
import { NavbarPublicLinks } from './navbar/NavbarPublicLinks';
import { NavbarMobileNav } from './navigation/NavbarMobileNav';
import { PUBLIC_NAV_LOGO_HREF } from '@/lib/navigation/publicNavConfig';
import { navFocusRing } from '@/lib/navigation/navA11yClasses';
import { useRole } from '@/hooks/useRole';
import { getNavbarChrome } from '@/lib/marketing/staffChrome';

export function Navbar() {
  const { role } = useRole();
  // Internal staff (MARKETING) only sees its own tools: no cart, public discovery or other portals (D-MKT-8).
  const chrome = getNavbarChrome(role);
  return (
    <nav
      className="sticky top-0 z-40 overflow-x-clip overflow-y-visible border-b border-border bg-gradient-to-b from-black/80 via-black/60 to-transparent backdrop-blur-md"
      role="navigation"
      aria-label="Menú principal"
    >
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 overflow-x-clip px-3 sm:h-16 sm:px-4 md:h-[4.5rem]">
        <div className="flex min-w-0 flex-1 items-center gap-2 md:gap-3">
          <Link
            href={chrome.logoHref ?? PUBLIC_NAV_LOGO_HREF}
            className={`flex min-w-0 shrink items-center text-text transition-colors hover:text-accent [&_img]:h-9 [&_img]:w-auto sm:[&_img]:h-11 md:[&_img]:h-12 ${navFocusRing} rounded`}
            aria-label={chrome.logoHref ? 'Portal Marketing' : 'Elegir categoría'}
          >
            <span className="md:hidden">
              <Logo variant="navbar" priority showText={false} />
            </span>
            <span className="hidden md:inline-flex">
              <Logo variant="navbar" priority showText />
            </span>
          </Link>
          {chrome.showPublicLinks ? <NavbarHomeButton /> : null}
          {chrome.showPublicLinks ? <NavbarPublicLinks /> : null}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {chrome.showCart ? <NavbarCartButton /> : null}
          {chrome.showMobilePublicNav ? <NavbarMobileNav /> : null}
          <div className={chrome.showMobilePublicNav ? 'hidden md:flex md:items-center' : 'flex items-center'}>
            <NavbarUserMenu />
          </div>
        </div>
      </div>
    </nav>
  );
}
