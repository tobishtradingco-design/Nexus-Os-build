import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { applyAttendanceManualOverride, listOperationsOversight } from '@/modules/admin/service';

const overrideSchema = z.object({
  assignmentId: z.string().uuid(),
  nextStatus: z.enum(['confirmed', 'checked_in', 'checked_out', 'no_show']),
  reason: z.string().trim().min(5).max(200),
});

export async function GET() {
  const g = await guard('ops.override');
  if (g.error) return g.error;
  const data = await listOperationsOversight(g.user.agencyId);
  return NextResponse.json(data);
}

export async function POST(req: NextRequest) {
  const g = await guard('ops.override');
  if (g.error) return g.error;

  const parsed = overrideSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Valid reason (min 5 chars) and assignment status required' }, { status: 400 });
  }

  const res = await applyAttendanceManualOverride({
    agencyId: g.user.agencyId,
    actorId: g.user.id,
    assignmentId: parsed.data.assignmentId,
    nextStatus: parsed.data.nextStatus,
    reason: parsed.data.reason,
  });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json(res);
}
