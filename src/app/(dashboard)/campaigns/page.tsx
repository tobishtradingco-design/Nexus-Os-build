import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { atLeast } from '@/lib/rbac';
import { dashboardSummary } from '@/modules/dashboard/queries';
import CampaignsDashboard from '@/components/CampaignsDashboard';

export const dynamic = 'force-dynamic';

export default async function CampaignsPage() {
  const user = await requireUser();
  if (!atLeast(user.role, 'manager')) redirect('/supervisor');
  const summary = await dashboardSummary(user.agencyId);
  return (
    <CampaignsDashboard
      initialCampaigns={summary.campaigns}
      initialClients={summary.clients}
      kpis={summary.kpis}
      alerts={summary.alerts}
      locations={summary.locations}
    />
  );
}
