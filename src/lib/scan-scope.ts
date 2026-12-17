import { createServiceClient } from '@/lib/db.server';
import { canScanCampaign } from '@/modules/access/scan';

export async function supervisorCanScan(campaignId: string, userId: string, role: string): Promise<boolean> {
  if (role !== 'supervisor') return canScanCampaign({ role, assignedToCampaign: true, campaignHasSupervisors: true });
  const db = createServiceClient();
  const [{ data: mine }, { count }] = await Promise.all([
    db.from('campaign_supervisors').select('campaign_id').eq('campaign_id', campaignId).eq('user_id', userId).maybeSingle(),
    db.from('campaign_supervisors').select('campaign_id', { count: 'exact', head: true }).eq('campaign_id', campaignId),
  ]);
  return canScanCampaign({ role, assignedToCampaign: !!mine, campaignHasSupervisors: (count ?? 0) > 0 });
}

