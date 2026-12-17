import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { atLeast } from '@/lib/rbac';

const schema = z.object({
  email: z.string().email(), fullName: z.string().min(2), phone: z.string().optional(),
  role: z.enum(['admin', 'manager', 'supervisor']), password: z.string().min(12),
});

export async function POST(req: NextRequest) {
  const g = await guard('users.manage');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (!atLeast(g.user.role, p.data.role)) return NextResponse.json({ error: 'Cannot grant that role' }, { status: 403 });

  const db = createServiceClient();
  const created = await db.auth.admin.createUser({ email: p.data.email, password: p.data.password, email_confirm: true });
  if (created.error || !created.data.user) return NextResponse.json({ error: created.error?.message ?? 'Create failed' }, { status: 400 });
  const { error } = await db.from('users').insert({
    id: created.data.user.id, agency_id: g.user.agencyId, full_name: p.data.fullName, phone: p.data.phone, role: p.data.role,
  });
  if (error) { await db.auth.admin.deleteUser(created.data.user.id); return NextResponse.json({ error: 'Profile failed' }, { status: 500 }); }
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'user.created', entity_type: 'user', entity_id: created.data.user.id, metadata: { role: p.data.role } });
  return NextResponse.json({ id: created.data.user.id });
}

