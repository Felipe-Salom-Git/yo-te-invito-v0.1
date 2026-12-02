import { TemplateEditorClient } from '@/components/marketing/templates/TemplateEditorClient';

export default async function MarketingEditTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <TemplateEditorClient id={id} />;
}
