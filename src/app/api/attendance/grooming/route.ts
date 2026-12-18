import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { assignmentCampaignScope } from '@/lib/scope';

const schema = z.object({ assignmentId: z.string().uuid(), approved: z.boolean(), notes: z.string().max(300).optional() });

export async function POST(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });

  const scope = await assignmentCampaignScope(g.user, { assignmentId: p.data.assignmentId });
  if (!scope.allowed) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const db = createServiceClient();
  await db.from('grooming_reviews').insert({ assignment_id: p.data.assignmentId, reviewer_id: g.user.id, approved: p.data.approved, notes: p.data.notes });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'attendance.grooming', entity_type: 'shift_assignment', entity_id: p.data.assignmentId, metadata: { approved: p.data.approved } });
  return NextResponse.json({ ok: true });
}
