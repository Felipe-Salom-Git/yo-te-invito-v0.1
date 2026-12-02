'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  MARKETING_NAV_GROUPS,
  MARKETING_SOON_LABEL,
  isMarketingNavItemActive,
} from '@/lib/marketing/marketingNavConfig';
import { navFocusRing } from '@/lib/navigation/navA11yClasses';

/**
 * Grouped navigation shared by the desktop sidebar and the mobile panel.
 * Unavailable sections are disabled («Próximamente»): they render no link, so they cannot be opened.
 */
export function MarketingNavList({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();

  return (
    <div className="space-y-5">
      {MARKETING_NAV_GROUPS.map((group) => (
        <div key={group.id}>
          <p className="mb-1 px-3 text-xs font-semibold uppercase tracking-wide text-text-muted">
            {group.label}
          </p>
          <ul className="space-y-1">
            {group.items.map((item) => {
              if (item.soon || !item.href) {
                return (
                  <li key={item.id}>
                    <span
                      aria-disabled="true"
                      className="flex cursor-not-allowed items-center justify-between gap-2 rounded px-3 py-2 text-sm text-text-muted/70"
                    >
                      <span className="truncate">{item.label}</span>
                      <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[0.65rem] uppercase tracking-wide">
                        {MARKETING_SOON_LABEL}
                      </span>
                    </span>
                  </li>
                );
              }
              const active = isMarketingNavItemActive(pathname, item);
              return (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={`block rounded px-3 py-2 text-sm transition-colors ${navFocusRing} ${
                      active ? 'bg-accent text-bg' : 'text-text-muted hover:bg-bg-muted hover:text-text'
                    }`}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
