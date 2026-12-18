import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { ALL_ROLES, atLeast } from '@/lib/rbac';

const ROLE_OPTIONS = [
  'super_admin',
  'security_admin',
  'finance_admin',
  'admin',
  'manager',
  'auditor',
  'supervisor',
] as const;

const createSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(2),
  phone: z.string().optional(),
  role: z.enum(ROLE_OPTIONS),
  password: z.string().min(12),
});

const patchSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(ROLE_OPTIONS).optional(),
  active: z.boolean().optional(),
});

export async function GET() {
  const g = await guard('users.manage');
  if (g.error) return g.error;
  const { data } = await createServiceClient()
    .from('users')
    .select('id, full_name, email, phone, role, active, created_at')
    .eq('agency_id', g.user.agencyId)
    .order('created_at', { ascending: true });
  return NextResponse.json({ users: data ?? [], roles: ALL_ROLES });
}

export async function POST(req: NextRequest) {
  const g = await guard('users.manage');
  if (g.error) return g.error;
  const p = createSchema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (!atLeast(g.user.role, p.data.role)) return NextResponse.json({ error: 'Cannot grant that role' }, { status: 403 });

  const db = createServiceClient();
  const created = await db.auth.admin.createUser({ email: p.data.email, password: p.data.password, email_confirm: true });
  if (created.error || !created.data.user) return NextResponse.json({ error: created.error?.message ?? 'Create failed' }, { status: 400 });
  const { error } = await db.from('users').insert({
    id: created.data.user.id, agency_id: g.user.agencyId, full_name: p.data.fullName, email: p.data.email, phone: p.data.phone ?? null, role: p.data.role, active: true,
  });
  if (error) { await db.auth.admin.deleteUser(created.data.user.id); return NextResponse.json({ error: 'Profile failed' }, { status: 500 }); }
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'user.created', entity_type: 'user', entity_id: created.data.user.id, metadata: { role: p.data.role } });
  return NextResponse.json({ id: created.data.user.id });
}

export async function PATCH(req: NextRequest) {
  const g = await guard('users.manage');
  if (g.error) return g.error;
  const p = patchSchema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (p.data.id === g.user.id && p.data.active === false) {
    return NextResponse.json({ error: 'Cannot deactivate your own account' }, { status: 400 });
  }
  const update: Record<string, unknown> = {};
  if (p.data.role) {
    if (!atLeast(g.user.role, p.data.role)) return NextResponse.json({ error: 'Cannot grant that role' }, { status: 403 });
    update.role = p.data.role;
  }
  if (typeof p.data.active === 'boolean') update.active = p.data.active;
  if (!Object.keys(update).length) return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });

  const db = createServiceClient();
  const { error } = await db.from('users').update(update).eq('id', p.data.id).eq('agency_id', g.user.agencyId);
  if (error) return NextResponse.json({ error: 'Update failed' }, { status: 500 });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'user.updated', entity_type: 'user', entity_id: p.data.id, metadata: update });
  return NextResponse.json({ ok: true });
}
