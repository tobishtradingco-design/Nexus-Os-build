import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
const schema = z.object({ assignmentId: z.string().uuid(), status: z.enum(['invited','applied','accepted','standby','confirmed','checked_in','checked_out','no_show','cancelled']), reason: z.string().trim().min(10).max(1000) });
export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage'); if (g.error) return g.error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'A valid assignment, status and reason (at least 10 characters) are required' }, { status: 400 });
  const db = createServiceClient();
  const { data: assignment } = await db.from('shift_assignments').select('id,status,shift:shifts!inner(campaign:campaigns!inner(id,agency_id))').eq('id', parsed.data.assignmentId).maybeSingle();
  const campaign = (assignment?.shift as any)?.campaign;
  if (!assignment || campaign?.agency_id !== g.user.agencyId) return NextResponse.json({ error: 'Assignment not found' }, { status: 404 });
  const previous = assignment.status;
  if (previous === parsed.data.status) return NextResponse.json({ ok: true, unchanged: true });
  const { error } = await db.from('shift_assignments').update({ status: parsed.data.status }).eq('id', assignment.id);
  if (error) return NextResponse.json({ error: 'Override failed' }, { status: 500 });
  const { error: auditError } = await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'attendance.manual_override', entity_type: 'shift_assignment', entity_id: assignment.id, metadata: { previous_status: previous, new_status: parsed.data.status, reason: parsed.data.reason } });
  if (auditError) {
    await db.from('shift_assignments').update({ status: previous }).eq('id', assignment.id);
    return NextResponse.json({ error: 'Audit record failed; change was rolled back' }, { status: 500 });
  }
  return NextResponse.json({ ok: true, previousStatus: previous, status: parsed.data.status });
}
