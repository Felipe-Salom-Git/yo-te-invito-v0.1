import { ContactDetailClient } from '@/components/marketing/contacts/ContactDetailClient';

export default async function MarketingContactPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ContactDetailClient contactId={id} />;
}
