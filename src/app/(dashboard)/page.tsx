import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { defaultLandingPath } from '@/lib/mock-supabase';
import { dashboardSummary } from '@/modules/dashboard/queries';
import CampaignsDashboard from '@/components/CampaignsDashboard';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const user = await requireUser();
  if (!can(user.role, 'campaign.manage')) {
    redirect(defaultLandingPath(user.role) as any);
  }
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
