import { CampaignDetailClient } from '@/components/marketing/campaigns/CampaignDetailClient';

export default async function MarketingCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CampaignDetailClient id={id} />;
}
