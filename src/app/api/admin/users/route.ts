import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { deleteDemoPasswordHash, DEMO_USER_IDS, isDemoSeedUser, setDemoPasswordHash } from '@/lib/mock-supabase';
import { ALL_ROLES, atLeast } from '@/lib/rbac';
import { allow } from '@/lib/ratelimit';
import { clearMockSecrets, listDeskSecrets } from '@/modules/secrets/desk';
import { recordAdminEvent } from '@/modules/secrets/service';

const ROLE_OPTIONS = [
  'owner',
  'super_admin',
  'security_admin',
  'finance_admin',
  'admin',
  'manager',
  'auditor',
  'supervisor',
] as const;

const HIGH_PRIV_ROLES = new Set(['owner', 'super_admin']);

const createSchema = z.object({
  email: z.string().trim().email().max(160),
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(32).optional(),
  role: z.enum(ROLE_OPTIONS),
  password: z.string().min(12, 'Password must be at least 12 characters').max(256),
});

const patchSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(ROLE_OPTIONS).optional(),
  active: z.boolean().optional(),
  password: z.string().min(12, 'Password must be at least 12 characters').max(256).optional(),
});

const deleteSchema = z.union([
  z.object({
    action: z.literal('purge_demo_logins_and_credentials'),
    includeMockCredentials: z.boolean().optional().default(true),
  }),
  z.object({
    id: z.string().uuid(),
  }),
]);

async function safeRecordAdmin(params: Parameters<typeof recordAdminEvent>[0]) {
  try {
    await recordAdminEvent(params);
  } catch {
    // Allow isolated tests without full audit table mock
  }
}

export async function GET() {
  const g = await guard('users.manage');
  if (g.error) return g.error;

  const db = createServiceClient();
  const [{ data }, desk] = await Promise.all([
    db
      .from('users')
      .select('id, full_name, email, phone, role, active, created_at')
      .eq('agency_id', g.user.agencyId)
      .order('created_at', { ascending: true }),
    listDeskSecrets({ agencyId: g.user.agencyId, includeMocks: true }).catch(() => ({ secrets: [] })),
  ]);

  const rows: Array<Record<string, any>> = ((data ?? []) as Array<Record<string, any>>).map(u => ({
    ...u,
    isDemoSeed: isDemoSeedUser({ id: String(u.id) }),
  }));

  const activeDemoCount = rows.filter(u => Boolean(u.isDemoSeed) && u.active !== false).length;
  const totalDemoCount = rows.filter(u => Boolean(u.isDemoSeed)).length;
  const customAdminCount = rows.filter(
    u => !u.isDemoSeed && u.active !== false && HIGH_PRIV_ROLES.has(String(u.role)),
  ).length;
  const mockCredentialsCount = (desk.secrets ?? []).filter((s: any) => s.isMock).length;

  return NextResponse.json(
    {
      users: rows,
      roles: ALL_ROLES,
      summary: {
        activeDemoCount,
        totalDemoCount,
        customAdminCount,
        mockCredentialsCount,
      },
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST(req: NextRequest) {
  const g = await guard('users.manage');
  if (g.error) return g.error;

  if (!(await allow(`admin:users:create:${g.user.id}`, 30, 60))) {
    return NextResponse.json({ error: 'Too many user provisioning requests' }, { status: 429 });
  }

  const p = createSchema.safeParse(await req.json().catch(() => null));
  if (!p.success) {
    return NextResponse.json({ error: p.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }
  if (!atLeast(g.user.role, p.data.role)) {
    return NextResponse.json({ error: 'Cannot grant a role higher than your own' }, { status: 403 });
  }

  const db = createServiceClient();
  const normEmail = p.data.email.trim().toLowerCase();

  // Check duplicate email cleanly
  const { data: existingRows } = await db
    .from('users')
    .select('id, email')
    .eq('agency_id', g.user.agencyId);
  if ((existingRows ?? []).some((r: any) => String(r.email ?? '').trim().toLowerCase() === normEmail)) {
    return NextResponse.json({ error: 'An account with this email already exists' }, { status: 409 });
  }

  const created = await db.auth.admin.createUser({
    email: normEmail,
    password: p.data.password,
    email_confirm: true,
  });
  if (created.error || !created.data.user) {
    return NextResponse.json({ error: created.error?.message ?? 'Create failed' }, { status: 400 });
  }

  setDemoPasswordHash(normEmail, p.data.password);

  const { error } = await db.from('users').insert({
    id: created.data.user.id,
    agency_id: g.user.agencyId,
    full_name: p.data.fullName,
    email: normEmail,
    phone: p.data.phone ?? null,
    role: p.data.role,
    active: true,
  });
  if (error) {
    await db.auth.admin.deleteUser(created.data.user.id);
    deleteDemoPasswordHash(normEmail);
    return NextResponse.json({ error: 'Profile failed' }, { status: 500 });
  }

  await db.from('audit_log').insert({
    agency_id: g.user.agencyId,
    actor_id: g.user.id,
    action: 'user.created',
    entity_type: 'user',
    entity_id: created.data.user.id,
    metadata: { role: p.data.role },
  });
  await safeRecordAdmin({
    agencyId: g.user.agencyId,
    actorId: g.user.id,
    action: 'user.created',
    targetType: 'user',
    targetId: created.data.user.id,
    reason: `Provisioned ${p.data.role} login`,
    metadata: { role: p.data.role },
  });

  return NextResponse.json({ id: created.data.user.id }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}

export async function PATCH(req: NextRequest) {
  const g = await guard('users.manage');
  if (g.error) return g.error;

  const p = patchSchema.safeParse(await req.json().catch(() => null));
  if (!p.success) {
    return NextResponse.json({ error: p.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  }
  if (p.data.id === g.user.id && p.data.active === false) {
    return NextResponse.json({ error: 'Cannot deactivate your own account' }, { status: 400 });
  }

  const db = createServiceClient();
  const { data: agencyUsers } = await db
    .from('users')
    .select('id, email, role, active')
    .eq('agency_id', g.user.agencyId);
  const target = (agencyUsers ?? []).find((u: any) => u.id === p.data.id);
  if (!target) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  const update: Record<string, unknown> = {};
  if (p.data.role) {
    if (!atLeast(g.user.role, p.data.role)) {
      return NextResponse.json({ error: 'Cannot grant a role higher than your own' }, { status: 403 });
    }
    update.role = p.data.role;
  }
  if (typeof p.data.active === 'boolean') update.active = p.data.active;

  // Prevent removing the last active Owner / Super Admin via role demotion or suspension
  const nextRole = (update.role as string | undefined) ?? String(target.role);
  const nextActive = typeof update.active === 'boolean' ? update.active : target.active !== false;
  if (HIGH_PRIV_ROLES.has(String(target.role)) && (!nextActive || !HIGH_PRIV_ROLES.has(nextRole))) {
    const remainingAdmins = (agencyUsers ?? []).filter(
      (u: any) => u.id !== target.id && u.active !== false && HIGH_PRIV_ROLES.has(String(u.role)),
    );
    if (remainingAdmins.length === 0) {
      return NextResponse.json(
        { error: 'Cannot deactivate or demote the last active Owner / Super Admin account.' },
        { status: 409 },
      );
    }
  }

  if (p.data.password) {
    const authAdmin = db.auth?.admin as any;
    if (authAdmin?.updateUserById) {
      const up = await authAdmin.updateUserById(target.id, { password: p.data.password });
      if (up?.error) return NextResponse.json({ error: up.error.message ?? 'Password update failed' }, { status: 500 });
    }
    if (target.email) {
      setDemoPasswordHash(String(target.email), p.data.password);
    }
  }

  if (!Object.keys(update).length && !p.data.password) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });
  }

  if (Object.keys(update).length > 0) {
    const { error } = await db.from('users').update(update).eq('id', p.data.id).eq('agency_id', g.user.agencyId);
    if (error) return NextResponse.json({ error: 'Update failed' }, { status: 500 });
  }

  await db.from('audit_log').insert({
    agency_id: g.user.agencyId,
    actor_id: g.user.id,
    action: 'user.updated',
    entity_type: 'user',
    entity_id: p.data.id,
    metadata: { ...update, passwordReset: Boolean(p.data.password) },
  });

  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function DELETE(req: NextRequest) {
  const g = await guard('users.manage');
  if (g.error) return g.error;

  if (!(await allow(`admin:users:delete:${g.user.id}`, 30, 60))) {
    return NextResponse.json({ error: 'Too many delete requests; slow down.' }, { status: 429 });
  }

  const queryId = req.nextUrl.searchParams.get('id');
  const rawBody = queryId ? { id: queryId } : await req.json().catch(() => null);
  const parsed = deleteSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Provide either user id or action="purge_demo_logins_and_credentials".' },
      { status: 400 },
    );
  }

  const db = createServiceClient();
  const { data: agencyUsers } = await db
    .from('users')
    .select('id, email, role, active')
    .eq('agency_id', g.user.agencyId);
  const allUsers = (agencyUsers ?? []) as Array<Record<string, any>>;

  // Action 1: Bulk purge of seeded demo logins & mock demo credentials
  if ('action' in parsed.data && parsed.data.action === 'purge_demo_logins_and_credentials') {
    const customAdmins = allUsers.filter(
      u => !isDemoSeedUser({ id: String(u.id) }) && u.active !== false && HIGH_PRIV_ROLES.has(String(u.role)),
    );
    if (customAdmins.length === 0) {
      return NextResponse.json(
        {
          error:
            'Add at least one custom active Owner or Super Admin login first so deleting demo logins cannot lock you out.',
        },
        { status: 409 },
      );
    }

    const demoTargets = allUsers.filter(u => isDemoSeedUser({ id: String(u.id) }));
    const deletedIds: string[] = [];
    let skippedCurrentSession = false;

    for (const demo of demoTargets) {
      if (demo.id === g.user.id) {
        skippedCurrentSession = true;
        continue;
      }
      await db.from('campaign_supervisors').delete().eq('user_id', demo.id);
      await db.from('users').delete().eq('id', demo.id).eq('agency_id', g.user.agencyId);
      if (demo.email) deleteDemoPasswordHash(String(demo.email));
      await db.auth.admin.deleteUser(String(demo.id)).catch(() => null);
      deletedIds.push(String(demo.id));
    }

    let clearedMockSecretsCount = 0;
    if (parsed.data.includeMockCredentials) {
      const mockClearRes = await clearMockSecrets({ agencyId: g.user.agencyId, actorId: g.user.id });
      clearedMockSecretsCount = mockClearRes.clearedCount;
      // Clear any remaining demo seed password hashes from global map
      for (const seedId of DEMO_USER_IDS) {
        const match = allUsers.find(u => u.id === seedId);
        if (match?.email && match.id !== g.user.id) {
          deleteDemoPasswordHash(String(match.email));
        }
      }
    }

    await db.from('audit_log').insert({
      agency_id: g.user.agencyId,
      actor_id: g.user.id,
      action: 'demo.logins_and_credentials_purged',
      entity_type: 'agency',
      entity_id: g.user.agencyId,
      metadata: {
        deletedDemoUserCount: deletedIds.length,
        clearedMockSecretsCount,
        skippedCurrentSession,
      },
    });
    await safeRecordAdmin({
      agencyId: g.user.agencyId,
      actorId: g.user.id,
      action: 'demo.logins_and_credentials_purged',
      targetType: 'agency',
      targetId: g.user.agencyId,
      reason: 'Operator removed seeded demo logins and mock credentials from Admin Console',
      metadata: {
        deletedDemoUserCount: deletedIds.length,
        clearedMockSecretsCount,
        skippedCurrentSession,
      },
    });

    return NextResponse.json(
      {
        ok: true,
        deletedDemoCount: deletedIds.length,
        deletedIds,
        clearedMockSecretsCount,
        skippedCurrentSession,
        remainingDemoCount: skippedCurrentSession ? 1 : 0,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  // Action 2: Single user deletion
  const targetId = (parsed.data as { id: string }).id;
  if (targetId === g.user.id) {
    return NextResponse.json(
      { error: 'Cannot delete your currently signed-in account. Sign in with another Owner/Admin login first.' },
      { status: 400 },
    );
  }

  const target = allUsers.find(u => u.id === targetId);
  if (!target) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  if (HIGH_PRIV_ROLES.has(String(target.role)) && target.active !== false) {
    const remainingAdmins = allUsers.filter(
      u => u.id !== targetId && u.active !== false && HIGH_PRIV_ROLES.has(String(u.role)),
    );
    if (remainingAdmins.length === 0) {
      return NextResponse.json(
        { error: 'Cannot delete the last active Owner / Super Admin account. Provision your own login first.' },
        { status: 409 },
      );
    }
  }

  await db.from('campaign_supervisors').delete().eq('user_id', targetId);
  const { error: delErr } = await db.from('users').delete().eq('id', targetId).eq('agency_id', g.user.agencyId);
  if (delErr) {
    return NextResponse.json({ error: 'Failed to delete user profile' }, { status: 500 });
  }

  if (target.email) deleteDemoPasswordHash(String(target.email));
  await db.auth.admin.deleteUser(targetId).catch(() => null);

  await db.from('audit_log').insert({
    agency_id: g.user.agencyId,
    actor_id: g.user.id,
    action: 'user.deleted',
    entity_type: 'user',
    entity_id: targetId,
    metadata: { role: target.role, wasDemoSeed: isDemoSeedUser({ id: targetId }) },
  });
  await safeRecordAdmin({
    agencyId: g.user.agencyId,
    actorId: g.user.id,
    action: 'user.deleted',
    targetType: 'user',
    targetId,
    reason: 'Deleted login account from Admin Console',
    metadata: { role: target.role, wasDemoSeed: isDemoSeedUser({ id: targetId }) },
  });

  return NextResponse.json(
    { ok: true, deletedId: targetId, wasDemoSeed: isDemoSeedUser({ id: targetId }) },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
