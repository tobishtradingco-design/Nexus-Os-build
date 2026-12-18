import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import {
  createMockSupabaseClient,
  DEMO_USERS,
  getActiveDemoRoles,
  resolveDemoUser,
} from '@/lib/mock-supabase';
import { can, type Permission, type Role } from '@/lib/rbac';
import { getSecretValue, resetSecretsDeskCache, seedMockSecrets } from '@/modules/secrets/desk';

const state = vi.hoisted(() => ({
  session: null as { id: string; agencyId: string; role: Role; fullName: string } | null,
}));

vi.mock('@/lib/db.server', () => ({
  createServiceClient: () => createMockSupabaseClient(),
}));

vi.mock('@/lib/auth', () => ({
  guard: async (permission: Permission) => {
    if (!state.session) return { error: NextResponse.json({ error: 'Unauthenticated' }, { status: 401 }) };
    if (!can(state.session.role, permission)) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
    return { user: state.session };
  },
}));

import { GET as getUsers, POST as createUser, DELETE as deleteUsers } from '@/app/api/admin/users/route';
import { POST as demoAuthPost } from '@/app/api/demo-auth/route';

beforeEach(() => {
  const g = globalThis as any;
  delete g.__nexpulseMockDb;
  delete g.__nexpulseDemoPasswords;
  resetSecretsDeskCache();
  state.session = {
    id: DEMO_USERS.owner.id,
    agencyId: DEMO_USERS.owner.agencyId,
    role: 'owner',
    fullName: DEMO_USERS.owner.fullName,
  };
});

describe('Admin Console login provisioning & demo credential cleanup', () => {
  it('allows owner to add a custom owner login, rejects unsafe purge before custom login exists, then purges all demo logins & mock secrets', async () => {
    await seedMockSecrets({ agencyId: DEMO_USERS.owner.agencyId, actorId: DEMO_USERS.owner.id });
    expect(await getSecretValue('CRON_SECRET', { allowMock: true })).toMatch(/^nexpulse_demo_cron_/);

    // 1. Refuse purging demo logins before a custom Owner/Super Admin login exists
    const prematurePurge = await deleteUsers(
      new NextRequest('http://localhost/api/admin/users', {
        method: 'DELETE',
        body: JSON.stringify({ action: 'purge_demo_logins_and_credentials', includeMockCredentials: true }),
      }),
    );
    expect(prematurePurge.status).toBe(409);

    // 2. Provision a custom Owner login
    const createRes = await createUser(
      new NextRequest('http://localhost/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName: 'Founder Custom Owner',
          email: 'founder@customagency.co.ke',
          role: 'owner',
          password: 'CustomStrongPassword!2026',
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const createdJson = await createRes.json();
    const customOwnerId = createdJson.id as string;

    // 3. Custom account verifies exact scrypt password via /api/demo-auth
    const badPwRes = await demoAuthPost(
      new NextRequest('http://localhost/api/demo-auth', {
        method: 'POST',
        body: JSON.stringify({ email: 'founder@customagency.co.ke', password: 'wrong-password' }),
      }),
    );
    expect(badPwRes.status).toBe(401);

    const goodPwRes = await demoAuthPost(
      new NextRequest('http://localhost/api/demo-auth', {
        method: 'POST',
        body: JSON.stringify({ email: 'founder@customagency.co.ke', password: 'CustomStrongPassword!2026' }),
      }),
    );
    expect(goodPwRes.status).toBe(200);
    const goodAuthJson = await goodPwRes.json();
    expect(goodAuthJson.user.id).toBe(customOwnerId);
    expect(resolveDemoUser(customOwnerId)?.email).toBe('founder@customagency.co.ke');

    // 4. Switch Admin Console session to the newly created custom Owner
    state.session = {
      id: customOwnerId,
      agencyId: DEMO_USERS.owner.agencyId,
      role: 'owner',
      fullName: 'Founder Custom Owner',
    };

    // 5. Refuse deleting currently signed-in session
    const selfDel = await deleteUsers(
      new NextRequest(`http://localhost/api/admin/users?id=${encodeURIComponent(customOwnerId)}`, {
        method: 'DELETE',
      }),
    );
    expect(selfDel.status).toBe(400);

    // 6. Delete a single demo account individually -> vanishes from quick-login and is rejected at /api/demo-auth
    const supDel = await deleteUsers(
      new NextRequest(`http://localhost/api/admin/users?id=${encodeURIComponent(DEMO_USERS.supervisor.id)}`, {
        method: 'DELETE',
      }),
    );
    expect(supDel.status).toBe(200);
    expect(resolveDemoUser('supervisor')).toBeNull();
    expect(getActiveDemoRoles()).not.toContain('supervisor');

    const deletedQuickLogin = await demoAuthPost(
      new NextRequest('http://localhost/api/demo-auth', {
        method: 'POST',
        body: JSON.stringify({ role: 'supervisor' }),
      }),
    );
    expect(deletedQuickLogin.status).toBe(403);

    // 7. Bulk-delete ALL remaining demo logins & mock Secrets Desk credentials
    const purgeRes = await deleteUsers(
      new NextRequest('http://localhost/api/admin/users', {
        method: 'DELETE',
        body: JSON.stringify({ action: 'purge_demo_logins_and_credentials', includeMockCredentials: true }),
      }),
    );
    expect(purgeRes.status).toBe(200);
    const purgeJson = await purgeRes.json();
    expect(purgeJson.deletedDemoCount).toBe(7); // 8 total demo accounts minus already-deleted supervisor
    expect(purgeJson.clearedMockSecretsCount).toBeGreaterThan(0);
    expect(purgeJson.remainingDemoCount).toBe(0);

    // All quick demo logins & old demo cookies are now dead, and mock secrets no longer resolve
    expect(getActiveDemoRoles()).toHaveLength(0);
    expect(resolveDemoUser('owner')).toBeNull();
    expect(resolveDemoUser(DEMO_USERS.owner.id)).toBeNull();
    expect(await getSecretValue('CRON_SECRET', { allowMock: true })).toBeUndefined();

    // Custom Owner login remains active and functional
    const listRes = await getUsers();
    const listJson = await listRes.json();
    expect(listJson.users).toHaveLength(1);
    expect(listJson.users[0].email).toBe('founder@customagency.co.ke');
    expect(listJson.users[0].isDemoSeed).toBe(false);
    expect(listJson.summary.activeDemoCount).toBe(0);
    expect(listJson.summary.mockCredentialsCount).toBe(0);
  });
});
