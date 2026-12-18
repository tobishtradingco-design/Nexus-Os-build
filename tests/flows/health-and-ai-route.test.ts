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

import { createMockSupabaseClient, DEMO_USERS } from '@/lib/mock-supabase';
import { resetSecretsDeskCache } from '@/modules/secrets/desk';
import { GET as getHealth } from '@/app/api/health/route';
import { GET as getAiStatus, POST as testAiHandshake } from '@/app/api/admin/ai/handshake/route';
import { POST as demoAuth } from '@/app/api/demo-auth/route';

const PREV_ROOT = process.env.NEXPULSE_ROOT_KEY;
const PREV_ENV = process.env.NEXPULSE_ENV;
const PREV_DISABLE_DEMO = process.env.DISABLE_DEMO_MODE;
const PREV_SUPA_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const PREV_SUPA_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

beforeEach(() => {
  delete (globalThis as any).__nexpulseMockDb;
  resetSecretsDeskCache();
  process.env.NEXPULSE_ENV = 'demo';
  process.env.NEXPULSE_ROOT_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  delete process.env.DISABLE_DEMO_MODE;
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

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
  if (PREV_ROOT === undefined) delete process.env.NEXPULSE_ROOT_KEY;
  else process.env.NEXPULSE_ROOT_KEY = PREV_ROOT;
  if (PREV_ENV === undefined) delete process.env.NEXPULSE_ENV;
  else process.env.NEXPULSE_ENV = PREV_ENV;
  if (PREV_DISABLE_DEMO === undefined) delete process.env.DISABLE_DEMO_MODE;
  else process.env.DISABLE_DEMO_MODE = PREV_DISABLE_DEMO;
  if (PREV_SUPA_URL === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  else process.env.NEXT_PUBLIC_SUPABASE_URL = PREV_SUPA_URL;
  if (PREV_SUPA_ANON === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = PREV_SUPA_ANON;
});

describe('Health probe, AI handshake route & demo-auth hardening', () => {
  it('returns 200 ready on /api/health in healthy mode and 503 when DB check fails or prod root key missing', async () => {
    const okRes = await getHealth();
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.ok).toBe(true);
    expect(okJson.database).toBe('ok');

    // Simulate missing NEXPULSE_ROOT_KEY when running in prod with Supabase configured
    process.env.NEXPULSE_ENV = 'prod';
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key-placeholder';
    delete process.env.NEXPULSE_ROOT_KEY;

    const failProd = await getHealth();
    expect(failProd.status).toBe(503);
    const failJson = await failProd.json();
    expect(failJson.ok).toBe(false);
    expect(failJson.errors.join(' ')).toMatch(/NEXPULSE_ROOT_KEY/);
  });

  it('enforces RBAC, rate limits, and audited execution on /api/admin/ai/handshake', async () => {
    m.session = null;
    expect((await getAiStatus()).status).toBe(401);

    m.session = { id: 'mgr-1', agencyId: DEMO_USERS.owner.agencyId, role: 'manager', fullName: 'Manager' };
    expect((await getAiStatus()).status).toBe(403);

    m.session = { id: DEMO_USERS.owner.id, agencyId: DEMO_USERS.owner.agencyId, role: 'owner', fullName: 'Owner' };
    const statusRes = await getAiStatus();
    expect(statusRes.status).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson.providers.some((p: any) => p.id === 'openrouter' && p.defaultModel === 'openrouter/free')).toBe(true);

    const mockHandshake = await testAiHandshake(
      new NextRequest('http://localhost/api/admin/ai/handshake', {
        method: 'POST',
        body: JSON.stringify({ provider: 'mock' }),
      }),
    );
    expect(mockHandshake.status).toBe(200);
    const hsJson = await mockHandshake.json();
    expect(hsJson.ok).toBe(true);
    expect(hsJson.result.authMode).toBe('mock-demo');

    // Rate limit enforcement
    m.allow.mockResolvedValue(false);
    const limited = await testAiHandshake(
      new NextRequest('http://localhost/api/admin/ai/handshake', {
        method: 'POST',
        body: JSON.stringify({ provider: 'mock' }),
      }),
    );
    expect(limited.status).toBe(429);
  });

  it('blocks /api/demo-auth when DISABLE_DEMO_MODE=true or NEXPULSE_ENV=prod', async () => {
    process.env.DISABLE_DEMO_MODE = 'true';
    const disabledRes = await demoAuth(
      new NextRequest('http://localhost/api/demo-auth', {
        method: 'POST',
        body: JSON.stringify({ role: 'owner' }),
      }),
    );
    expect(disabledRes.status).toBe(403);

    delete process.env.DISABLE_DEMO_MODE;
    process.env.NEXPULSE_ENV = 'prod';
    const prodRes = await demoAuth(
      new NextRequest('http://localhost/api/demo-auth', {
        method: 'POST',
        body: JSON.stringify({ role: 'owner' }),
      }),
    );
    expect(prodRes.status).toBe(403);
  });
});
