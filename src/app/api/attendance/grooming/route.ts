import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

const schema = z.object({ assignmentId: z.string().uuid(), approved: z.boolean(), notes: z.string().max(300).optional() });

export async function POST(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const db = createServiceClient();
  const { data: a } = await db.from('shift_assignments').select('id, shifts!inner(campaigns!inner(agency_id))').eq('id', p.data.assignmentId).eq('shifts.campaigns.agency_id', g.user.agencyId).maybeSingle();
  if (!a) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await db.from('grooming_reviews').insert({ assignment_id: p.data.assignmentId, reviewer_id: g.user.id, approved: p.data.approved, notes: p.data.notes });
  return NextResponse.json({ ok: true });
}

