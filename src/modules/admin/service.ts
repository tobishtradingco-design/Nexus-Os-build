import 'server-only';
import { createServiceClient } from '@/lib/db.server';
import { getIntegrationStatuses, isValidExternalHttpsUrl } from '@/lib/runtime-config';
import { isDemoMode } from '@/lib/mock-supabase';
import { getRootKeyStatus, redactSensitiveFields } from '@/modules/secrets/crypto';
import { getSecretValue, warmSecretsCache } from '@/modules/secrets/desk';
import { recordAdminEvent } from '@/modules/secrets/service';
import {
  ADMIN_MODULE_REGISTRY,
  CONFIG_SCHEMAS,
  WHATSAPP_TEMPLATE_CATALOG,
  type ConfigSchemaEntry,
} from './registry';

const SENSITIVE_HIGH_RISK_ACTIONS = new Set([
  'key.recovery_drill',
  'key.revoke_root',
  'backup.restore_drill',
  'tenant.purge_data',
  'users.mass_suspend',
]);

export async function getAdminOverview(agencyId: string) {
  const db = createServiceClient();
  const [
    { data: agency },
    { data: users },
    { data: campaigns },
    { data: expenses },
    { data: payrollRuns },
    { data: payouts },
    { data: health },
    { data: approvals },
    { data: events },
    { data: secrets },
    { data: flags },
  ] = await Promise.all([
    db.from('agencies').select('id, name, slug').eq('id', agencyId).maybeSingle(),
    db.from('users').select('id, full_name, email, role, active, created_at').eq('agency_id', agencyId),
    db.from('campaigns').select('id, name, status, start_date, end_date, contract_value, clients(name)').eq('agency_id', agencyId),
    db.from('expense_requests').select('id, amount, status, campaign_id').order('created_at', { ascending: false }).limit(100),
    db.from('payroll_runs').select('id, status, created_at, approved_at, disbursed_at, campaigns(name)').eq('agency_id', agencyId).order('created_at', { ascending: false }).limit(50),
    db.from('payout_lines').select('id, status, net_pay, payroll_runs!inner(agency_id)').eq('payroll_runs.agency_id', agencyId),
    db.from('integration_health').select('*').eq('agency_id', agencyId).order('provider'),
    db.from('admin_approvals').select('*').eq('agency_id', agencyId).order('created_at', { ascending: false }).limit(50),
    db.from('admin_action_events').select('*').eq('agency_id', agencyId).order('created_at', { ascending: false }).limit(50),
    db.from('secret_records').select('id, status, expires_at').eq('agency_id', agencyId),
    db.from('feature_flags').select('*').eq('agency_id', agencyId).order('flag_key'),
  ]);

  const userList = (users ?? []) as any[];
  const campList = (campaigns ?? []) as any[];
  const campIdSet = new Set(campList.map(c => c.id));
  const pendingExpenses = ((expenses ?? []) as any[]).filter(e => campIdSet.has(e.campaign_id) && e.status === 'submitted');
  const payoutList = (payouts ?? []) as any[];
  const runList = (payrollRuns ?? []) as any[];
  const pendingApprovals = ((approvals ?? []) as any[]).filter(a => a.status === 'pending');

  const now = Date.now();
  const expiringSecrets = ((secrets ?? []) as any[]).filter(s => {
    if (s.status !== 'active' || !s.expires_at) return false;
    return new Date(s.expires_at).getTime() - now < 14 * 86_400_000;
  }).length;

  return {
    agency: agency ?? { id: agencyId, name: 'Nexpulse Dynamics Ltd', slug: 'nexpulse' },
    demoMode: isDemoMode(),
    rootKeyStatus: getRootKeyStatus(isDemoMode()),
    metrics: {
      activeUsers: userList.filter(u => u.active !== false).length,
      totalUsers: userList.length,
      liveCampaigns: campList.filter(c => c.status === 'active').length,
      totalCampaigns: campList.length,
      pendingExpenses: pendingExpenses.length,
      heldPayouts: payoutList.filter(p => p.status === 'held' || p.status === 'failed').length,
      draftRuns: runList.filter(r => r.status === 'draft').length,
      approvedRuns: runList.filter(r => r.status === 'approved').length,
      activeSecrets: ((secrets ?? []) as any[]).filter(s => s.status === 'active').length,
      expiringSecrets,
      pendingApprovals: pendingApprovals.length,
    },
    campaigns: campList,
    payrollRuns: runList,
    integrationHealth: (health ?? []) as any[],
    integrationsCatalog: getIntegrationStatuses(),
    whatsappTemplates: WHATSAPP_TEMPLATE_CATALOG,
    featureFlags: (flags ?? []) as any[],
    approvals: (approvals ?? []) as any[],
    recentEvents: (events ?? []) as any[],
    modules: ADMIN_MODULE_REGISTRY,
  };
}

export async function listConfigAndFlags(agencyId: string) {
  const db = createServiceClient();
  const [{ data: configs }, { data: history }, { data: flags }, { data: users }] = await Promise.all([
    db.from('admin_config').select('*').eq('agency_id', agencyId),
    db.from('admin_config_history').select('*').order('timestamp', { ascending: false }).limit(80),
    db.from('feature_flags').select('*').eq('agency_id', agencyId).order('flag_key'),
    db.from('users').select('id, full_name, role').eq('agency_id', agencyId),
  ]);

  const userMap = new Map<string, string>();
  for (const u of (users ?? []) as any[]) userMap.set(u.id, `${u.full_name} (${u.role})`);

  const configRows = (configs ?? []) as any[];
  const configIds = new Set(configRows.map(c => c.id));
  const byKey = new Map<string, any>();
  for (const c of configRows) byKey.set(c.config_key, c);

  const items = CONFIG_SCHEMAS.map(schema => {
    const row = byKey.get(schema.key);
    return {
      schema,
      id: row?.id ?? null,
      effectiveValue: row ? row.typed_value : schema.defaultValue,
      source: row ? 'overridden' : 'default',
      scopeType: row?.scope_type ?? 'agency',
      environment: row?.environment ?? 'staging',
      version: Number(row?.version ?? 0),
      updatedBy: row?.updated_by ? userMap.get(row.updated_by) ?? row.updated_by : 'System default',
      updatedAt: row?.updated_at ?? null,
    };
  });

  return {
    items,
    history: ((history ?? []) as any[]).filter(h => configIds.has(h.config_id)),
    flags: (flags ?? []) as any[],
  };
}

function validateSchemaValue(schema: ConfigSchemaEntry, raw: unknown): { ok: true; value: number | boolean | string } | { ok: false; error: string } {
  if (schema.lockedImmutable) {
    return { ok: false, error: `"${schema.label}" is a non-bypassable platform safeguard and cannot be modified.` };
  }
  if (schema.valueType === 'number') {
    const n = Number(raw);
    if (!Number.isFinite(n)) return { ok: false, error: `${schema.label} must be a valid number.` };
    if (schema.min !== undefined && n < schema.min) return { ok: false, error: `${schema.label} must be >= ${schema.min}.` };
    if (schema.max !== undefined && n > schema.max) return { ok: false, error: `${schema.label} must be <= ${schema.max}.` };
    return { ok: true, value: n };
  }
  if (schema.valueType === 'boolean') {
    if (typeof raw !== 'boolean') return { ok: false, error: `${schema.label} must be true or false.` };
    return { ok: true, value: raw };
  }
  const s = String(raw ?? '').trim();
  if (!s) return { ok: false, error: `${schema.label} cannot be empty.` };
  return { ok: true, value: s };
}

export async function previewConfigChange(agencyId: string, configKey: string, proposedValue: unknown) {
  const schema = CONFIG_SCHEMAS.find(s => s.key === configKey);
  if (!schema) return { ok: false as const, status: 404, error: 'Unknown configuration key' };
  const valCheck = validateSchemaValue(schema, proposedValue);
  if (!valCheck.ok) return { ok: false as const, status: 403, error: valCheck.error };

  const db = createServiceClient();
  const { data: existing } = await db
    .from('admin_config')
    .select('id, typed_value, version, environment')
    .eq('agency_id', agencyId)
    .eq('config_key', configKey)
    .maybeSingle();

  const affectedModules = ADMIN_MODULE_REGISTRY.filter(m => m.configKeys.includes(configKey)).map(m => m.name);

  return {
    ok: true as const,
    preview: {
      configKey,
      label: schema.label,
      currentValue: existing ? existing.typed_value : schema.defaultValue,
      proposedValue: valCheck.value,
      currentVersion: Number(existing?.version ?? 0),
      nextVersion: Number(existing?.version ?? 0) + 1,
      affectedModules: affectedModules.length ? affectedModules : ['Platform runtime'],
      rollbackSupported: true,
    },
  };
}

export async function applyConfigChange(params: {
  agencyId: string;
  actorId: string;
  configKey: string;
  value: unknown;
  environment: 'development' | 'staging' | 'production';
  expectedVersion?: number;
  reason: string;
}) {
  const schema = CONFIG_SCHEMAS.find(s => s.key === params.configKey);
  if (!schema) return { ok: false as const, status: 404, error: 'Unknown configuration key' };
  const valCheck = validateSchemaValue(schema, params.value);
  if (!valCheck.ok) return { ok: false as const, status: schema.lockedImmutable ? 403 : 400, error: valCheck.error };

  const db = createServiceClient();
  const { data: existing } = await db
    .from('admin_config')
    .select('*')
    .eq('agency_id', params.agencyId)
    .eq('config_key', params.configKey)
    .maybeSingle();

  const currentVersion = Number(existing?.version ?? 0);
  if (params.expectedVersion !== undefined && params.expectedVersion !== currentVersion) {
    return {
      ok: false as const,
      status: 409,
      error: `Configuration version mismatch (expected v${params.expectedVersion}, found v${currentVersion}). Refresh before applying.`,
    };
  }

  const nextVersion = currentVersion + 1;
  const now = new Date().toISOString();
  let configId: string;

  if (existing) {
    const { data: updated, error } = await db
      .from('admin_config')
      .update({
        typed_value: valCheck.value,
        environment: params.environment,
        version: nextVersion,
        updated_by: params.actorId,
        updated_at: now,
      })
      .eq('id', existing.id)
      .eq('version', currentVersion)
      .select('id')
      .maybeSingle();

    if (error || !updated) {
      return { ok: false as const, status: 409, error: 'Concurrent configuration update detected; retry.' };
    }
    configId = existing.id;
  } else {
    const { data: inserted, error } = await db
      .from('admin_config')
      .insert({
        agency_id: params.agencyId,
        config_key: params.configKey,
        typed_value: valCheck.value,
        scope_type: 'agency',
        scope_id: params.agencyId,
        environment: params.environment,
        version: nextVersion,
        updated_by: params.actorId,
        updated_at: now,
      })
      .select('id')
      .single();

    if (error || !inserted) {
      return { ok: false as const, status: 500, error: 'Failed to save configuration' };
    }
    configId = inserted.id;
  }

  await db.from('admin_config_history').insert({
    config_id: configId,
    version: nextVersion,
    previous_value_redacted: existing ? existing.typed_value : schema.defaultValue,
    new_value_redacted: valCheck.value,
    actor_id: params.actorId,
    reason: params.reason,
    timestamp: now,
  });

  await recordAdminEvent({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: 'config.applied',
    targetType: 'admin_config',
    targetId: configId,
    scope: params.environment,
    reason: params.reason,
    metadata: { configKey: params.configKey, version: nextVersion },
  });

  return { ok: true as const, configId, version: nextVersion, value: valCheck.value };
}

export async function rollbackConfigChange(params: {
  agencyId: string;
  actorId: string;
  configKey: string;
  reason: string;
}) {
  const db = createServiceClient();
  const { data: existing } = await db
    .from('admin_config')
    .select('*')
    .eq('agency_id', params.agencyId)
    .eq('config_key', params.configKey)
    .maybeSingle();
  if (!existing) return { ok: false as const, status: 404, error: 'No persisted override exists to roll back' };

  const { data: latestHist } = await db
    .from('admin_config_history')
    .select('*')
    .eq('config_id', existing.id)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!latestHist) return { ok: false as const, status: 409, error: 'No previous revision available to restore' };

  return applyConfigChange({
    agencyId: params.agencyId,
    actorId: params.actorId,
    configKey: params.configKey,
    value: latestHist.previous_value_redacted,
    environment: existing.environment ?? 'staging',
    expectedVersion: Number(existing.version),
    reason: `Rollback from v${existing.version}: ${params.reason}`,
  });
}

export async function toggleFeatureFlag(params: {
  agencyId: string;
  actorId: string;
  flagKey: string;
  enabled: boolean;
  environment: 'development' | 'staging' | 'production';
  reason: string;
}) {
  const db = createServiceClient();
  const now = new Date().toISOString();
  const { data: existing } = await db
    .from('feature_flags')
    .select('id')
    .eq('agency_id', params.agencyId)
    .eq('flag_key', params.flagKey)
    .maybeSingle();

  if (existing) {
    await db
      .from('feature_flags')
      .update({
        enabled: params.enabled,
        environment: params.environment,
        updated_by: params.actorId,
        updated_at: now,
      })
      .eq('id', existing.id);
  } else {
    await db.from('feature_flags').insert({
      agency_id: params.agencyId,
      flag_key: params.flagKey,
      enabled: params.enabled,
      environment: params.environment,
      scope: 'agency',
      rollout_rules: { note: params.reason },
      updated_by: params.actorId,
      updated_at: now,
    });
  }

  await recordAdminEvent({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: 'flag.toggled',
    targetType: 'feature_flag',
    targetId: params.flagKey,
    scope: params.environment,
    reason: params.reason,
    metadata: { flagKey: params.flagKey, enabled: params.enabled },
  });

  return { ok: true as const };
}

export async function requestDualApproval(params: {
  agencyId: string;
  actorId: string;
  action: string;
  target: string;
  reason: string;
  expiresInHours?: number;
}) {
  const db = createServiceClient();
  const expiresAt = new Date(Date.now() + (params.expiresInHours ?? 24) * 3600_000).toISOString();
  const { data, error } = await db
    .from('admin_approvals')
    .insert({
      agency_id: params.agencyId,
      action: params.action,
      target: params.target,
      requested_by: params.actorId,
      approved_by: null,
      expires_at: expiresAt,
      status: 'pending',
      reason: params.reason,
      decision_reason: null,
    })
    .select('*')
    .single();

  if (error || !data) return { ok: false as const, status: 500, error: 'Could not queue approval request' };

  await recordAdminEvent({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: 'approval.requested',
    targetType: 'admin_approval',
    targetId: data.id,
    reason: params.reason,
    metadata: { requestedAction: params.action, target: params.target, highRisk: SENSITIVE_HIGH_RISK_ACTIONS.has(params.action) },
  });

  return { ok: true as const, approval: data };
}

export async function decideDualApproval(params: {
  agencyId: string;
  actorId: string;
  approvalId: string;
  decision: 'approved' | 'rejected';
  decisionReason: string;
}) {
  const db = createServiceClient();
  const { data: rec } = await db
    .from('admin_approvals')
    .select('*')
    .eq('id', params.approvalId)
    .eq('agency_id', params.agencyId)
    .maybeSingle();

  if (!rec) return { ok: false as const, status: 404, error: 'Approval request not found' };
  if (rec.status !== 'pending') {
    return { ok: false as const, status: 409, error: `Approval already decided (${rec.status}) and cannot be reused.` };
  }
  if (new Date(rec.expires_at).getTime() <= Date.now()) {
    await db.from('admin_approvals').update({ status: 'expired', decided_at: new Date().toISOString() }).eq('id', rec.id);
    return { ok: false as const, status: 409, error: 'Approval request has expired and cannot be approved.' };
  }
  if (rec.requested_by === params.actorId) {
    return {
      ok: false as const,
      status: 403,
      error: 'Dual-control policy: you cannot approve or sign off your own request.',
    };
  }

  const now = new Date().toISOString();
  const { data: updated, error } = await db
    .from('admin_approvals')
    .update({
      status: params.decision,
      approved_by: params.actorId,
      decision_reason: params.decisionReason,
      decided_at: now,
    })
    .eq('id', rec.id)
    .eq('status', 'pending')
    .select('*')
    .maybeSingle();

  if (error || !updated) {
    return { ok: false as const, status: 409, error: 'Approval was updated concurrently; refresh and verify.' };
  }

  await recordAdminEvent({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: `approval.${params.decision}`,
    targetType: 'admin_approval',
    targetId: rec.id,
    reason: params.decisionReason,
    approvalReference: rec.id,
    metadata: { requestedAction: rec.action, target: rec.target },
  });

  return { ok: true as const, approval: updated };
}

export async function listSupervisorAssignments(agencyId: string) {
  const db = createServiceClient();
  const [{ data: users }, { data: campaigns }, { data: assignments }] = await Promise.all([
    db.from('users').select('id, full_name, email, role, active').eq('agency_id', agencyId).eq('role', 'supervisor'),
    db.from('campaigns').select('id, name, status, start_date, end_date').eq('agency_id', agencyId).order('start_date', { ascending: false }),
    db.from('campaign_supervisors').select('id, campaign_id, user_id, created_at, campaigns!inner(agency_id, name), users(full_name, email)').eq('campaigns.agency_id', agencyId),
  ]);

  return {
    supervisors: (users ?? []) as any[],
    campaigns: (campaigns ?? []) as any[],
    assignments: (assignments ?? []) as any[],
  };
}

export async function assignSupervisorToCampaign(params: {
  agencyId: string;
  actorId: string;
  campaignId: string;
  userId: string;
}) {
  const db = createServiceClient();
  const [{ data: campaign }, { data: targetUser }] = await Promise.all([
    db.from('campaigns').select('id, name').eq('id', params.campaignId).eq('agency_id', params.agencyId).maybeSingle(),
    db.from('users').select('id, full_name, role').eq('id', params.userId).eq('agency_id', params.agencyId).maybeSingle(),
  ]);
  if (!campaign || !targetUser) {
    return { ok: false as const, status: 404, error: 'Campaign or supervisor not found in agency' };
  }

  const { data: existing } = await db
    .from('campaign_supervisors')
    .select('id')
    .eq('campaign_id', params.campaignId)
    .eq('user_id', params.userId)
    .maybeSingle();
  if (existing) return { ok: true as const, alreadyAssigned: true };

  await db.from('campaign_supervisors').insert({
    campaign_id: params.campaignId,
    user_id: params.userId,
    assigned_by: params.actorId,
  });

  await recordAdminEvent({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: 'supervisor.assigned',
    targetType: 'campaign_supervisor',
    targetId: params.campaignId,
    reason: `Assigned ${targetUser.full_name} to ${campaign.name}`,
    metadata: { campaignId: params.campaignId, userId: params.userId },
  });

  return { ok: true as const, alreadyAssigned: false };
}

export async function unassignSupervisorFromCampaign(params: {
  agencyId: string;
  actorId: string;
  campaignId: string;
  userId: string;
}) {
  const db = createServiceClient();
  const { data: campaign } = await db
    .from('campaigns')
    .select('id, name')
    .eq('id', params.campaignId)
    .eq('agency_id', params.agencyId)
    .maybeSingle();
  if (!campaign) return { ok: false as const, status: 404, error: 'Campaign not found' };

  await db
    .from('campaign_supervisors')
    .delete()
    .eq('campaign_id', params.campaignId)
    .eq('user_id', params.userId);

  await recordAdminEvent({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: 'supervisor.unassigned',
    targetType: 'campaign_supervisor',
    targetId: params.campaignId,
    reason: `Removed supervisor access on ${campaign.name}`,
    metadata: { campaignId: params.campaignId, userId: params.userId },
  });

  return { ok: true as const };
}

export async function listOperationsOversight(agencyId: string) {
  const db = createServiceClient();
  const { data: assignments } = await db
    .from('shift_assignments')
    .select('id, status, checked_in_at, checked_out_at, talent(full_name), shifts!inner(id, title, campaign_id, campaigns!inner(agency_id, name))')
    .eq('shifts.campaigns.agency_id', agencyId)
    .limit(100);

  return { assignments: (assignments ?? []) as any[] };
}

export async function applyAttendanceManualOverride(params: {
  agencyId: string;
  actorId: string;
  assignmentId: string;
  nextStatus: 'confirmed' | 'checked_in' | 'checked_out' | 'no_show';
  reason: string;
}) {
  const db = createServiceClient();
  const { data: existing } = await db
    .from('shift_assignments')
    .select('id, status, checked_in_at, checked_out_at, shifts!inner(campaign_id, campaigns!inner(agency_id))')
    .eq('id', params.assignmentId)
    .eq('shifts.campaigns.agency_id', params.agencyId)
    .maybeSingle();

  if (!existing) return { ok: false as const, status: 404, error: 'Shift assignment not found in agency' };

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status: params.nextStatus };
  if (params.nextStatus === 'checked_in' && !existing.checked_in_at) patch.checked_in_at = now;
  if (params.nextStatus === 'checked_out') {
    if (!existing.checked_in_at) patch.checked_in_at = now;
    patch.checked_out_at = now;
  }

  await db.from('shift_assignments').update(patch).eq('id', params.assignmentId);

  await recordAdminEvent({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: 'ops.attendance_override',
    targetType: 'shift_assignment',
    targetId: params.assignmentId,
    scope: 'campaign',
    reason: params.reason,
    metadata: { previousStatus: existing.status, nextStatus: params.nextStatus },
  });

  return { ok: true as const, previousStatus: existing.status, nextStatus: params.nextStatus };
}

export async function runHealthChecks(agencyId: string, actorId: string) {
  await warmSecretsCache(agencyId);
  const db = createServiceClient();
  const now = new Date().toISOString();
  const statuses = getIntegrationStatuses();
  const byKey = new Map(statuses.map(s => [s.key, s]));
  const mpesaEnv = (await getSecretValue('MPESA_ENV')) ?? 'sandbox';

  // 1. Database check
  const { error: dbErr } = await db.from('agencies').select('id').eq('id', agencyId).limit(1);
  const dbHealthy = !dbErr;

  // 2. WhatsApp config completeness
  const waOk = ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET'].every(
    k => byKey.get(k)?.configured,
  );

  // 3. Daraja M-Pesa config completeness
  const mpesaCb = byKey.get('MPESA_CALLBACK_URL')?.preview ?? '';
  const mpesaOk =
    ['MPESA_CONSUMER_KEY', 'MPESA_CONSUMER_SECRET', 'MPESA_SHORTCODE', 'MPESA_INITIATOR_NAME', 'MPESA_SECURITY_CREDENTIAL'].every(
      k => byKey.get(k)?.configured,
    ) && (!mpesaCb || isValidExternalHttpsUrl(mpesaCb));

  // 4. Cron / Signing
  const cronOk = isDemoMode() || (byKey.get('CRON_SECRET')?.configured && byKey.get('APP_SIGNING_SECRET')?.configured);

  const probes = [
    {
      provider: 'supabase',
      environment: isDemoMode() ? 'demo' : 'staging',
      status: dbHealthy ? 'healthy' : 'down',
      error_code_redacted: dbHealthy ? null : 'DB_CONNECTIVITY_FAILED',
    },
    {
      provider: 'whatsapp',
      environment: 'staging',
      status: waOk ? 'healthy' : 'degraded',
      error_code_redacted: waOk ? null : 'CREDENTIALS_UNCONFIGURED',
    },
    {
      provider: 'mpesa',
      environment: mpesaEnv === 'production' ? 'production' : 'sandbox',
      status: mpesaOk ? 'healthy' : 'degraded',
      error_code_redacted: mpesaOk ? null : 'DARAJA_CONFIG_INCOMPLETE',
    },
    {
      provider: 'cron',
      environment: isDemoMode() ? 'demo' : 'staging',
      status: cronOk ? 'healthy' : 'degraded',
      error_code_redacted: cronOk ? null : 'CRON_SECRET_MISSING',
    },
  ];

  for (const p of probes) {
    const { data: existing } = await db
      .from('integration_health')
      .select('id, last_success_at')
      .eq('agency_id', agencyId)
      .eq('provider', p.provider)
      .maybeSingle();
    const row = {
      agency_id: agencyId,
      provider: p.provider,
      environment: p.environment,
      status: p.status,
      last_checked_at: now,
      last_success_at: p.status === 'healthy' ? now : (existing?.last_success_at ?? null),
      error_code_redacted: p.error_code_redacted,
    };
    if (existing) await db.from('integration_health').update(row).eq('id', existing.id);
    else await db.from('integration_health').insert(row);
  }

  await recordAdminEvent({
    agencyId,
    actorId,
    action: 'health.probed',
    targetType: 'system',
    targetId: agencyId,
    reason: 'Live platform health diagnostic executed',
    metadata: { probes: probes.map(p => `${p.provider}:${p.status}`) },
  });

  return probes;
}

export async function exportAuditBundle(agencyId: string, actorId: string) {
  const db = createServiceClient();
  const [{ data: adminEvents }, { data: auditLog }] = await Promise.all([
    db.from('admin_action_events').select('*').eq('agency_id', agencyId).order('created_at', { ascending: false }).limit(250),
    db.from('audit_log').select('*').eq('agency_id', agencyId).order('created_at', { ascending: false }).limit(250),
  ]);

  await recordAdminEvent({
    agencyId,
    actorId,
    action: 'audit.exported',
    targetType: 'audit_log',
    targetId: agencyId,
    reason: 'Compliance audit evidence exported',
  });

  return {
    exportedAt: new Date().toISOString(),
    agencyId,
    adminActionEvents: redactSensitiveFields(adminEvents ?? []),
    auditLog: redactSensitiveFields(auditLog ?? []),
  };
}
