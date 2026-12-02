'use client';

import { MarketingPortalGate } from '@/components/marketing/MarketingPortalGate';

/**
 * Independent Marketing portal (outside `(portal)` so the generic consumer login redirect never applies).
 * Access is verified by the server through `MarketingPortalGate` (`GET /marketing/me`).
 */
export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return <MarketingPortalGate>{children}</MarketingPortalGate>;
}
