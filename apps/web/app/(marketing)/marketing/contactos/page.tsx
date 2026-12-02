import { Suspense } from 'react';
import { ContactsPageClient } from '@/components/marketing/contacts/ContactsPageClient';

export default function MarketingContactsPage() {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-bg-muted/40" aria-busy="true" />}>
      <ContactsPageClient />
    </Suspense>
  );
}
