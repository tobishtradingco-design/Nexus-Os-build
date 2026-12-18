import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { allow } from '@/lib/ratelimit';
import { createServiceClient } from '@/lib/db.server';
import { decideDualApproval, requestDualApproval } from '@/modules/admin/service';

const postSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('request'),
    action: z.enum(['key.recovery_drill', 'key.revoke_root', 'backup.restore_drill', 'tenant.purge_data']),
    target: z.string().trim().min(2).max(100),
    reason: z.string().trim().min(5).max(250),
    expiresInHours: z.number().int().min(1).max(72).optional(),
  }),
  z.object({
    mode: z.literal('decide'),
    approvalId: z.string().min(3),
    decision: z.enum(['approved', 'rejected']),
    decisionReason: z.string().trim().min(5).max(250),
  }),
]);

export async function GET() {
  const g = await guard('admin.console');
  if (g.error) return g.error;
  const { data } = await createServiceClient()
    .from('admin_approvals')
    .select('*')
    .eq('agency_id', g.user.agencyId)
    .order('created_at', { ascending: false })
    .limit(50);
  return NextResponse.json({ approvals: data ?? [] });
}

export async function POST(req: NextRequest) {
  const g = await guard('roles.manage');
  if (g.error) return g.error;
  if (!(await allow(`admin-approvals:${g.user.id}`, 30, 300))) {
    return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 });
  }

  const parsed = postSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid approval payload' }, { status: 400 });
  }

  if (parsed.data.mode === 'request') {
    const res = await requestDualApproval({
      agencyId: g.user.agencyId,
      actorId: g.user.id,
      action: parsed.data.action,
      target: parsed.data.target,
      reason: parsed.data.reason,
      expiresInHours: parsed.data.expiresInHours,
    });
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
    return NextResponse.json(res, { status: 201 });
  }

  const res = await decideDualApproval({
    agencyId: g.user.agencyId,
    actorId: g.user.id,
    approvalId: parsed.data.approvalId,
    decision: parsed.data.decision,
    decisionReason: parsed.data.decisionReason,
  });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json(res);
}
