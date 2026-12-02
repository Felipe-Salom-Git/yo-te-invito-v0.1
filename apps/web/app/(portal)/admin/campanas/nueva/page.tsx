import { redirect } from 'next/navigation';

/**
 * M5.1-S5 (D-MKT-53) — The legacy campaign authoring screen was retired: ADMIN supervises, MARKETING creates campaigns from its own
 * portal. The route only redirects to the read-only history. The legacy API stays closed by its operator switch (D-MKT-41).
 */
export default function AdminLegacyNewCampaignRetiredPage() {
  redirect('/admin/campanas');
}
