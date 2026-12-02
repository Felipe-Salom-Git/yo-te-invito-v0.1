import type { Metadata } from 'next';
import { ConfirmSubscription } from '@/components/subscriptions/ConfirmSubscription';

/** The link of the confirmation e-mail carries a secret in the URL fragment: no referrer, never indexed. */
export const metadata: Metadata = {
  title: 'Confirmá tu suscripción',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default function ConfirmSubscriptionPage() {
  return <ConfirmSubscription />;
}
