import 'server-only';
import crypto from 'crypto';
import { createServiceClient } from '@/lib/db.server';
import { isDemoMode } from '@/lib/mock-supabase';
import { setRuntimeIntegrationValues } from '@/lib/runtime-config';
import {
  envelopeEncrypt,
  generateCsprngSecret,
  getRootKeyStatus,
  hashBearerToken,
  maskSecretFingerprint,
  redactSensitiveFields,
  type SecretFormatPreset,
} from './crypto';

export interface SecretDependency {
  service: string;
  impact: string;
}

export const SECRET_DEPENDENCY_MAP: Record<string, SecretDependency[]> = {
  whatsapp: [
    { service: 'POST /api/whatsapp/webhook', impact: 'Inbound shift replies, self check-in & pulse responses stop verifying' },
    { service: 'WhatsApp Cloud API client', impact: 'Shift invites, OTP codes and VIP alerts stop sending' },
  ],
  mpesa: [
    { service: 'POST /api/payroll/disburse', impact: 'Safaricom Daraja B2C disbursements stop' },
    { service: 'POST /api/mpesa/result', impact: 'Settlement callbacks will reject with 401' },
  ],
  signing: [
    { service: 'Contracts & IP privacy hashing', impact: 'Existing talent contract signing links invalidate unless overlap is active' },
  ],
  cron: [
    { service: 'GET /api/cron/pulse', impact: '5-minute pulse scheduler and hourly sweeps reject with 401' },
  ],
  supabase: [
    { service: 'Database & Storage runtime', impact: 'Live Postgres queries and private signed URLs fail' },
  ],
  service_account: [
    { service: 'Machine-to-machine automation', impact: 'API integrations using this bearer identity fail auth immediately' },
  ],
};

export function getDependenciesForSecret(provider: string, purpose: string): SecretDependency[] {
  const key = provider.toLowerCase();
  if (SECRET_DEPENDENCY_MAP[key]) return SECRET_DEPENDENCY_MAP[key];
  if (purpose.toLowerCase().includes('cron')) return SECRET_DEPENDENCY_MAP.cron;
  if (purpose.toLowerCase().includes('sign')) return SECRET_DEPENDENCY_MAP.signing;
  return [{ service: 'Platform runtime', impact: 'Dependent automation or integration checks referencing this secret will fail' }];
}

export async function recordAdminEvent(params: {
  agencyId: string;
  actorId: string;
  action: string;
  targetType: string;
  targetId?: string | null;
  scope?: string;
  reason?: string | null;
  approvalReference?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const db = createServiceClient();
  const correlationId = crypto.randomUUID();
  const redactedMeta = redactSensitiveFields(params.metadata ?? {});

  await Promise.all([
    db.from('admin_action_events').insert({
      agency_id: params.agencyId,
      actor_id: params.actorId,
      action: params.action,
      target_type: params.targetType,
      target_id: params.targetId ?? null,
      scope: params.scope ?? 'agency',
      reason: params.reason ?? null,
      approval_reference: params.approvalReference ?? null,
      correlation_id: correlationId,
      metadata: redactedMeta,
    }),
    db.from('audit_log').insert({
      agency_id: params.agencyId,
      actor_id: params.actorId,
      action: params.action,
      entity_type: params.targetType,
      entity_id: params.targetId && /^[0-9a-f-]{36}$/i.test(params.targetId) ? params.targetId : null,
      metadata: { ...redactedMeta, reason: params.reason ?? undefined, correlation_id: correlationId },
    }),
  ]);
  return correlationId;
}

export async function ensureActiveKeyId(): Promise<string> {
  const db = createServiceClient();
  const allowEphemeral = isDemoMode();
  const root = getRootKeyStatus(allowEphemeral);
  if (root.mode === 'unavailable') {
    throw new Error('Root encryption key (NEXPULSE_ROOT_KEY) is missing');
  }

  const { data: active } = await db
    .from('key_metadata')
    .select('key_id')
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (active?.key_id) return active.key_id as string;

  const keyId = `kek-v1-${new Date().toISOString().slice(0, 10)}`;
  await db.from('key_metadata').insert({
    key_id: keyId,
    purpose: 'envelope-dek-wrapping',
    algorithm: 'aes-256-gcm',
    wrapping_key_reference: root.reference,
    status: 'active',
    activated_at: new Date().toISOString(),
  });
  return keyId;
}

export async function listSecretInventory(agencyId: string) {
  const db = createServiceClient();
  const [{ data: secrets }, { data: versions }, { data: keys }, { data: serviceIds }] = await Promise.all([
    db.from('secret_records')
      .select('id, agency_id, name, purpose, provider, environment, scope, key_version, masked_fingerprint, status, expires_at, created_by, rotated_at, last_used_at, created_at')
      .eq('agency_id', agencyId)
      .order('created_at', { ascending: false }),
    db.from('secret_versions')
      .select('id, secret_id, version, key_id, masked_fingerprint, status, activated_at, retired_at, created_by, created_at')
      .order('version', { ascending: false }),
    db.from('key_metadata')
      .select('key_id, purpose, algorithm, wrapping_key_reference, status, created_at, activated_at, retired_at')
      .order('created_at', { ascending: false }),
    db.from('service_identities')
      .select('id, service_name, permissions, scope, status, credential_fingerprint, last_used_at, expires_at, created_at')
      .eq('agency_id', agencyId)
      .order('created_at', { ascending: false }),
  ]);

  const secretIds = new Set(((secrets ?? []) as any[]).map(s => s.id));
  const scopedVersions = ((versions ?? []) as any[]).filter(v => secretIds.has(v.secret_id));

  return {
    rootKeyStatus: getRootKeyStatus(isDemoMode()),
    secrets: ((secrets ?? []) as any[]).map(s => ({
      ...s,
      dependencies: getDependenciesForSecret(s.provider, s.purpose),
    })),
    versions: scopedVersions,
    keys: (keys ?? []) as any[],
    serviceIdentities: (serviceIds ?? []) as any[],
  };
}

export async function createOrGenerateSecret(params: {
  agencyId: string;
  actorId: string;
  name: string;
  purpose: string;
  provider: string;
  environment: 'development' | 'staging' | 'production';
  scope: string;
  mode: 'generate' | 'manual';
  formatPreset?: SecretFormatPreset;
  rawValue?: string;
  expiresInDays?: number;
  runtimeEnvKey?: string;
}) {
  const allowEphemeral = isDemoMode();
  const db = createServiceClient();
  const keyId = await ensureActiveKeyId();

  const rawSecret =
    params.mode === 'generate'
      ? generateCsprngSecret(params.formatPreset ?? 'hex-64')
      : (params.rawValue ?? '').trim();

  if (!rawSecret || rawSecret.length < 8) {
    throw new Error('Secret value must be at least 8 characters');
  }

  const fingerprint = maskSecretFingerprint(rawSecret);
  const expiresAt = params.expiresInDays
    ? new Date(Date.now() + params.expiresInDays * 86_400_000).toISOString()
    : null;
  const now = new Date().toISOString();
  const context = `${params.agencyId}:${params.name}:${params.environment}:v1`;
  const encryptedPayload = envelopeEncrypt(rawSecret, {
    keyId,
    context,
    allowEphemeralFallback: allowEphemeral,
  });

  const { data: created, error } = await db
    .from('secret_records')
    .insert({
      agency_id: params.agencyId,
      name: params.name.trim(),
      purpose: params.purpose.trim(),
      provider: params.provider.trim(),
      environment: params.environment,
      scope: params.scope.trim(),
      encrypted_payload: encryptedPayload,
      key_version: 1,
      masked_fingerprint: fingerprint,
      status: 'active',
      expires_at: expiresAt,
      created_by: params.actorId,
      rotated_at: null,
      last_used_at: null,
    })
    .select('id, name, purpose, provider, environment, scope, key_version, masked_fingerprint, status, expires_at, created_at')
    .single();

  if (error || !created) {
    throw new Error('A secret with that name already exists in this environment');
  }

  await db.from('secret_versions').insert({
    secret_id: created.id,
    version: 1,
    encrypted_payload: encryptedPayload,
    key_id: keyId,
    masked_fingerprint: fingerprint,
    status: 'active',
    activated_at: now,
    retired_at: null,
    created_by: params.actorId,
  });

  if (params.runtimeEnvKey) {
    setRuntimeIntegrationValues({ [params.runtimeEnvKey]: rawSecret });
  }

  await recordAdminEvent({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: 'secret.created',
    targetType: 'secret_record',
    targetId: created.id,
    scope: params.environment,
    metadata: { name: created.name, provider: created.provider, fingerprint, mode: params.mode },
  });

  return {
    secret: created,
    // One-time reveal ONLY on generated issuance; never returned on subsequent reads
    oneTimeSecret: params.mode === 'generate' ? rawSecret : null,
  };
}

export async function rotateSecretVersion(params: {
  agencyId: string;
  actorId: string;
  secretId: string;
  rawValue?: string;
  formatPreset?: SecretFormatPreset;
  stagedOnly?: boolean;
  reason: string;
}) {
  const db = createServiceClient();
  const { data: rec } = await db
    .from('secret_records')
    .select('id, agency_id, name, purpose, provider, environment, key_version, status')
    .eq('id', params.secretId)
    .eq('agency_id', params.agencyId)
    .maybeSingle();
  if (!rec) return { ok: false as const, status: 404, error: 'Secret not found' };
  if (rec.status === 'revoked') {
    return { ok: false as const, status: 409, error: 'Revoked secrets cannot be rotated; issue a new secret' };
  }

  const nextVersion = Number(rec.key_version ?? 1) + 1;
  const keyId = await ensureActiveKeyId();
  const rawSecret = params.rawValue?.trim()
    ? params.rawValue.trim()
    : generateCsprngSecret(params.formatPreset ?? 'hex-64');
  const fingerprint = maskSecretFingerprint(rawSecret);
  const now = new Date().toISOString();
  const encryptedPayload = envelopeEncrypt(rawSecret, {
    keyId,
    context: `${params.agencyId}:${rec.name}:${rec.environment}:v${nextVersion}`,
    allowEphemeralFallback: isDemoMode(),
  });

  const targetStatus = params.stagedOnly ? 'staged' : 'active';
  if (!params.stagedOnly) {
    await db
      .from('secret_versions')
      .update({ status: 'retiring', retired_at: now })
      .eq('secret_id', rec.id)
      .eq('status', 'active');
  }

  await db.from('secret_versions').insert({
    secret_id: rec.id,
    version: nextVersion,
    encrypted_payload: encryptedPayload,
    key_id: keyId,
    masked_fingerprint: fingerprint,
    status: targetStatus,
    activated_at: params.stagedOnly ? null : now,
    retired_at: null,
    created_by: params.actorId,
  });

  if (!params.stagedOnly) {
    await db
      .from('secret_records')
      .update({
        encrypted_payload: encryptedPayload,
        key_version: nextVersion,
        masked_fingerprint: fingerprint,
        status: 'active',
        rotated_at: now,
      })
      .eq('id', rec.id);
  }

  await recordAdminEvent({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: params.stagedOnly ? 'secret.staged_rotation' : 'secret.rotated',
    targetType: 'secret_record',
    targetId: rec.id,
    scope: rec.environment,
    reason: params.reason,
    metadata: { name: rec.name, nextVersion, fingerprint },
  });

  return {
    ok: true as const,
    version: nextVersion,
    status: targetStatus,
    fingerprint,
    oneTimeSecret: params.rawValue?.trim() ? null : rawSecret,
  };
}

export async function revokeSecretRecord(params: {
  agencyId: string;
  actorId: string;
  secretId: string;
  reason: string;
}) {
  const db = createServiceClient();
  const { data: rec } = await db
    .from('secret_records')
    .select('id, name, provider, environment, status')
    .eq('id', params.secretId)
    .eq('agency_id', params.agencyId)
    .maybeSingle();
  if (!rec) return { ok: false as const, status: 404, error: 'Secret not found' };

  const now = new Date().toISOString();
  await db.from('secret_records').update({ status: 'revoked', rotated_at: now }).eq('id', rec.id);
  await db
    .from('secret_versions')
    .update({ status: 'revoked', retired_at: now })
    .eq('secret_id', rec.id)
    .in('status', ['active', 'staged', 'retiring']);

  await recordAdminEvent({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: 'secret.revoked',
    targetType: 'secret_record',
    targetId: rec.id,
    scope: rec.environment,
    reason: params.reason,
    metadata: { name: rec.name, provider: rec.provider },
  });

  return { ok: true as const };
}

export async function issueServiceIdentity(params: {
  agencyId: string;
  actorId: string;
  serviceName: string;
  permissions: string[];
  scope: string;
  expiresInDays?: number;
}) {
  const db = createServiceClient();
  const rawToken = generateCsprngSecret('service-bearer');
  const fingerprint = maskSecretFingerprint(rawToken);
  const hash = hashBearerToken(rawToken);
  const expiresAt = params.expiresInDays
    ? new Date(Date.now() + params.expiresInDays * 86_400_000).toISOString()
    : null;

  const { data, error } = await db
    .from('service_identities')
    .insert({
      agency_id: params.agencyId,
      service_name: params.serviceName.trim(),
      permissions: params.permissions,
      scope: params.scope.trim(),
      status: 'active',
      credential_hash: hash,
      credential_fingerprint: fingerprint,
      last_used_at: null,
      expires_at: expiresAt,
      created_by: params.actorId,
    })
    .select('id, service_name, permissions, scope, status, credential_fingerprint, expires_at, created_at')
    .single();

  if (error || !data) throw new Error('Could not create service identity');

  await recordAdminEvent({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: 'service_identity.issued',
    targetType: 'service_identity',
    targetId: data.id,
    scope: params.scope,
    metadata: { serviceName: data.service_name, permissions: params.permissions, fingerprint },
  });

  return { identity: data, oneTimeToken: rawToken };
}
