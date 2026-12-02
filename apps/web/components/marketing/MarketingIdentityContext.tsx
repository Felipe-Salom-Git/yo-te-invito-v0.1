'use client';

import { createContext, useContext } from 'react';
import type { MarketingMeResponse } from '@yo-te-invito/shared';

/** Server-verified identity, provided only after the gate confirmed access. / Identidad verificada por el servidor. */
const MarketingIdentityContext = createContext<MarketingMeResponse | null>(null);

export const MarketingIdentityProvider = MarketingIdentityContext.Provider;

export function useMarketingIdentity(): MarketingMeResponse {
  const identity = useContext(MarketingIdentityContext);
  if (!identity) {
    throw new Error('useMarketingIdentity must be used inside the Marketing portal gate');
  }
  return identity;
}

export function marketingDisplayName(identity: Pick<MarketingMeResponse, 'firstName' | 'lastName'>): string {
  return `${identity.firstName} ${identity.lastName}`.trim() || 'Cuenta interna';
}

export const MARKETING_ROLE_LABELS: Record<MarketingMeResponse['role'], string> = {
  MARKETING: 'Marketing · staff interno',
  ADMIN: 'Administrador',
};
