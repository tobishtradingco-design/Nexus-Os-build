import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearMockSecrets,
  deleteDeskSecret,
  getSecret,
  getSecretSync,
  getSecretsDeskStorage,
  listDeskSecrets,
  resetSecretsDeskCache,
  seedMockSecrets,
  setSecretsDeskStorage,
  upsertDeskSecret,
  validateSecretKey,
  type SecretEnvironment,
  type SecretMetadata,
  type SecretsDeskStorage,
  type StoredSecretRecord,
} from '@/modules/secrets/desk';

class MemoryVaultStorage implements SecretsDeskStorage {
  readonly providerName = 'memory-test-vault';
  rows: StoredSecretRecord[] = [];

  async list(filter: { agencyId: string; environment?: SecretEnvironment; includeMocks?: boolean }): Promise<SecretMetadata[]> {
    return this.rows
      .filter(r => r.agencyId === filter.agencyId)
      .filter(r => !filter.environment || r.environment === filter.environment)
      .filter(r => filter.includeMocks !== false || !r.isMock)
      .map(({ encryptedValue: _enc, agencyId: _ag, ...meta }) => meta);
  }

  async findById(agencyId: string, id: string): Promise<StoredSecretRecord | null> {
    return this.rows.find(r => r.agencyId === agencyId && r.id === id) ?? null;
  }

  async findByKeyAndEnv(agencyId: string, key: string, environment: SecretEnvironment): Promise<StoredSecretRecord | null> {
    return this.rows.find(r => r.agencyId === agencyId && r.key === key && r.environment === environment) ?? null;
  }

  async listAllActiveForWarmup(agencyId?: string): Promise<StoredSecretRecord[]> {
    return agencyId ? this.rows.filter(r => r.agencyId === agencyId) : [...this.rows];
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
    const now = new Date().toISOString();
    const idx = this.rows.findIndex(
      r => r.agencyId === input.agencyId && r.key === input.key && r.environment === input.environment,
    );
    if (idx >= 0) {
      this.rows[idx] = {
        ...this.rows[idx],
        encryptedValue: input.encryptedValue,
        fingerprint: input.maskedPreview,
        isMock: input.isMock,
        description: input.description,
        updatedAt: now,
      };
      const { encryptedValue: _enc, agencyId: _ag, ...meta } = this.rows[idx];
      return meta;
    }
    const rec: StoredSecretRecord = {
      id: `sec-${this.rows.length + 1}`,
      agencyId: input.agencyId,
      key: input.key,
      encryptedValue: input.encryptedValue,
      maskedValue: '••••••••',
      fingerprint: input.maskedPreview,
      environment: input.environment,
      isMock: input.isMock,
      description: input.description,
      createdAt: now,
      updatedAt: now,
    };
    this.rows.push(rec);
    const { encryptedValue: _enc, agencyId: _ag, ...meta } = rec;
    return meta;
  }

  async deleteById(agencyId: string, id: string): Promise<SecretMetadata | null> {
    const idx = this.rows.findIndex(r => r.agencyId === agencyId && r.id === id);
    if (idx < 0) return null;
    const [removed] = this.rows.splice(idx, 1);
    const { encryptedValue: _enc, agencyId: _ag, ...meta } = removed;
    return meta;
  }

  async deleteByKeyAndEnv(agencyId: string, key: string, environment: SecretEnvironment): Promise<SecretMetadata | null> {
    const idx = this.rows.findIndex(
      r => r.agencyId === agencyId && r.key === key && r.environment === environment,
    );
    if (idx < 0) return null;
    const [removed] = this.rows.splice(idx, 1);
    const { encryptedValue: _enc, agencyId: _ag, ...meta } = removed;
    return meta;
  }

  async deleteMocks(agencyId: string): Promise<SecretMetadata[]> {
    const removed = this.rows.filter(r => r.agencyId === agencyId && r.isMock);
    this.rows = this.rows.filter(r => !(r.agencyId === agencyId && r.isMock));
    return removed.map(({ encryptedValue: _enc, agencyId: _ag, ...meta }) => meta);
  }
}

const AGENCY = '00000000-0000-0000-0000-000000000001';
const ACTOR = '90000000-0000-0000-0000-000000000001';
const ORIGINAL_STORAGE = getSecretsDeskStorage();
const PREV_STRIPE = process.env.STRIPE_API_KEY;
const PREV_ROOT_KEY = process.env.NEXPULSE_ROOT_KEY;

let vault: MemoryVaultStorage;

beforeEach(() => {
  process.env.NEXPULSE_ROOT_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  vault = new MemoryVaultStorage();
  setSecretsDeskStorage(vault);
  resetSecretsDeskCache();
  delete process.env.STRIPE_API_KEY;
});

afterEach(() => {
  setSecretsDeskStorage(ORIGINAL_STORAGE);
  resetSecretsDeskCache();
  if (PREV_STRIPE === undefined) delete process.env.STRIPE_API_KEY;
  else process.env.STRIPE_API_KEY = PREV_STRIPE;
  if (PREV_ROOT_KEY === undefined) delete process.env.NEXPULSE_ROOT_KEY;
  else process.env.NEXPULSE_ROOT_KEY = PREV_ROOT_KEY;
});

describe('Secrets Desk storage, validation, mock mode & resolver precedence', () => {
  it('enforces UPPERCASE_SNAKE_CASE key naming rules', () => {
    expect(validateSecretKey('STRIPE_API_KEY')).toEqual({ ok: true, key: 'STRIPE_API_KEY' });
    expect(validateSecretKey('MPESA_CALLBACK_SECRET_V2').ok).toBe(true);
    expect(validateSecretKey('stripe_api_key').ok).toBe(false);
    expect(validateSecretKey('1_BAD_KEY').ok).toBe(false);
    expect(validateSecretKey('BAD-KEY').ok).toBe(false);
    expect(validateSecretKey('A').ok).toBe(false);
  });

  it('encrypts secret values at rest and returns only masked metadata on list', async () => {
    const raw = 'sk_live_super_secret_987654321';
    await upsertDeskSecret({
      agencyId: AGENCY,
      actorId: ACTOR,
      key: 'STRIPE_API_KEY',
      value: raw,
      environment: 'staging',
      isMock: false,
      description: 'Stripe billing key',
    });

    // Stored ciphertext never exposes plaintext
    expect(vault.rows).toHaveLength(1);
    expect(vault.rows[0].encryptedValue).not.toContain(raw);
    expect(vault.rows[0].encryptedValue).toContain('aes-256-gcm');

    // Listing never includes plaintext
    const list = await listDeskSecrets({ agencyId: AGENCY });
    expect(list.secrets).toHaveLength(1);
    expect(list.secrets[0].maskedValue).toBe('••••••••');
    expect(JSON.stringify(list)).not.toContain(raw);
  });

  it('follows resolution order: env secret -> demo/mock fallback outside prod -> process.env fallback', async () => {
    process.env.STRIPE_API_KEY = 'sk_from_process_env';

    // Without desk entries, falls back to process.env
    const envOnly = await getSecret('STRIPE_API_KEY', { environment: 'staging' });
    expect(envOnly.source).toBe('env');
    expect(envOnly.value).toBe('sk_from_process_env');

    // Adding a demo mock entry resolves when mock mode is allowed in staging/dev, NOT in prod
    await upsertDeskSecret({
      agencyId: AGENCY,
      actorId: ACTOR,
      key: 'STRIPE_API_KEY',
      value: 'sk_mock_demo_only',
      environment: 'demo',
      isMock: true,
    });

    const stagingWithMock = await getSecret('STRIPE_API_KEY', { environment: 'staging', allowMock: true });
    expect(stagingWithMock.source).toBe('mock-demo');
    expect(stagingWithMock.value).toBe('sk_mock_demo_only');
    expect(stagingWithMock.isMock).toBe(true);

    // CRITICAL: prod ignores demo/mock entries even if allowMock=true is passed
    const prodBlockedMock = await getSecret('STRIPE_API_KEY', { environment: 'prod', allowMock: true });
    expect(prodBlockedMock.source).toBe('env');
    expect(prodBlockedMock.value).toBe('sk_from_process_env');
    expect(prodBlockedMock.isMock).toBe(false);

    // Active Secrets Desk entry in staging overrides demo mock & process.env
    const saved = await upsertDeskSecret({
      agencyId: AGENCY,
      actorId: ACTOR,
      key: 'STRIPE_API_KEY',
      value: 'sk_staging_override',
      environment: 'staging',
      isMock: false,
    });
    const resolved = await getSecret('STRIPE_API_KEY', { environment: 'staging', allowMock: true });
    expect(resolved.source).toBe('secrets-desk');
    expect(resolved.value).toBe('sk_staging_override');
    expect(getSecretSync('STRIPE_API_KEY', { environment: 'staging' })).toBe('sk_staging_override');

    // Deleting immediately removes from active runtime cache
    await deleteDeskSecret({ agencyId: AGENCY, actorId: ACTOR, id: saved.id });
    const afterDelete = await getSecret('STRIPE_API_KEY', { environment: 'staging', allowMock: false });
    expect(afterDelete.source).toBe('env');
    expect(afterDelete.value).toBe('sk_from_process_env');
  });

  it('forbids storing mock secrets in prod and isolates seed/clear mock operations from real secrets', async () => {
    await expect(
      upsertDeskSecret({
        agencyId: AGENCY,
        actorId: ACTOR,
        key: 'STRIPE_API_KEY',
        value: 'mock_value_not_allowed',
        environment: 'prod',
        isMock: true,
      }),
    ).rejects.toThrow(/prod/i);

    // Real secret in dev & real secret in demo
    await upsertDeskSecret({
      agencyId: AGENCY,
      actorId: ACTOR,
      key: 'CUSTOM_REAL_KEY',
      value: 'real_value_123456',
      environment: 'dev',
      isMock: false,
    });
    await upsertDeskSecret({
      agencyId: AGENCY,
      actorId: ACTOR,
      key: 'STRIPE_API_KEY',
      value: 'sk_real_preserved_demo',
      environment: 'demo',
      isMock: false,
    });

    // Seed mocks adds mock keys without overwriting real STRIPE_API_KEY
    const seedRes = await seedMockSecrets({ agencyId: AGENCY, actorId: ACTOR });
    expect(seedRes.seeded.length).toBeGreaterThanOrEqual(10);
    expect(seedRes.skippedExistingReal).toContain('STRIPE_API_KEY');

    const stripeVal = await getSecret('STRIPE_API_KEY', { environment: 'demo' });
    expect(stripeVal.value).toBe('sk_real_preserved_demo');
    expect(stripeVal.isMock).toBe(false);

    // Clear mocks wipes all isMock=true entries while keeping both real entries untouched
    const cleared = await clearMockSecrets({ agencyId: AGENCY, actorId: ACTOR });
    expect(cleared.clearedCount).toBe(seedRes.seeded.length);

    const remaining = await listDeskSecrets({ agencyId: AGENCY });
    expect(remaining.secrets.map(s => s.key).sort()).toEqual(['CUSTOM_REAL_KEY', 'STRIPE_API_KEY']);
    expect(await getSecret('CRON_SECRET', { environment: 'demo', skipEnv: true })).toMatchObject({
      found: false,
      value: undefined,
    });
  });
});
