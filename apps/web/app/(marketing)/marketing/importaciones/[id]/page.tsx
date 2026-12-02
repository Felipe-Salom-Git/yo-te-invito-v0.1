import { ImportDetailClient } from '@/components/marketing/captation/ImportDetailClient';

export default async function MarketingImportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ImportDetailClient id={id} />;
}
