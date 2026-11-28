import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Mapa de locales gastronómicos',
  description: 'Descubrí en el mapa los restaurantes, bares y cafés de Yo Te Invito.',
  alternates: { canonical: '/gastronomicos/mapa' },
};

export default function GastroMapLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
