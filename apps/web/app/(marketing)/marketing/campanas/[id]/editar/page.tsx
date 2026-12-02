import { CampaignEditorClient } from '@/components/marketing/editor/CampaignEditorClient';

export default async function MarketingCampaignEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CampaignEditorClient id={id} />;
}
