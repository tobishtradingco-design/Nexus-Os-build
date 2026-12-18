import { requireUser } from '@/lib/auth';
import { assignedCampaignIds } from '@/lib/scope';
import { todaysShifts } from '@/modules/dashboard/queries';
import AutoRefresh from '@/components/AutoRefresh';
import SupervisorClient from '@/components/SupervisorClient';

export const dynamic = 'force-dynamic';

export default async function Today() {
  const user = await requireUser();
  const allowedCampaigns = await assignedCampaignIds(user);
  const shifts = await todaysShifts(user.agencyId, allowedCampaigns);

  return (
    <>
      <AutoRefresh seconds={20} />
      <SupervisorClient
        shifts={shifts}
        assignedCampaignCount={allowedCampaigns ? allowedCampaigns.length : null}
        isScopedSupervisor={allowedCampaigns !== null}
        initialSyncedAt={new Date().toISOString()}
      />
    </>
  );
}
