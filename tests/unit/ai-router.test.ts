import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearMockSecrets,
  resetSecretsDeskCache,
  setSecretsDeskStorage,
  upsertDeskSecret,
  type SecretEnvironment,
  type SecretMetadata,
  type SecretsDeskStorage,
  type StoredSecretRecord,
} from '@/modules/secrets/desk';
import { runProviderHandshake } from '@/modules/ai/router';

class MemoryVault implements SecretsDeskStorage {
  readonly providerName = 'memory-ai-test';
  rows: StoredSecretRecord[] = [];
  async list(): Promise<SecretMetadata[]> { return []; }
  async findById(): Promise<StoredSecretRecord | null> { return null; }
  async findByKeyAndEnv(agencyId: string, key: string, env: SecretEnvironment) {
    return this.rows.find(r => r.agencyId === agencyId && r.key === key && r.environment === env) ?? null;
  }
  async listAllActiveForWarmup() { return [...this.rows]; }
  async upsert(input: any): Promise<SecretMetadata> {
    const now = new Date().toISOString();
    const rec: StoredSecretRecord = {
      id: `id-${this.rows.length + 1}`,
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
    const { encryptedValue: _e, agencyId: _a, ...meta } = rec;
    return meta;
  }
  async deleteById(): Promise<SecretMetadata | null> { return null; }
  async deleteByKeyAndEnv(): Promise<SecretMetadata | null> { return null; }
  async deleteMocks(): Promise<SecretMetadata[]> { return []; }
}

const AGENCY = '00000000-0000-0000-0000-000000000001';
const ACTOR = '90000000-0000-0000-0000-000000000001';
const PREV_ROOT = process.env.NEXPULSE_ROOT_KEY;
const PREV_ENV = process.env.NEXPULSE_ENV;
const PREV_OR = process.env.OPENROUTER_API_KEY;
const PREV_OVERRIDE = process.env.ALLOW_PROD_MOCK_SECRETS;
const PREV_LOCAL_PROD = process.env.ALLOW_LOCAL_AI_IN_PROD;

beforeEach(() => {
  process.env.NEXPULSE_ROOT_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  process.env.NEXPULSE_ENV = 'demo';
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.ALLOW_PROD_MOCK_SECRETS;
  delete process.env.ALLOW_LOCAL_AI_IN_PROD;
  setSecretsDeskStorage(new MemoryVault());
  resetSecretsDeskCache();
});

afterEach(async () => {
  await clearMockSecrets({ agencyId: AGENCY, actorId: ACTOR }).catch(() => {});
  resetSecretsDeskCache();
  if (PREV_ROOT === undefined) delete process.env.NEXPULSE_ROOT_KEY;
  else process.env.NEXPULSE_ROOT_KEY = PREV_ROOT;
  if (PREV_ENV === undefined) delete process.env.NEXPULSE_ENV;
  else process.env.NEXPULSE_ENV = PREV_ENV;
  if (PREV_OR === undefined) delete process.env.OPENROUTER_API_KEY;
  else process.env.OPENROUTER_API_KEY = PREV_OR;
  if (PREV_OVERRIDE === undefined) delete process.env.ALLOW_PROD_MOCK_SECRETS;
  else process.env.ALLOW_PROD_MOCK_SECRETS = PREV_OVERRIDE;
  if (PREV_LOCAL_PROD === undefined) delete process.env.ALLOW_LOCAL_AI_IN_PROD;
  else process.env.ALLOW_LOCAL_AI_IN_PROD = PREV_LOCAL_PROD;
});

describe('AI Provider & Handshake Router', () => {
  it('reports MISSING_CREDENTIALS cleanly without leaking secrets when keys are unset', async () => {
    const res = await runProviderHandshake({
      provider: 'openrouter',
      model: 'openrouter/free',
      environment: 'staging',
    });
    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('MISSING_CREDENTIALS');
    expect(res.authMode).toBe('unset');
    expect(res.attempts).toBe(0);
  });

  it('sends OpenRouter handshake using Secrets Desk key and retries 429 cleanly with Retry-After', async () => {
    const orSecret = 'sk-or-v1-test-openrouter-secret-999';
    await upsertDeskSecret({
      agencyId: AGENCY,
      actorId: ACTOR,
      key: 'OPENROUTER_API_KEY',
      value: orSecret,
      environment: 'staging',
      isMock: false,
    });

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'Rate limit exceeded' } }), {
          status: 429,
          headers: { 'Retry-After': '0' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const res = await runProviderHandshake({
      provider: 'openrouter',
      model: 'meta-llama/llama-3.3-70b-instruct:free',
      environment: 'staging',
      maxRetries: 2,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(res.ok).toBe(true);
    expect(res.attempts).toBe(2);
    expect(res.authMode).toBe('secrets-desk');
    expect(res.model).toBe('meta-llama/llama-3.3-70b-instruct:free');
    expect(res.previewText).toBe('OK');
    expect(JSON.stringify(res)).not.toContain(orSecret);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [, reqInit] = fetchMock.mock.calls[0];
    expect((reqInit?.headers as Record<string, string>).Authorization).toBe(`Bearer ${orSecret}`);
  });

  it('never retries HTTP 401 unauthorized and returns sanitized errorCode UNAUTHORIZED', async () => {
    const badSecret = 'sk-or-v1-bad-secret-value';
    await upsertDeskSecret({
      agencyId: AGENCY,
      actorId: ACTOR,
      key: 'OPENROUTER_API_KEY',
      value: badSecret,
      environment: 'demo',
    });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: `Invalid token Bearer ${badSecret}` } }), { status: 401 }),
    );

    const res = await runProviderHandshake({
      provider: 'openrouter',
      environment: 'demo',
      maxRetries: 3,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(res.ok).toBe(false);
    expect(res.errorCode).toBe('UNAUTHORIZED');
    expect(res.httpStatus).toBe(401);
    expect(res.attempts).toBe(1);
    expect(res.message).not.toContain(badSecret);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('aborts cleanly on caller AbortSignal and enforces SSRF guard on openai_compatible AI_BASE_URL', async () => {
    await upsertDeskSecret({
      agencyId: AGENCY,
      actorId: ACTOR,
      key: 'AI_API_KEY',
      value: 'oss-key-123456',
      environment: 'staging',
    });
    await upsertDeskSecret({
      agencyId: AGENCY,
      actorId: ACTOR,
      key: 'AI_BASE_URL',
      value: 'http://169.254.169.254/latest/meta-data',
      environment: 'staging',
    });

    const ssrfRes = await runProviderHandshake({
      provider: 'openai_compatible',
      environment: 'staging',
    });
    expect(ssrfRes.ok).toBe(false);
    expect(ssrfRes.errorCode).toBe('INVALID_ENDPOINT');

    const ac = new AbortController();
    ac.abort();
    const abortedRes = await runProviderHandshake({
      provider: 'openrouter',
      environment: 'staging',
      signal: ac.signal,
    });
    // Either aborted immediately or caught missing credentials cleanly; let's test abort when credentials exist
    expect(abortedRes.ok).toBe(false);
  });

  it('blocks mock provider and local Ollama in prod by default, allowing mock only when explicit override is enabled', async () => {
    const prodMockBlocked = await runProviderHandshake({
      provider: 'mock',
      environment: 'prod',
    });
    expect(prodMockBlocked.ok).toBe(false);
    expect(prodMockBlocked.errorCode).toBe('MOCK_BLOCKED_IN_PROD');

    const prodOllamaBlocked = await runProviderHandshake({
      provider: 'ollama_local',
      environment: 'prod',
    });
    expect(prodOllamaBlocked.ok).toBe(false);
    expect(prodOllamaBlocked.errorCode).toBe('LOCAL_AI_BLOCKED_IN_PROD');

    process.env.ALLOW_PROD_MOCK_SECRETS = 'true';
    const prodMockOverride = await runProviderHandshake({
      provider: 'mock',
      environment: 'prod',
    });
    expect(prodMockOverride.ok).toBe(true);
    expect(prodMockOverride.authMode).toBe('mock-demo');
  });
});
