import { createServiceClient } from '@/lib/db.server';

export async function campaignInAgency(campaignId: string, agencyId: string) {
  const { data } = await createServiceClient().from('campaigns').select('id').eq('id', campaignId).eq('agency_id', agencyId).maybeSingle();
  return !!data;
}
export async function shiftInAgency(shiftId: string, agencyId: string) {
  const { data } = await createServiceClient().from('shifts').select('id, campaigns!inner(agency_id)').eq('id', shiftId).eq('campaigns.agency_id', agencyId).maybeSingle();
  return !!data;
}
export async function runInAgency(runId: string, agencyId: string) {
  const { data } = await createServiceClient().from('payroll_runs').select('id').eq('id', runId).eq('agency_id', agencyId).maybeSingle();
  return !!data;
}
export async function assignmentCampaignInAgency(code: string, agencyId: string): Promise<string | null> {
  const { data } = await createServiceClient().from('assignment_qr_tokens')
    .select('shift_assignments!inner(shifts!inner(campaign_id, campaigns!inner(agency_id)))')
    .eq('code', code).eq('shift_assignments.shifts.campaigns.agency_id', agencyId).maybeSingle();
  return (data as any)?.shift_assignments?.shifts?.campaign_id ?? null;
}

