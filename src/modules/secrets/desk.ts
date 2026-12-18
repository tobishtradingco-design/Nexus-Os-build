import 'server-only';
import crypto from 'crypto';
import { createServiceClient } from '@/lib/db.server';
import { isDemoMode } from '@/lib/mock-supabase';
import {
  envelopeDecrypt,
  envelopeEncrypt,
  getRootKeyStatus,
  maskSecretFingerprint,
} from './crypto';
import { recordAdminEvent } from './service';

async function safeAudit(params: Parameters<typeof recordAdminEvent>[0]) {
  try {
    await recordAdminEvent(params);
  } catch {
    // Allow isolated storage provider unit tests without configured Supabase client
  }
}

export const SECRET_ENVIRONMENTS = ['dev', 'demo', 'staging', 'prod'] as const;
export type SecretEnvironment = (typeof SECRET_ENVIRONMENTS)[number];
export const SECRET_KEY_REGEX = /^[A-Z][A-Z0-9_]{1,63}$/;
export const DEFAULT_AGENCY_ID = '00000000-0000-0000-0000-000000000001';

export interface SecretMetadata {
  id: string;
  key: string;
  maskedValue: string;
  fingerprint: string;
  environment: SecretEnvironment;
  isMock: boolean;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoredSecretRecord extends SecretMetadata {
  agencyId: string;
  encryptedValue: string;
}

export interface SecretsDeskStorage {
  readonly providerName: string;
  list(filter: {
    agencyId: string;
    environment?: SecretEnvironment;
    includeMocks?: boolean;
  }): Promise<SecretMetadata[]>;
  findById(agencyId: string, id: string): Promise<StoredSecretRecord | null>;
  findByKeyAndEnv(
    agencyId: string,
    key: string,
    environment: SecretEnvironment,
  ): Promise<StoredSecretRecord | null>;
  listAllActiveForWarmup(agencyId?: string): Promise<StoredSecretRecord[]>;
  upsert(input: {
    agencyId: string;
    actorId: string;
    key: string;
    encryptedValue: string;
    maskedPreview: string;
    environment: SecretEnvironment;
    isMock: boolean;
    description: string | null;
  }): Promise<SecretMetadata>;
  deleteById(agencyId: string, id: string): Promise<SecretMetadata | null>;
  deleteByKeyAndEnv(
    agencyId: string,
    key: string,
    environment: SecretEnvironment,
  ): Promise<SecretMetadata | null>;
  deleteMocks(agencyId: string): Promise<SecretMetadata[]>;
}

function mapRowToMetadata(row: Record<string, any>): SecretMetadata {
  return {
    id: String(row.id),
    key: String(row.key),
    maskedValue: '••••••••',
    fingerprint: String(row.masked_preview ?? '••••••••'),
    environment: row.environment as SecretEnvironment,
    isMock: Boolean(row.is_mock),
    description: row.description ? String(row.description) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at ?? row.created_at),
  };
}

function mapRowToStored(row: Record<string, any>): StoredSecretRecord {
  return {
    ...mapRowToMetadata(row),
    agencyId: String(row.agency_id),
    encryptedValue: String(row.encrypted_value),
  };
}

export class DatabaseSecretsDeskStorage implements SecretsDeskStorage {
  readonly providerName = 'supabase-encrypted-table';

  async list(filter: {
    agencyId: string;
    environment?: SecretEnvironment;
    includeMocks?: boolean;
  }): Promise<SecretMetadata[]> {
    const db = createServiceClient();
    let q = db
      .from('secrets_desk')
      .select('id, agency_id, key, masked_preview, environment, is_mock, description, created_at, updated_at')
      .eq('agency_id', filter.agencyId);

    if (filter.environment) {
      q = q.eq('environment', filter.environment);
    }
    if (filter.includeMocks === false) {
      q = q.eq('is_mock', false);
    }

    const { data, error } = await q.order('updated_at', { ascending: false });
    if (error) throw new Error('Failed to list secrets');
    return ((data ?? []) as Record<string, any>[]).map(mapRowToMetadata);
  }

  async findById(agencyId: string, id: string): Promise<StoredSecretRecord | null> {
    const db = createServiceClient();
    const { data } = await db
      .from('secrets_desk')
      .select('*')
      .eq('agency_id', agencyId)
      .eq('id', id)
      .maybeSingle();
    return data ? mapRowToStored(data as Record<string, any>) : null;
  }

  async findByKeyAndEnv(
    agencyId: string,
    key: string,
    environment: SecretEnvironment,
  ): Promise<StoredSecretRecord | null> {
    const db = createServiceClient();
    const { data } = await db
      .from('secrets_desk')
      .select('*')
      .eq('agency_id', agencyId)
      .eq('key', key)
      .eq('environment', environment)
      .maybeSingle();
    return data ? mapRowToStored(data as Record<string, any>) : null;
  }

  async listAllActiveForWarmup(agencyId?: string): Promise<StoredSecretRecord[]> {
    const db = createServiceClient();
    let q = db.from('secrets_desk').select('*');
    if (agencyId) q = q.eq('agency_id', agencyId);
    const { data, error } = await q;
    if (error) throw new Error('Failed to load active secrets');
    return ((data ?? []) as Record<string, any>[]).map(mapRowToStored);
  }

  async upsert(input: {
    agencyId: string;
    actorId: string;
    key: string;
    encryptedValue: string;
    maskedPreview: string;
    environment: SecretEnvironment;
    isMock: boolean;
    description: string | null;
  }): Promise<SecretMetadata> {
    const db = createServiceClient();
    const now = new Date().toISOString();
    const { data: existing } = await db
      .from('secrets_desk')
      .select('id, created_at')
      .eq('agency_id', input.agencyId)
      .eq('key', input.key)
      .eq('environment', input.environment)
      .maybeSingle();

    if (existing) {
      const { data: updated, error } = await db
        .from('secrets_desk')
        .update({
          encrypted_value: input.encryptedValue,
          masked_preview: input.maskedPreview,
          is_mock: input.isMock,
          description: input.description,
          updated_at: now,
        })
        .eq('id', existing.id)
        .select('id, agency_id, key, masked_preview, environment, is_mock, description, created_at, updated_at')
        .single();
      if (error || !updated) throw new Error('Failed to update secret');
      return mapRowToMetadata(updated as Record<string, any>);
    }

    const { data: inserted, error } = await db
      .from('secrets_desk')
      .insert({
        agency_id: input.agencyId,
        key: input.key,
        encrypted_value: input.encryptedValue,
        masked_preview: input.maskedPreview,
        environment: input.environment,
        is_mock: input.isMock,
        description: input.description,
        created_by: input.actorId,
        created_at: now,
        updated_at: now,
      })
      .select('id, agency_id, key, masked_preview, environment, is_mock, description, created_at, updated_at')
      .single();

    if (error || !inserted) throw new Error('Failed to store secret');
    return mapRowToMetadata(inserted as Record<string, any>);
  }

  async deleteById(agencyId: string, id: string): Promise<SecretMetadata | null> {
    const db = createServiceClient();
    const existing = await this.findById(agencyId, id);
    if (!existing) return null;
    await db.from('secrets_desk').delete().eq('agency_id', agencyId).eq('id', id);
    return existing;
  }

  async deleteByKeyAndEnv(
    agencyId: string,
    key: string,
    environment: SecretEnvironment,
  ): Promise<SecretMetadata | null> {
    const db = createServiceClient();
    const existing = await this.findByKeyAndEnv(agencyId, key, environment);
    if (!existing) return null;
    await db
      .from('secrets_desk')
      .delete()
      .eq('agency_id', agencyId)
      .eq('key', key)
      .eq('environment', environment);
    return existing;
  }

  async deleteMocks(agencyId: string): Promise<SecretMetadata[]> {
    const db = createServiceClient();
    const { data } = await db
      .from('secrets_desk')
      .select('id, agency_id, key, masked_preview, environment, is_mock, description, created_at, updated_at')
      .eq('agency_id', agencyId)
      .eq('is_mock', true);

    const rows = ((data ?? []) as Record<string, any>[]).map(mapRowToMetadata);
    if (rows.length > 0) {
      await db.from('secrets_desk').delete().eq('agency_id', agencyId).eq('is_mock', true);
    }
    return rows;
  }
}

const defaultStorage = new DatabaseSecretsDeskStorage();

function getStorageHolder(): { current: SecretsDeskStorage } {
  const g = globalThis as any;
  if (!g.__nexpulseSecretsDeskStorage) {
    g.__nexpulseSecretsDeskStorage = { current: defaultStorage };
  }
  return g.__nexpulseSecretsDeskStorage;
}

export function getSecretsDeskStorage(): SecretsDeskStorage {
  return getStorageHolder().current;
}

export function setSecretsDeskStorage(storage: SecretsDeskStorage) {
  getStorageHolder().current = storage;
  resetSecretsDeskCache();
}

interface CachedSecretEntry {
  id: string;
  agencyId: string;
  value: string;
  isMock: boolean;
  updatedAt: string;
}

interface DeskRuntimeCache {
  loaded: boolean;
  byKey: Map<string, Map<SecretEnvironment, CachedSecretEntry>>;
}

function getDeskCache(): DeskRuntimeCache {
  const g = globalThis as any;
  if (!g.__nexpulseSecretsDeskCache) {
    g.__nexpulseSecretsDeskCache = {
      loaded: false,
      byKey: new Map<string, Map<SecretEnvironment, CachedSecretEntry>>(),
    } satisfies DeskRuntimeCache;
  }
  return g.__nexpulseSecretsDeskCache as DeskRuntimeCache;
}

export function resetSecretsDeskCache() {
  const cache = getDeskCache();
  cache.loaded = false;
  cache.byKey.clear();
}

function allowEphemeralKeyWrap(): boolean {
  return isDemoMode() || Boolean(process.env.VITEST) || process.env.NODE_ENV !== 'production';
}

function buildContext(agencyId: string, key: string, environment: SecretEnvironment): string {
  return `secrets_desk:${agencyId}:${key}:${environment}`;
}

function putCacheEntry(key: string, env: SecretEnvironment, entry: CachedSecretEntry) {
  const cache = getDeskCache();
  let envMap = cache.byKey.get(key);
  if (!envMap) {
    envMap = new Map<SecretEnvironment, CachedSecretEntry>();
    cache.byKey.set(key, envMap);
  }
  envMap.set(env, entry);
  cache.loaded = true;
}

function evictCacheEntry(key: string, env: SecretEnvironment) {
  const cache = getDeskCache();
  const envMap = cache.byKey.get(key);
  if (!envMap) return;
  envMap.delete(env);
  if (envMap.size === 0) cache.byKey.delete(key);
}

export function resolveActiveEnvironment(): SecretEnvironment {
  const explicit = process.env.NEXPULSE_ENV?.trim().toLowerCase();
  if (explicit === 'dev' || explicit === 'demo' || explicit === 'staging' || explicit === 'prod') {
    return explicit;
  }
  if (isDemoMode()) return 'demo';
  if (process.env.NODE_ENV === 'production') {
    if (process.env.VERCEL_ENV === 'preview') return 'staging';
    return 'prod';
  }
  return 'dev';
}

export function isProdMockOverrideEnabled(): boolean {
  return process.env.ALLOW_PROD_MOCK_SECRETS === 'true';
}

export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production' && !isDemoMode();
}

export interface ProductionBootCheck {
  ok: boolean;
  environment: SecretEnvironment;
  demoMode: boolean;
  prodMockOverride: boolean;
  rootKeyMode: ReturnType<typeof getRootKeyStatus>['mode'];
  errors: string[];
  warnings: string[];
}

export function getProductionBootCheck(): ProductionBootCheck {
  const environment = resolveActiveEnvironment();
  const demo = isDemoMode();
  const prodMockOverride = isProdMockOverrideEnabled();
  const rootKeyStatus = getRootKeyStatus(allowEphemeralKeyWrap());
  const errors: string[] = [];
  const warnings: string[] = [];

  if (environment === 'prod' && !demo) {
    if (rootKeyStatus.mode !== 'external-env') {
      errors.push('NEXPULSE_ROOT_KEY must be set (>= 16 characters) in production.');
    }
    if (process.env.NEXT_PUBLIC_SUPABASE_URL && !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      errors.push('SUPABASE_SERVICE_ROLE_KEY is required when NEXT_PUBLIC_SUPABASE_URL is configured.');
    }
    if (prodMockOverride) {
      warnings.push('ALLOW_PROD_MOCK_SECRETS=true override is enabled in prod; disable before live customer traffic.');
    }
  } else if (demo && process.env.NODE_ENV === 'production') {
    warnings.push('Running in demo fallback mode without Supabase credentials.');
  }

  return {
    ok: errors.length === 0,
    environment,
    demoMode: demo,
    prodMockOverride,
    rootKeyMode: rootKeyStatus.mode,
    errors,
    warnings,
  };
}

export function assertProductionBootSafety(): ProductionBootCheck {
  const check = getProductionBootCheck();
  if (!check.ok) {
    throw new Error(`Production security check failed: ${check.errors.join(' ')}`);
  }
  return check;
}

function isMockAllowedForEnv(targetEnv: SecretEnvironment, explicitAllowMock?: boolean): boolean {
  // Block mock/demo secrets in prod unless explicit ALLOW_PROD_MOCK_SECRETS=true override is set
  if (targetEnv === 'prod') {
    return isProdMockOverrideEnabled() && explicitAllowMock !== false;
  }
  if (explicitAllowMock !== undefined) return explicitAllowMock;
  return targetEnv === 'demo' || isDemoMode() || process.env.SECRETS_DESK_ALLOW_MOCKS === 'true';
}

export async function warmSecretsCache(agencyId?: string): Promise<void> {
  const cache = getDeskCache();
  try {
    const rows = await getSecretsDeskStorage().listAllActiveForWarmup(agencyId);
    cache.byKey.clear();
    const allowEph = allowEphemeralKeyWrap();
    for (const row of rows) {
      try {
        const plain = envelopeDecrypt(row.encryptedValue, {
          context: buildContext(row.agencyId, row.key, row.environment),
          allowEphemeralFallback: allowEph,
        });
        putCacheEntry(row.key, row.environment, {
          id: row.id,
          agencyId: row.agencyId,
          value: plain,
          isMock: row.isMock,
          updatedAt: row.updatedAt,
        });
      } catch {
        // Skip unreadable ciphertext rather than crashing boot/unrelated requests
      }
    }
    cache.loaded = true;
  } catch {
    // Allow fallback to process.env when DB mock/table isn't mounted (e.g. isolated unit tests)
    cache.loaded = true;
  }
}

export interface GetSecretOptions {
  environment?: SecretEnvironment;
  allowMock?: boolean;
  skipEnv?: boolean;
  agencyId?: string;
}

export interface SecretResolutionResult {
  key: string;
  found: boolean;
  value: string | undefined;
  source: 'secrets-desk' | 'mock-demo' | 'env' | 'unset';
  environment: SecretEnvironment;
  isMock: boolean;
  secretId: string | null;
}

function resolveFromCacheAndEnv(key: string, options?: GetSecretOptions): SecretResolutionResult {
  const targetEnv = options?.environment ?? resolveActiveEnvironment();
  const mockAllowed = isMockAllowedForEnv(targetEnv, options?.allowMock);
  const cache = getDeskCache();
  const envMap = cache.byKey.get(key);

  // 1. Active Secrets Desk entry for the current/target environment
  const direct = envMap?.get(targetEnv);
  if (direct && (!direct.isMock || mockAllowed)) {
    return {
      key,
      found: true,
      value: direct.value,
      source: direct.isMock ? 'mock-demo' : 'secrets-desk',
      environment: targetEnv,
      isMock: direct.isMock,
      secretId: direct.id,
    };
  }

  // 2. Fallback to demo/mock secret ONLY when in demo/mock mode and never in prod
  if (mockAllowed && targetEnv !== 'demo') {
    const demoFallback = envMap?.get('demo');
    if (demoFallback) {
      return {
        key,
        found: true,
        value: demoFallback.value,
        source: 'mock-demo',
        environment: 'demo',
        isMock: demoFallback.isMock || true,
        secretId: demoFallback.id,
      };
    }
  }

  // 3. Fallback to process.env if configured
  if (!options?.skipEnv) {
    const envVal = process.env[key]?.trim();
    if (envVal) {
      return {
        key,
        found: true,
        value: envVal,
        source: 'env',
        environment: targetEnv,
        isMock: false,
        secretId: null,
      };
    }
  }

  return {
    key,
    found: false,
    value: undefined,
    source: 'unset',
    environment: targetEnv,
    isMock: false,
    secretId: null,
  };
}

/**
 * Central async secret resolver used by server routes & integrations.
 * Resolution order:
 * 1) Active Secrets Desk entry for current environment
 * 2) Demo/mock fallback ONLY when in demo/mock mode (strictly blocked in prod)
 * 3) process.env[key] fallback
 */
export async function getSecret(key: string, options?: GetSecretOptions): Promise<SecretResolutionResult> {
  const cache = getDeskCache();
  if (!cache.loaded) {
    await warmSecretsCache(options?.agencyId);
  }
  return resolveFromCacheAndEnv(key, options);
}

/**
 * Convenience async helper returning just the resolved secret string or undefined.
 */
export async function getSecretValue(key: string, options?: GetSecretOptions): Promise<string | undefined> {
  const res = await getSecret(key, options);
  return res.value;
}

/**
 * Synchronous secret resolver for low-level crypto helpers (e.g. token signing, OTP hashing).
 * Reads the warm Secrets Desk cache using the same precedence before falling back to process.env.
 */
export function getSecretSync(key: string, options?: GetSecretOptions): string | undefined {
  return resolveFromCacheAndEnv(key, options).value;
}

export function getSecretStatusSync(key: string, options?: GetSecretOptions): Omit<SecretResolutionResult, 'value'> {
  const res = resolveFromCacheAndEnv(key, options);
  return {
    key: res.key,
    found: res.found,
    source: res.source,
    environment: res.environment,
    isMock: res.isMock,
    secretId: res.secretId,
  };
}

export function getAppUrlSync(): string {
  return getSecretSync('NEXT_PUBLIC_APP_URL') || 'http://127.0.0.1:3000';
}

export function validateSecretKey(rawKey: string): { ok: true; key: string } | { ok: false; error: string } {
  const trimmed = rawKey.trim();
  if (!SECRET_KEY_REGEX.test(trimmed)) {
    return {
      ok: false,
      error: 'Secret key must be UPPERCASE_SNAKE_CASE (2-64 chars, start with A-Z, e.g. STRIPE_API_KEY).',
    };
  }
  return { ok: true, key: trimmed };
}

export async function listDeskSecrets(params: {
  agencyId: string;
  environment?: SecretEnvironment;
  includeMocks?: boolean;
}) {
  const items = await getSecretsDeskStorage().list(params);
  return {
    secrets: items,
    activeEnvironment: resolveActiveEnvironment(),
    demoMode: isDemoMode(),
    rootKeyStatus: getRootKeyStatus(allowEphemeralKeyWrap()),
    storageProvider: getSecretsDeskStorage().providerName,
    productionGuard: getProductionBootCheck(),
  };
}

export async function upsertDeskSecret(params: {
  agencyId: string;
  actorId: string;
  key: string;
  value: string;
  environment: SecretEnvironment;
  isMock?: boolean;
  description?: string | null;
}): Promise<SecretMetadata> {
  const keyCheck = validateSecretKey(params.key);
  if (!keyCheck.ok) throw new Error(keyCheck.error);

  const trimmedValue = params.value.trim();
  if (!trimmedValue) {
    throw new Error('Secret value cannot be empty.');
  }

  const isMock = Boolean(params.isMock);
  if (params.environment === 'prod' && isMock && !isProdMockOverrideEnabled()) {
    throw new Error('Mock secrets cannot be stored in prod unless ALLOW_PROD_MOCK_SECRETS=true is configured.');
  }

  const allowEph = allowEphemeralKeyWrap();
  const encryptedValue = envelopeEncrypt(trimmedValue, {
    keyId: 'secrets-desk-v1',
    context: buildContext(params.agencyId, keyCheck.key, params.environment),
    allowEphemeralFallback: allowEph,
  });

  const saved = await getSecretsDeskStorage().upsert({
    agencyId: params.agencyId,
    actorId: params.actorId,
    key: keyCheck.key,
    encryptedValue,
    maskedPreview: maskSecretFingerprint(trimmedValue),
    environment: params.environment,
    isMock,
    description: params.description?.trim() ? params.description.trim() : null,
  });

  putCacheEntry(keyCheck.key, params.environment, {
    id: saved.id,
    agencyId: params.agencyId,
    value: trimmedValue,
    isMock: saved.isMock,
    updatedAt: saved.updatedAt,
  });

  await safeAudit({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: 'secrets_desk.upserted',
    targetType: 'secrets_desk',
    targetId: saved.id,
    scope: params.environment,
    metadata: {
      key: saved.key,
      environment: saved.environment,
      isMock: saved.isMock,
      fingerprint: saved.fingerprint,
    },
  });

  return saved;
}

export async function revealDeskSecret(params: {
  agencyId: string;
  actorId: string;
  id: string;
}): Promise<{ id: string; key: string; environment: SecretEnvironment; value: string; isMock: boolean } | null> {
  const row = await getSecretsDeskStorage().findById(params.agencyId, params.id);
  if (!row) return null;

  const value = envelopeDecrypt(row.encryptedValue, {
    context: buildContext(row.agencyId, row.key, row.environment),
    allowEphemeralFallback: allowEphemeralKeyWrap(),
  });

  await safeAudit({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: 'secrets_desk.revealed',
    targetType: 'secrets_desk',
    targetId: row.id,
    scope: row.environment,
    reason: 'Developer explicitly inspected secret in Secrets Desk',
    metadata: {
      key: row.key,
      environment: row.environment,
      isMock: row.isMock,
      fingerprint: row.fingerprint,
    },
  });

  return {
    id: row.id,
    key: row.key,
    environment: row.environment,
    value,
    isMock: row.isMock,
  };
}

export async function deleteDeskSecret(params: {
  agencyId: string;
  actorId: string;
  id?: string;
  key?: string;
  environment?: SecretEnvironment;
}): Promise<SecretMetadata | null> {
  const storage = getSecretsDeskStorage();
  let deleted: SecretMetadata | null = null;

  if (params.id) {
    deleted = await storage.deleteById(params.agencyId, params.id);
  } else if (params.key && params.environment) {
    deleted = await storage.deleteByKeyAndEnv(params.agencyId, params.key.trim().toUpperCase(), params.environment);
  }

  if (!deleted) return null;

  evictCacheEntry(deleted.key, deleted.environment);

  // Also clear any legacy runtime-config in-memory override so deletion takes immediate effect
  const g = globalThis as any;
  const legacyOverrides = g.__nexpulseRuntimeEnv as Map<string, string> | undefined;
  if (legacyOverrides?.has(deleted.key)) {
    legacyOverrides.delete(deleted.key);
    delete process.env[deleted.key];
  }

  await safeAudit({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: 'secrets_desk.deleted',
    targetType: 'secrets_desk',
    targetId: deleted.id,
    scope: deleted.environment,
    metadata: {
      key: deleted.key,
      environment: deleted.environment,
      isMock: deleted.isMock,
    },
  });

  return deleted;
}

export interface MockSecretSeedItem {
  key: string;
  value: string;
  description: string;
}

function buildDemoMockSeeds(): MockSecretSeedItem[] {
  const randHex = (n = 16) => crypto.randomBytes(n).toString('hex');
  return [
    {
      key: 'STRIPE_API_KEY',
      value: `sk_test_mock_nexpulse_${randHex(12)}`,
      description: 'Mock Stripe test key for local billing sandbox & demos',
    },
    {
      key: 'CRON_SECRET',
      value: `nexpulse_demo_cron_${randHex(16)}`,
      description: 'Mock bearer token authorizing GET /api/cron/pulse in demo mode',
    },
    {
      key: 'APP_SIGNING_SECRET',
      value: `nexpulse_demo_sign_${randHex(24)}`,
      description: 'Mock HMAC key signing talent contract links, OTPs, and IP hashes',
    },
    {
      key: 'WHATSAPP_TOKEN',
      value: `EAAG_MOCK_TOKEN_${randHex(16)}`,
      description: 'Mock Meta Graph API bearer token (non-functional placeholder)',
    },
    {
      key: 'WHATSAPP_PHONE_NUMBER_ID',
      value: '109482710009999',
      description: 'Mock WhatsApp Business Phone Number ID for demo checks',
    },
    {
      key: 'WHATSAPP_VERIFY_TOKEN',
      value: `nexpulse_mock_verify_${randHex(10)}`,
      description: 'Mock webhook handshake verify token for /api/whatsapp/webhook',
    },
    {
      key: 'WHATSAPP_APP_SECRET',
      value: `mock_wa_app_secret_${randHex(16)}`,
      description: 'Mock Meta App Secret validating X-Hub-Signature-256 HMAC headers',
    },
    {
      key: 'MPESA_ENV',
      value: 'sandbox',
      description: 'Daraja sandbox target for demo payout rehearsals',
    },
    {
      key: 'MPESA_SHORTCODE',
      value: '600999',
      description: 'Safaricom Daraja sandbox B2C shortcode',
    },
    {
      key: 'MPESA_CONSUMER_KEY',
      value: `mock_daraja_ck_${randHex(10)}`,
      description: 'Mock Safaricom Daraja consumer key (non-functional placeholder)',
    },
    {
      key: 'MPESA_CONSUMER_SECRET',
      value: `mock_daraja_cs_${randHex(12)}`,
      description: 'Mock Safaricom Daraja consumer secret (non-functional placeholder)',
    },
    {
      key: 'MPESA_INITIATOR_NAME',
      value: 'NexpulseDemoB2C',
      description: 'Mock Daraja initiator operator username',
    },
    {
      key: 'MPESA_SECURITY_CREDENTIAL',
      value: `MOCK_RSA_CRED_${randHex(16)}`,
      description: 'Mock encrypted Daraja security credential placeholder',
    },
    {
      key: 'MPESA_CALLBACK_SECRET',
      value: `mock_mpesa_cb_${randHex(16)}`,
      description: 'Mock query secret (?s=...) guarding /api/mpesa/result and /timeout',
    },
    {
      key: 'NEXT_PUBLIC_APP_URL',
      value: 'http://127.0.0.1:3000',
      description: 'Local preview base URL for demo lookbook, portal, and contract links',
    },
    {
      key: 'OPENROUTER_API_KEY',
      value: `sk-or-v1-mock-${randHex(18)}`,
      description: 'Mock OpenRouter bearer key for openrouter/free & :free route testing',
    },
    {
      key: 'GEMINI_API_KEY',
      value: `AIzaSyMOCK_${randHex(14)}`,
      description: 'Mock Gemini API key placeholder for local dev/demo handshakes',
    },
    {
      key: 'AI_API_KEY',
      value: `nx_oss_mock_${randHex(16)}`,
      description: 'Mock OpenAI-compatible provider API key placeholder',
    },
    {
      key: 'AI_BASE_URL',
      value: 'https://openrouter.ai/api/v1',
      description: 'OpenAI-compatible base endpoint for OSS / OpenRouter handshakes',
    },
    {
      key: 'OLLAMA_BASE_URL',
      value: 'http://127.0.0.1:11434',
      description: 'Local Ollama runtime URL for zero-key development handshakes',
    },
  ];
}

export async function seedMockSecrets(params: {
  agencyId: string;
  actorId: string;
}): Promise<{ seeded: SecretMetadata[]; skippedExistingReal: string[] }> {
  if (resolveActiveEnvironment() === 'prod' && !isProdMockOverrideEnabled()) {
    throw new Error('Seeding mock secrets is blocked in prod unless ALLOW_PROD_MOCK_SECRETS=true.');
  }
  const storage = getSecretsDeskStorage();
  const seeds = buildDemoMockSeeds();
  const seeded: SecretMetadata[] = [];
  const skippedExistingReal: string[] = [];

  for (const item of seeds) {
    // Preserve any real (isMock: false) secret already configured in demo env
    const existing = await storage.findByKeyAndEnv(params.agencyId, item.key, 'demo');
    if (existing && !existing.isMock) {
      skippedExistingReal.push(item.key);
      continue;
    }

    const saved = await upsertDeskSecret({
      agencyId: params.agencyId,
      actorId: params.actorId,
      key: item.key,
      value: item.value,
      environment: 'demo',
      isMock: true,
      description: item.description,
    });
    seeded.push(saved);
  }

  await safeAudit({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: 'secrets_desk.mocks_seeded',
    targetType: 'secrets_desk',
    targetId: params.agencyId,
    scope: 'demo',
    metadata: {
      seededCount: seeded.length,
      skippedRealCount: skippedExistingReal.length,
    },
  });

  return { seeded, skippedExistingReal };
}

export async function clearMockSecrets(params: {
  agencyId: string;
  actorId: string;
}): Promise<{ clearedCount: number; clearedKeys: string[] }> {
  const deletedRows = await getSecretsDeskStorage().deleteMocks(params.agencyId);
  for (const row of deletedRows) {
    evictCacheEntry(row.key, row.environment);
  }

  await safeAudit({
    agencyId: params.agencyId,
    actorId: params.actorId,
    action: 'secrets_desk.mocks_cleared',
    targetType: 'secrets_desk',
    targetId: params.agencyId,
    scope: 'demo',
    metadata: {
      clearedCount: deletedRows.length,
      keys: deletedRows.map(r => `${r.key}@${r.environment}`),
    },
  });

  return {
    clearedCount: deletedRows.length,
    clearedKeys: deletedRows.map(r => r.key),
  };
}
