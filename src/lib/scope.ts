import type { SessionUser } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import type { Role } from '@/lib/rbac';

export function isCampaignScopedRole(role: Role): boolean {
  return role === 'supervisor';
}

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

export async function assignmentInAgency(code: string, agencyId: string) {
  const { data } = await createServiceClient().from('assignment_qr_tokens')
    .select('id, shift_assignments!inner(shifts!inner(campaigns!inner(agency_id)))')
    .eq('code', code).eq('shift_assignments.shifts.campaigns.agency_id', agencyId).maybeSingle();
  return !!data;
}

export async function assignedCampaignIds(user: SessionUser): Promise<string[] | null> {
  if (!isCampaignScopedRole(user.role)) return null;
  const { data } = await createServiceClient()
    .from('campaign_supervisors')
    .select('campaign_id, campaigns!inner(agency_id)')
    .eq('user_id', user.id)
    .eq('campaigns.agency_id', user.agencyId);
  return ((data ?? []) as any[]).map(r => r.campaign_id as string);
}

export async function canAccessCampaign(user: SessionUser, campaignId: string): Promise<boolean> {
  if (!(await campaignInAgency(campaignId, user.agencyId))) return false;
  if (!isCampaignScopedRole(user.role)) return true;
  const { data } = await createServiceClient()
    .from('campaign_supervisors')
    .select('id')
    .eq('campaign_id', campaignId)
    .eq('user_id', user.id)
    .maybeSingle();
  return !!data;
}

export async function assignmentCampaignScope(
  user: SessionUser,
  target: { code?: string; assignmentId?: string },
): Promise<{ allowed: boolean; assignmentId?: string; campaignId?: string }> {
  const db = createServiceClient();
  let campaignId: string | undefined;
  let assignmentId: string | undefined;

  if (target.code) {
    const { data } = await db
      .from('assignment_qr_tokens')
      .select('assignment_id, shift_assignments!inner(shifts!inner(campaign_id, campaigns!inner(agency_id)))')
      .eq('code', target.code)
      .eq('shift_assignments.shifts.campaigns.agency_id', user.agencyId)
      .maybeSingle();
    if (!data) return { allowed: false };
    assignmentId = (data as any).assignment_id;
    campaignId = (data as any).shift_assignments?.shifts?.campaign_id;
  } else if (target.assignmentId) {
    const { data } = await db
      .from('shift_assignments')
      .select('id, shifts!inner(campaign_id, campaigns!inner(agency_id))')
      .eq('id', target.assignmentId)
      .eq('shifts.campaigns.agency_id', user.agencyId)
      .maybeSingle();
    if (!data) return { allowed: false };
    assignmentId = (data as any).id;
    campaignId = (data as any).shifts?.campaign_id;
  }

  if (!assignmentId || !campaignId) return { allowed: false };
  if (!(await canAccessCampaign(user, campaignId))) return { allowed: false };
  return { allowed: true, assignmentId, campaignId };
}
