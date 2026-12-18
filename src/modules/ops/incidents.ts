import { createServiceClient } from '@/lib/db.server';
import type { SessionUser } from '@/lib/auth';
import { canAccessCampaign } from '@/lib/scope';
import { can } from '@/lib/rbac';

export type IncidentSeverity = 'low' | 'medium' | 'high' | 'critical';
export type IncidentCategory = 'safety' | 'medical' | 'crowd' | 'equipment' | 'security' | 'other';
export type IncidentStatus = 'open' | 'acknowledged' | 'resolved';

export async function listIncidents(
  user: SessionUser,
  allowedCampaigns: string[] | null,
  campaignId?: string,
) {
  if (campaignId) {
    const allowed = await canAccessCampaign(user, campaignId);
    if (!allowed) return { allowed: false as const, incidents: [] as any[] };
  }

  if (allowedCampaigns && allowedCampaigns.length === 0) {
    return { allowed: true as const, incidents: [] as any[] };
  }

  const db = createServiceClient();
  let q = db
    .from('field_incidents')
    .select('id, agency_id, campaign_id, assignment_id, reported_by, severity, category, title, notes, status, resolution_notes, resolved_by, resolved_at, created_at, campaigns(name), users(full_name)')
    .eq('agency_id', user.agencyId)
    .order('created_at', { ascending: false })
    .limit(50);

  if (campaignId) {
    q = q.eq('campaign_id', campaignId);
  } else if (allowedCampaigns) {
    q = q.in('campaign_id', allowedCampaigns);
  }

  const { data } = await q;
  return { allowed: true as const, incidents: (data ?? []) as any[] };
}

export async function reportIncident(
  user: SessionUser,
  input: {
    campaignId: string;
    assignmentId?: string;
    severity: IncidentSeverity;
    category: IncidentCategory;
    title: string;
    notes: string;
  },
) {
  const allowed = await canAccessCampaign(user, input.campaignId);
  if (!allowed) {
    return { ok: false as const, status: 404, error: 'Campaign not found or not assigned' };
  }

  const db = createServiceClient();
  const { data, error } = await db
    .from('field_incidents')
    .insert({
      agency_id: user.agencyId,
      campaign_id: input.campaignId,
      assignment_id: input.assignmentId ?? null,
      reported_by: user.id,
      severity: input.severity,
      category: input.category,
      title: input.title.trim(),
      notes: input.notes.trim(),
      status: 'open',
    })
    .select('*')
    .single();

  if (error || !data) {
    return { ok: false as const, status: 500, error: 'Could not save incident report' };
  }

  await db.from('audit_log').insert({
    agency_id: user.agencyId,
    actor_id: user.id,
    action: 'incident.reported',
    entity_type: 'field_incident',
    entity_id: data.id,
    metadata: {
      campaign_id: input.campaignId,
      severity: input.severity,
      category: input.category,
    },
  });

  return { ok: true as const, incident: data };
}

export async function updateIncidentStatus(
  user: SessionUser,
  input: {
    incidentId: string;
    status: 'acknowledged' | 'resolved';
    resolutionNotes?: string;
  },
) {
  if (!can(user.role, 'campaign.manage') && !can(user.role, 'ops.override')) {
    return { ok: false as const, status: 403, error: 'Forbidden: manager or override permission required' };
  }

  const db = createServiceClient();
  const { data: existing } = await db
    .from('field_incidents')
    .select('id, agency_id, campaign_id, status')
    .eq('id', input.incidentId)
    .eq('agency_id', user.agencyId)
    .maybeSingle();

  if (!existing) {
    return { ok: false as const, status: 404, error: 'Incident not found' };
  }

  const patch: Record<string, unknown> = {
    status: input.status,
  };
  if (input.status === 'resolved') {
    patch.resolved_by = user.id;
    patch.resolved_at = new Date().toISOString();
    if (input.resolutionNotes) patch.resolution_notes = input.resolutionNotes.trim();
  } else if (input.resolutionNotes) {
    patch.resolution_notes = input.resolutionNotes.trim();
  }

  const { data: updated, error } = await db
    .from('field_incidents')
    .update(patch)
    .eq('id', input.incidentId)
    .eq('agency_id', user.agencyId)
    .select('*')
    .single();

  if (error || !updated) {
    return { ok: false as const, status: 500, error: 'Could not update incident' };
  }

  await db.from('audit_log').insert({
    agency_id: user.agencyId,
    actor_id: user.id,
    action: `incident.${input.status}`,
    entity_type: 'field_incident',
    entity_id: updated.id,
    metadata: { campaign_id: existing.campaign_id, previous_status: existing.status, next_status: input.status },
  });

  return { ok: true as const, incident: updated };
}
