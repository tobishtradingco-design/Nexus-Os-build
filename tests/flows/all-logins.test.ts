import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  createMockSupabaseClient,
  DEMO_COOKIE_NAME,
  DEMO_QUICK_ROLES,
  DEMO_USERS,
  defaultLandingPath,
  resolveDemoUser,
} from '@/lib/mock-supabase';
import { createClient as createBrowserDemoOrLiveClient } from '@/lib/db';

vi.mock('@/lib/db.server', () => ({
  createServiceClient: () => createMockSupabaseClient(),
}));

import { POST as demoAuthPost } from '@/app/api/demo-auth/route';
import { POST as logoutPost } from '@/app/api/auth/logout/route';
import { GET as claimStatusGet, POST as claimOwnerPost } from '@/app/api/auth/claim-owner/route';

const ORIG_ENV = {
  DISABLE_DEMO_MODE: process.env.DISABLE_DEMO_MODE,
  NEXPULSE_ENV: process.env.NEXPULSE_ENV,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_SUPABASE_AUTH_ACTIVE: process.env.NEXT_PUBLIC_SUPABASE_AUTH_ACTIVE,
};

beforeEach(() => {
  const g = globalThis as any;
  delete g.__nexpulseMockDb;
  delete g.__nexpulseDemoPasswords;
  delete process.env.DISABLE_DEMO_MODE;
  delete process.env.NEXPULSE_ENV;
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const [k, v] of Object.entries(ORIG_ENV)) {
    if (v === undefined) delete (process.env as Record<string, string | undefined>)[k];
    else (process.env as Record<string, string | undefined>)[k] = v;
  }
});

describe('All logins: cookies, roles, email/password routing, and owner claim', () => {
  it('sets Partitioned SameSite=None Secure cookies for HTTPS iframe logins and clears them on logout', async () => {
    const res = await demoAuthPost(
      new NextRequest('https://ais-dev.example.run.app/api/demo-auth', {
        method: 'POST',
        headers: { 'x-forwarded-proto': 'https', 'content-type': 'application/json' },
        body: JSON.stringify({ role: 'owner' }),
      }),
    );
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${DEMO_COOKIE_NAME}=`);
    expect(setCookie.toLowerCase()).toContain('samesite=none');
    expect(setCookie.toLowerCase()).toContain('secure');
    expect(setCookie.toLowerCase()).toContain('partitioned');
    expect(setCookie.toLowerCase()).toContain('httponly');

    const logoutRes = await logoutPost(
      new NextRequest('https://ais-dev.example.run.app/api/auth/logout', {
        method: 'POST',
        headers: { 'x-forwarded-proto': 'https' },
      }),
    );
    expect(logoutRes.status).toBe(200);
    const clearCookie = logoutRes.headers.get('set-cookie') ?? '';
    expect(clearCookie).toContain(`${DEMO_COOKIE_NAME}=`);
    expect(clearCookie.toLowerCase()).toContain('max-age=0');
    expect(clearCookie.toLowerCase()).toContain('samesite=none');
  });

  it('uses SameSite=Lax without Secure for plain local HTTP requests', async () => {
    const res = await demoAuthPost(
      new NextRequest('http://127.0.0.1:3000/api/demo-auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ role: 'manager' }),
      }),
    );
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie.toLowerCase()).toContain('samesite=lax');
    expect(setCookie.toLowerCase()).not.toContain('samesite=none');
  });

  it('logs in cleanly across all 8 workspace roles with role-appropriate landing paths', async () => {
    for (const role of DEMO_QUICK_ROLES) {
      const res = await demoAuthPost(
        new NextRequest('https://ais-dev.example.run.app/api/demo-auth', {
          method: 'POST',
          headers: { 'x-forwarded-proto': 'https' },
          body: JSON.stringify({ role }),
        }),
      );
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.user.role).toBe(role);
      expect(json.redirectTo).toBe(defaultLandingPath(role));
    }

    // Deactivated users cannot log in by email or quick role
    const db = createMockSupabaseClient();
    await db.from('users').update({ active: false }).eq('id', DEMO_USERS.auditor.id);
    const inactiveEmailRes = await demoAuthPost(
      new NextRequest('http://localhost/api/demo-auth', {
        method: 'POST',
        body: JSON.stringify({ email: DEMO_USERS.auditor.email, password: 'any-password' }),
      }),
    );
    expect(inactiveEmailRes.status).toBe(401);
  });

  it('routes browser createClient().auth.signInWithPassword to /api/demo-auth when NEXT_PUBLIC_SUPABASE_AUTH_ACTIVE=false even with Supabase keys configured', async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://lsqijnmotaojauddjkrz.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'sb_publishable_test';
    process.env.NEXT_PUBLIC_SUPABASE_AUTH_ACTIVE = 'false';

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, user: { id: 'u1', role: 'owner' }, redirectTo: '/' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const client = createBrowserDemoOrLiveClient();
    const res = await client.auth.signInWithPassword({ email: 'owner@example.com', password: 'StrongPassword!123' });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/demo-auth',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(res.error).toBeNull();
    expect(res.data.redirectTo).toBe('/');
  });

  it('supports one-time owner claim, signs in immediately, then locks further claims and verifies scrypt credentials', async () => {
    const beforeClaim = await claimStatusGet();
    expect((await beforeClaim.json()).canClaim).toBe(true);

    const claimRes = await claimOwnerPost(
      new NextRequest('https://ais-dev.example.run.app/api/auth/claim-owner', {
        method: 'POST',
        headers: { 'x-forwarded-proto': 'https', 'content-type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Workspace Founder',
          email: 'founder@company.co.ke',
          password: 'OwnerPassphrase!2026',
        }),
      }),
    );
    expect(claimRes.status).toBe(201);
    const claimJson = await claimRes.json();
    expect(claimJson.user.role).toBe('owner');
    expect(claimRes.headers.get('set-cookie')?.toLowerCase()).toContain('samesite=none');
    expect(resolveDemoUser(claimJson.user.id)?.email).toBe('founder@company.co.ke');

    // Locks itself once claimed
    const afterClaim = await claimStatusGet();
    expect((await afterClaim.json()).canClaim).toBe(false);
    const secondClaim = await claimOwnerPost(
      new NextRequest('https://ais-dev.example.run.app/api/auth/claim-owner', {
        method: 'POST',
        body: JSON.stringify({
          fullName: 'Attacker',
          email: 'attacker@evil.com',
          password: 'OwnerPassphrase!2026',
        }),
      }),
    );
    expect(secondClaim.status).toBe(409);

    // Email + password sign-in succeeds only with matching scrypt password
    const badPw = await demoAuthPost(
      new NextRequest('http://localhost/api/demo-auth', {
        method: 'POST',
        body: JSON.stringify({ email: 'founder@company.co.ke', password: 'WrongPassword123!' }),
      }),
    );
    expect(badPw.status).toBe(401);

    const goodPw = await demoAuthPost(
      new NextRequest('https://ais-dev.example.run.app/api/demo-auth', {
        method: 'POST',
        headers: { 'x-forwarded-proto': 'https' },
        body: JSON.stringify({ email: 'founder@company.co.ke', password: 'OwnerPassphrase!2026' }),
      }),
    );
    expect(goodPw.status).toBe(200);
    expect((await goodPw.json()).user.id).toBe(claimJson.user.id);

    // Blocked in production / DISABLE_DEMO_MODE
    process.env.DISABLE_DEMO_MODE = 'true';
    const prodBlocked = await claimOwnerPost(
      new NextRequest('http://localhost/api/auth/claim-owner', {
        method: 'POST',
        body: JSON.stringify({
          fullName: 'Founder',
          email: 'blocked@company.co.ke',
          password: 'OwnerPassphrase!2026',
        }),
      }),
    );
    expect(prodBlocked.status).toBe(403);
  });
});
