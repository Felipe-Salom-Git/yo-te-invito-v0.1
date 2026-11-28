'use client';

import { CategoryComingSoonScreen } from '@/components/categories/CategoryComingSoonScreen';
import { GastroMapView } from '@/components/gastro/map/GastroMapView';
import { CATEGORY_LANDING_META } from '@/lib/categories/categoryLandingConfig';
import { canAccessPublicCategory, isCategoryComingSoon } from '@/lib/categories/categoryAvailability';
import { useRole } from '@/hooks/useRole';

/**
 * V3.4-E2 — Public gastro map. Follows the same availability gate as `/categoria/gastro`
 * (Gastronomía is "coming soon" for the public until the operator opens it).
 */
export default function GastroMapPage() {
  const { role, status } = useRole();

  if (status === 'loading') {
    return <div className="min-h-screen bg-black" />;
  }

  if (isCategoryComingSoon('gastro') && !canAccessPublicCategory('gastro', role)) {
    return <CategoryComingSoonScreen categoryLabel={CATEGORY_LANDING_META.gastro.title} />;
  }

  return <GastroMapView />;
}
