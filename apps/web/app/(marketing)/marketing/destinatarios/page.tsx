import { Suspense } from 'react';
import { RecipientsPageClient } from '@/components/marketing/segments/RecipientsPageClient';

export default function MarketingRecipientsPage() {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-bg-muted/40" aria-busy="true" />}>
      <RecipientsPageClient />
    </Suspense>
  );
}
