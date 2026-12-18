import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  session: null as any,
  allow: vi.fn(),
  mockClient: null as any,
}));

vi.mock('@/lib/db.server', () => ({
  createServiceClient: () => m.mockClient,
}));
vi.mock('@/lib/ratelimit', async () => {
  const actual = await vi.importActual<typeof import('@/lib/ratelimit')>('@/lib/ratelimit');
  return { ...actual, allow: m.allow };
});
vi.mock('@/lib/auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/rbac')>('@/lib/rbac');
  return {
    guard: async (perm: any) => {
      if (!m.session) {
        return { error: new Response(JSON.stringify({ error: 'Unauthenticated' }), { status: 401 }) };
      }
      if (!actual.can(m.session.role, perm)) {
        return { error: new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 }) };
      }
      return { user: m.session };
    },
  };
});
vi.mock('@/modules/attendance/pulse-scheduler', () => ({
  runPulseTick: vi.fn(async () => ({ checked: 2, sent: 1 })),
}));
vi.mock('@/modules/ops/sweeps', () => ({
  runSweeps: vi.fn(async () => ({ noShows: 0, promoted: 0, reminders: 0 })),
  runHourly: vi.fn(async () => ({ scored: 0 })),
}));
vi.mock('@/modules/maintenance/prune', () => ({
  pruneExpired: vi.fn(async () => true),
}));

import { createMockSupabaseClient, DEMO_USERS } from '@/lib/mock-supabase';
import { resetSecretsDeskCache } from '@/modules/secrets/desk';
import { DELETE as deleteSecret, GET as listSecrets, POST as mutateSecrets } from '@/app/api/admin/secrets-desk/route';
import { POST as revealSecret } from '@/app/api/admin/secrets-desk/[id]/reveal/route';
import { GET as runCron } from '@/app/api/cron/pulse/route';
import { GET as verifyWhatsappWebhook } from '@/app/api/whatsapp/webhook/route';

const PREV_CRON = process.env.CRON_SECRET;
const PREV_WA_VERIFY = process.env.WHATSAPP_VERIFY_TOKEN;
const PREV_ROOT_KEY = process.env.NEXPULSE_ROOT_KEY;
const PREV_ENV = process.env.NEXPULSE_ENV;

beforeEach(() => {
  delete (globalThis as any).__nexpulseMockDb;
  delete (globalThis as any).__nexpulseRuntimeEnv;
  resetSecretsDeskCache();
  delete process.env.CRON_SECRET;
  delete process.env.WHATSAPP_VERIFY_TOKEN;
  process.env.NEXPULSE_ENV = 'demo';
  process.env.NEXPULSE_ROOT_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  m.allow.mockResolvedValue(true);
  m.mockClient = createMockSupabaseClient(DEMO_USERS.owner);
  m.session = {
    id: DEMO_USERS.owner.id,
    agencyId: DEMO_USERS.owner.agencyId,
    role: 'owner',
    fullName: DEMO_USERS.owner.fullName,
  };
});

afterEach(() => {
  resetSecretsDeskCache();
  if (PREV_CRON === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = PREV_CRON;
  if (PREV_WA_VERIFY === undefined) delete process.env.WHATSAPP_VERIFY_TOKEN;
  else process.env.WHATSAPP_VERIFY_TOKEN = PREV_WA_VERIFY;
  if (PREV_ROOT_KEY === undefined) delete process.env.NEXPULSE_ROOT_KEY;
  else process.env.NEXPULSE_ROOT_KEY = PREV_ROOT_KEY;
  if (PREV_ENV === undefined) delete process.env.NEXPULSE_ENV;
  else process.env.NEXPULSE_ENV = PREV_ENV;
});

describe('Secrets Desk API RBAC & live runtime resolution integration', () => {
  it('enforces RBAC: rejects unauthenticated, manager, and auditor writes', async () => {
    m.session = null;
    expect((await listSecrets(new NextRequest('http://localhost/api/admin/secrets-desk'))).status).toBe(401);

    m.session = { id: 'mgr-1', agencyId: DEMO_USERS.owner.agencyId, role: 'manager', fullName: 'Brian' };
    expect((await listSecrets(new NextRequest('http://localhost/api/admin/secrets-desk'))).status).toBe(403);

    m.session = { id: 'aud-1', agencyId: DEMO_USERS.owner.agencyId, role: 'auditor', fullName: 'Grace' };
    expect((await listSecrets(new NextRequest('http://localhost/api/admin/secrets-desk'))).status).toBe(200);
    const audWrite = await mutateSecrets(
      new NextRequest('http://localhost/api/admin/secrets-desk', {
        method: 'POST',
        body: JSON.stringify({ action: 'seed_mocks' }),
      }),
    );
    expect(audWrite.status).toBe(403);
  });

  it('activates newly created CRON_SECRET on live cron route and revokes immediately on delete', async () => {
    const customCronSecret = 'nexpulse_live_desk_cron_secret_1234567890';

    // 1. Before adding secret, cron rejects requests
    const preRes = await runCron(
      new NextRequest('http://localhost/api/cron/pulse', {
        headers: { authorization: `Bearer ${customCronSecret}` },
      }),
    );
    expect(preRes.status).toBe(401);

    // 2. Add CRON_SECRET via Secrets Desk POST API
    const createRes = await mutateSecrets(
      new NextRequest('http://localhost/api/admin/secrets-desk', {
        method: 'POST',
        body: JSON.stringify({
          action: 'upsert',
          key: 'CRON_SECRET',
          value: customCronSecret,
          environment: 'demo',
          isMock: false,
          description: 'Runtime cron token',
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const createdJson = await createRes.json();
    expect(createdJson.secret.key).toBe('CRON_SECRET');
    expect(createdJson.secret.maskedValue).toBe('••••••••');
    expect(JSON.stringify(createdJson)).not.toContain(customCronSecret);

    // 3. List endpoint masks value cleanly
    const listRes = await listSecrets(new NextRequest('http://localhost/api/admin/secrets-desk'));
    const listJson = await listRes.json();
    expect(JSON.stringify(listJson)).not.toContain(customCronSecret);
    expect(listJson.secrets).toHaveLength(1);

    // 4. Live cron route now authenticates with the Secrets Desk secret
    const okCronRes = await runCron(
      new NextRequest('http://localhost/api/cron/pulse', {
        headers: { authorization: `Bearer ${customCronSecret}` },
      }),
    );
    expect(okCronRes.status).toBe(200);

    // 5. Explicit reveal decrypts on demand & audits without exposing value in audit metadata
    const revRes = await revealSecret(
      new NextRequest(`http://localhost/api/admin/secrets-desk/${createdJson.secret.id}/reveal`, { method: 'POST' }),
      { params: Promise.resolve({ id: createdJson.secret.id }) },
    );
    expect(revRes.status).toBe(200);
    const revJson = await revRes.json();
    expect(revJson.secret.value).toBe(customCronSecret);

    // Verify audit log never leaked secret value
    const { data: auditEvents } = await m.mockClient.from('admin_action_events').select('*');
    expect(JSON.stringify(auditEvents)).not.toContain(customCronSecret);

    // 6. Delete secret via DELETE API -> cron rejects immediately
    const delRes = await deleteSecret(
      new NextRequest(`http://localhost/api/admin/secrets-desk?id=${createdJson.secret.id}`, {
        method: 'DELETE',
      }),
    );
    expect(delRes.status).toBe(200);

    const postDeleteCron = await runCron(
      new NextRequest('http://localhost/api/cron/pulse', {
        headers: { authorization: `Bearer ${customCronSecret}` },
      }),
    );
    expect(postDeleteCron.status).toBe(401);
  });

  it('seeds mock secrets for live WhatsApp verification and clears mocks cleanly without removing real secrets', async () => {
    // Store one real secret first
    const realRes = await mutateSecrets(
      new NextRequest('http://localhost/api/admin/secrets-desk', {
        method: 'POST',
        body: JSON.stringify({
          action: 'upsert',
          key: 'STRIPE_API_KEY',
          value: 'sk_live_real_key_keep_me',
          environment: 'demo',
          isMock: false,
          description: 'Real key',
        }),
      }),
    );
    expect(realRes.status).toBe(201);

    // Seed mock secrets
    const seedRes = await mutateSecrets(
      new NextRequest('http://localhost/api/admin/secrets-desk', {
        method: 'POST',
        body: JSON.stringify({ action: 'seed_mocks' }),
      }),
    );
    expect(seedRes.status).toBe(200);
    const seedJson = await seedRes.json();
    expect(seedJson.seededCount).toBeGreaterThanOrEqual(10);
    expect(seedJson.skippedExistingReal).toContain('STRIPE_API_KEY');

    // Reveal the seeded mock WHATSAPP_VERIFY_TOKEN to verify live webhook accepts it
    const waMock = seedJson.seeded.find((s: any) => s.key === 'WHATSAPP_VERIFY_TOKEN');
    expect(waMock).toBeDefined();
    const waReveal = await revealSecret(
      new NextRequest(`http://localhost/api/admin/secrets-desk/${waMock.id}/reveal`, { method: 'POST' }),
      { params: Promise.resolve({ id: waMock.id }) },
    );
    const waToken = (await waReveal.json()).secret.value;

    const webhookRes = await verifyWhatsappWebhook(
      new NextRequest(`http://localhost/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(waToken)}&hub.challenge=chal_123`),
    );
    expect(webhookRes.status).toBe(200);
    expect(await webhookRes.text()).toBe('chal_123');

    // Clear mocks -> removes mock secrets, preserves real STRIPE_API_KEY, and invalidates mock webhook token
    const clearRes = await mutateSecrets(
      new NextRequest('http://localhost/api/admin/secrets-desk', {
        method: 'POST',
        body: JSON.stringify({ action: 'clear_mocks' }),
      }),
    );
    expect(clearRes.status).toBe(200);
    const clearJson = await clearRes.json();
    expect(clearJson.clearedCount).toBe(seedJson.seededCount);

    const postClearWebhook = await verifyWhatsappWebhook(
      new NextRequest(`http://localhost/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(waToken)}&hub.challenge=chal_123`),
    );
    expect(postClearWebhook.status).toBe(403);

    const listRes = await listSecrets(new NextRequest('http://localhost/api/admin/secrets-desk'));
    const remaining = (await listRes.json()).secrets;
    expect(remaining).toHaveLength(1);
    expect(remaining[0].key).toBe('STRIPE_API_KEY');
    expect(remaining[0].isMock).toBe(false);
  });
});
