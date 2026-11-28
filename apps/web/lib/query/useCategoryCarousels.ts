'use client';

import { useMemo } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import type { CategoryGatewayId } from '@/lib/home/categoryGatewayConfig';
import {
  CATEGORY_CAROUSEL_LIMIT,
  EVENT_UPCOMING_SECTION,
  TOP_RATED_SECTION,
  featuredSortForCategory,
  getFeaturedSectionMeta,
  getRecentSectionMeta,
  sortRecentItems,
} from '@/lib/categories/category-carousel.logic';
import { getCategoryExploreHref } from '@/lib/categories/categoryLandingConfig';
import { shouldRenderSubcategoryRail } from '@/lib/categories/subcategoryRailThreshold';
import { resolveCategoryLandingStatus } from '@/lib/categories/categoryLandingStatus';
import { RECOMMENDED_LIST_MIN_VALID_REVIEWS } from '@yo-te-invito/shared';
import type { CategoryCarouselSection } from '@/lib/categories/category-page.types';
import type {
  EventSummary,
  PublicSubcategorySummary,
  Repositories,
} from '@/repositories/interfaces';
import { useRepositories } from '@/repositories/context';
import { useTenant } from '@/hooks/useTenant';
import { isGastroDiscountsSubcategory } from '@/lib/gastro/discountsSubcategory';
import { useCategorySubcategories } from '@/lib/query/useCategorySubcategories';
import { useGastroPublishedDiscounts } from '@/lib/query/useGastroPublishedDiscounts';
import { categoryLandingKeys } from './keys';

const TENANT_FALLBACK = 'tenant-demo';

async function fetchCategoryList(
  repos: Repositories,
  tenantId: string,
  category: CategoryGatewayId,
  opts: {
    sort?: 'recent' | 'featured_rating' | 'featured_event' | 'recommended' | 'top_rated' | 'upcoming' | 'dateAsc';
    minValidReviews?: number;
    subcategorySlug?: string;
    limit?: number;
    hasTicketing?: boolean;
    excludeGeneralPublications?: boolean;
    dateFrom?: string;
    dateTo?: string;
  },
): Promise<EventSummary[]> {
  const res = await repos.events.list({
    tenantId,
    category,
    subcategorySlug: opts.subcategorySlug,
    sort: opts.sort,
    minValidReviews: opts.minValidReviews,
    limit: opts.limit ?? CATEGORY_CAROUSEL_LIMIT,
    page: 1,
    hasTicketing: opts.hasTicketing,
    excludeGeneralPublications: opts.excludeGeneralPublications,
    dateFrom: opts.dateFrom,
    dateTo: opts.dateTo,
  });
  return res.data;
}

function findActiveSubcategory(
  subcategories: PublicSubcategorySummary[],
  slugOrId: string | null | undefined,
): PublicSubcategorySummary | undefined {
  const s = slugOrId?.trim();
  if (!s) return undefined;
  return subcategories.find((x) => x.slug === s || x.id === s);
}

export function useCategoryCarousels(
  category: CategoryGatewayId,
  subcategorySlug?: string | null,
) {
  const repos = useRepositories();
  const { tenantId } = useTenant();
  const t = tenantId || TENANT_FALLBACK;
  const slug = subcategorySlug?.trim() || undefined;

  const { subcategories, isLoading: subcategoriesLoading } = useCategorySubcategories(category);

  const discountsSubcategoryMode =
    category === 'gastro' && isGastroDiscountsSubcategory(slug);

  const activeSubcategory = useMemo(
    () => findActiveSubcategory(subcategories, slug),
    [subcategories, slug],
  );

  const filterMode = !!activeSubcategory;

  const discountsQuery = useGastroPublishedDiscounts(
    undefined,
    category === 'gastro',
  );

  const filteredQuery = useQuery({
    queryKey: categoryLandingKeys.carousel(t, category, 'filtered', slug ?? ''),
    queryFn: () =>
      fetchCategoryList(repos, t, category, {
        subcategorySlug: slug,
        sort: category === 'event' ? 'upcoming' : 'recent',
      }),
    enabled: !!t && filterMode && !!slug,
  });

  const recommendedQuery = useQuery({
    queryKey: categoryLandingKeys.carousel(t, category, 'recommended', ''),
    queryFn: async () => {
      if (category === 'event') {
        return fetchCategoryList(repos, t, category, {
          sort: 'featured_event',
          hasTicketing: true,
          excludeGeneralPublications: true,
        });
      }
      const items = await fetchCategoryList(repos, t, category, {
        sort: 'recommended',
        minValidReviews: RECOMMENDED_LIST_MIN_VALID_REVIEWS,
      });
      if (items.length > 0) return items;
      return fetchCategoryList(repos, t, category, {
        sort: featuredSortForCategory(category),
      });
    },
    enabled: !!t && !filterMode,
  });

  const topRatedQuery = useQuery({
    queryKey: categoryLandingKeys.carousel(t, category, 'top-rated', ''),
    queryFn: () =>
      fetchCategoryList(repos, t, category, {
        sort: 'top_rated',
        minValidReviews: RECOMMENDED_LIST_MIN_VALID_REVIEWS,
      }),
    enabled: !!t && !filterMode && category !== 'event',
  });

  const upcomingQuery = useQuery({
    queryKey: categoryLandingKeys.carousel(t, category, 'upcoming', ''),
    queryFn: () =>
      fetchCategoryList(repos, t, category, {
        sort: 'upcoming',
        hasTicketing: true,
        excludeGeneralPublications: true,
      }),
    enabled: !!t && !filterMode && category === 'event',
  });

  const recentQuery = useQuery({
    queryKey: categoryLandingKeys.carousel(t, category, 'recent', ''),
    queryFn: async () => {
      const items = await fetchCategoryList(repos, t, category, { sort: 'recent' });
      return sortRecentItems(items);
    },
    enabled: !!t && !filterMode,
  });

  const subcategoryRailQueries = useQueries({
    queries: subcategories.map((sub) => ({
      queryKey: categoryLandingKeys.carousel(t, category, 'subcategory-rail', sub.slug),
      queryFn: () =>
        fetchCategoryList(repos, t, category, {
          subcategorySlug: sub.slug,
          sort: category === 'event' ? 'upcoming' : 'recent',
        }),
      enabled: !!t && !filterMode && !discountsSubcategoryMode && subcategories.length > 0,
    })),
  });

  const sections: CategoryCarouselSection[] = useMemo(() => {
    if (filterMode && activeSubcategory && discountsSubcategoryMode) {
      return [];
    }

    const exploreSeeMore = (subcategoryId?: string) =>
      getCategoryExploreHref(category, subcategoryId ? { subcategoryId } : undefined);

    // The ≥5 threshold only gates the extra per-subcategory rails of the landing; a subcategory the
    // visitor picked shows every eligible item. El umbral no aplica a la subcategoría elegida.
    if (filterMode && activeSubcategory) {
      const items = filteredQuery.data ?? [];
      if (!filteredQuery.isLoading && items.length === 0) return [];
      return [
        {
          id: `subcategory-${activeSubcategory.id}`,
          title: activeSubcategory.name,
          subtitle: activeSubcategory.description ?? undefined,
          items,
          isLoading: filteredQuery.isLoading,
          seeMoreHref: exploreSeeMore(activeSubcategory.id),
          seeMoreLabel: 'Ver más',
        },
      ];
    }

    const out: CategoryCarouselSection[] = [];
    const featuredMeta = getFeaturedSectionMeta(category);
    const recentMeta = getRecentSectionMeta(category);

    const recommendedItems = recommendedQuery.data ?? [];
    if (recommendedQuery.isLoading || recommendedItems.length > 0) {
      out.push({
        id: 'recommended',
        title: featuredMeta.title,
        subtitle: featuredMeta.subtitle,
        items: recommendedItems,
        isLoading: recommendedQuery.isLoading,
        seeMoreHref: exploreSeeMore(),
        seeMoreLabel: 'Ver más',
      });
    }

    if (category === 'event') {
      const upcomingItems = upcomingQuery.data ?? [];
      if (upcomingQuery.isLoading || upcomingItems.length > 0) {
        out.push({
          id: 'upcoming',
          title: EVENT_UPCOMING_SECTION.title,
          subtitle: EVENT_UPCOMING_SECTION.subtitle,
          items: upcomingItems,
          isLoading: upcomingQuery.isLoading,
          seeMoreHref: exploreSeeMore(),
          seeMoreLabel: 'Ver más',
        });
      }
    }

    if (category !== 'event') {
      const topRatedItems = topRatedQuery.data ?? [];
      if (topRatedQuery.isLoading || topRatedItems.length > 0) {
        out.push({
          id: 'top-rated',
          title: TOP_RATED_SECTION.title,
          subtitle: TOP_RATED_SECTION.subtitle,
          items: topRatedItems,
          isLoading: topRatedQuery.isLoading,
          seeMoreHref: exploreSeeMore(),
          seeMoreLabel: 'Ver más',
        });
      }
    }

    const recentItems = recentQuery.data ?? [];
    if (recentQuery.isLoading || recentItems.length > 0) {
      out.push({
        id: 'recent',
        title: recentMeta.title,
        subtitle: recentMeta.subtitle,
        items: recentItems,
        isLoading: recentQuery.isLoading,
        seeMoreHref: exploreSeeMore(),
        seeMoreLabel: 'Ver más',
      });
    }

    if (!filterMode && !discountsSubcategoryMode) {
      subcategories.forEach((sub, idx) => {
        const query = subcategoryRailQueries[idx];
        if (!query) return;
        const items = query.data ?? [];
        if (!query.isLoading && !shouldRenderSubcategoryRail(items.length)) return;
        if (!query.isLoading && items.length === 0) return;
        out.push({
          id: `subcategory-${sub.id}`,
          title: sub.name,
          subtitle: sub.description ?? undefined,
          items,
          isLoading: query.isLoading,
          seeMoreHref: exploreSeeMore(sub.id),
          seeMoreLabel: 'Ver más',
        });
      });
    }

    return out;
  }, [
    filterMode,
    activeSubcategory,
    discountsSubcategoryMode,
    subcategories,
    subcategoryRailQueries,
    filteredQuery.data,
    filteredQuery.isLoading,
    recommendedQuery.data,
    recommendedQuery.isLoading,
    topRatedQuery.data,
    topRatedQuery.isLoading,
    recentQuery.data,
    recentQuery.isLoading,
    upcomingQuery.data,
    upcomingQuery.isLoading,
    category,
  ]);

  const isLoading =
    subcategoriesLoading ||
    (discountsSubcategoryMode
      ? discountsQuery.isLoading
      : filterMode
        ? filteredQuery.isLoading
        : recommendedQuery.isLoading ||
          topRatedQuery.isLoading ||
          recentQuery.isLoading ||
          upcomingQuery.isLoading ||
          subcategoryRailQueries.some((q) => q.isLoading));

  const visibleSections = sections.filter((s) => s.isLoading || s.items.length > 0);
  const publishedDiscounts = discountsQuery.data?.data ?? [];

  const railQueries = [
    filteredQuery,
    recommendedQuery,
    topRatedQuery,
    upcomingQuery,
    recentQuery,
    ...subcategoryRailQueries,
  ];
  const failedRailQueries = railQueries.filter((q) => q.isError);
  const status = resolveCategoryLandingStatus({
    visibleSectionCount: visibleSections.length,
    isLoading,
    hasError: failedRailQueries.length > 0,
    hasOtherContent: discountsQuery.isLoading || publishedDiscounts.length > 0,
  });
  const retryFailedContent = () => {
    [...failedRailQueries, ...(discountsQuery.isError ? [discountsQuery] : [])].forEach(
      (q) => void q.refetch(),
    );
  };

  return {
    sections: visibleSections,
    isLoading,
    isEmpty: status === 'empty',
    isError: status === 'error',
    retryFailedContent,
    filterMode,
    activeSubcategory,
    subcategories,
    subcategoriesLoading,
    discountsSubcategoryMode,
    publishedDiscounts,
    publishedDiscountsLoading: discountsQuery.isLoading,
  };
}
