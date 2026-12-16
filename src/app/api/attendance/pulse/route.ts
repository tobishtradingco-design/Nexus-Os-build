import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { issuePulse } from '@/modules/attendance/pulse-scheduler';

const schema = z.object({ assignmentId: z.string().uuid() });

export async function POST(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const { data: a } = await createServiceClient().from('shift_assignments').select('id, status, shifts!inner(campaigns!inner(agency_id))')
    .eq('id', p.data.assignmentId).eq('shifts.campaigns.agency_id', g.user.agencyId).maybeSingle();
  if (!a || a.status !== 'checked_in') return NextResponse.json({ error: 'Not found or not checked in' }, { status: 404 });
  return NextResponse.json(await issuePulse(p.data.assignmentId));
}

