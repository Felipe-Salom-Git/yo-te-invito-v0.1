import type { Metadata } from 'next';
import { SubscribeForm } from '@/components/subscriptions/SubscribeForm';

export const metadata: Metadata = {
  title: 'Suscribite a las novedades',
  robots: { index: false, follow: false },
};

export default function SubscribePage() {
  return <SubscribeForm />;
}
