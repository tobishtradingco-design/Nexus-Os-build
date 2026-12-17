import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { atLeast } from '@/lib/rbac';

const schema = z.object({
  email: z.string().email(), fullName: z.string().min(2), phone: z.string().optional(),
  role: z.enum(['admin', 'manager', 'supervisor']), password: z.string().min(12),
});

const patchSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(['admin', 'manager', 'supervisor']).optional(),
  active: z.boolean().optional(),
}).refine(v => v.role !== undefined || v.active !== undefined, 'Nothing to update');

const STAFF_ROLES = ['owner', 'admin', 'manager', 'supervisor'];

export async function GET() {
  const g = await guard('users.manage');
  if (g.error) return g.error;
  const { data, error } = await createServiceClient().from('users')
    .select('id, full_name, email, phone, role, active, created_at')
    .eq('agency_id', g.user.agencyId).in('role', STAFF_ROLES).order('created_at', { ascending: true });
  if (error) return NextResponse.json({ error: 'Could not load users' }, { status: 500 });
  return NextResponse.json({ users: data ?? [] });
}

export async function POST(req: NextRequest) {
  const g = await guard('users.manage');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (!atLeast(g.user.role, p.data.role)) return NextResponse.json({ error: 'Cannot grant that role' }, { status: 403 });

  const db = createServiceClient();
  const created = await db.auth.admin.createUser({ email: p.data.email, password: p.data.password, email_confirm: true });
  if (created.error || !created.data.user) return NextResponse.json({ error: created.error?.message ?? 'Create failed' }, { status: 400 });
  const { error } = await db.from('users').insert({
    id: created.data.user.id, agency_id: g.user.agencyId, full_name: p.data.fullName, email: p.data.email, phone: p.data.phone || null, role: p.data.role,
  });
  if (error) { await db.auth.admin.deleteUser(created.data.user.id); return NextResponse.json({ error: 'Profile failed' }, { status: 500 }); }
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'user.created', entity_type: 'user', entity_id: created.data.user.id, metadata: { role: p.data.role } });
  return NextResponse.json({ id: created.data.user.id });
}

/** Change a staff member's role or disable/reactivate them. Owners, and your own account, cannot be changed here. */
export async function PATCH(req: NextRequest) {
  const g = await guard('users.manage');
  if (g.error) return g.error;
  const p = patchSchema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (p.data.id === g.user.id) return NextResponse.json({ error: 'You cannot change your own account here' }, { status: 400 });
  if (p.data.role && !atLeast(g.user.role, p.data.role)) return NextResponse.json({ error: 'Cannot grant that role' }, { status: 403 });

  const db = createServiceClient();
  const { data: target } = await db.from('users').select('id, role').eq('id', p.data.id).eq('agency_id', g.user.agencyId).maybeSingle();
  if (!target || !STAFF_ROLES.includes(target.role)) return NextResponse.json({ error: 'User not found' }, { status: 404 });
  if (target.role === 'owner') return NextResponse.json({ error: 'Owner accounts cannot be changed here' }, { status: 403 });

  const update: { role?: string; active?: boolean } = {};
  if (p.data.role) update.role = p.data.role;
  if (p.data.active !== undefined) update.active = p.data.active;
  const { error } = await db.from('users').update(update).eq('id', target.id).eq('agency_id', g.user.agencyId);
  if (error) return NextResponse.json({ error: 'Update failed' }, { status: 500 });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'user.updated', entity_type: 'user', entity_id: target.id, metadata: { from_role: target.role, ...update } });
  return NextResponse.json({ ok: true });
}
