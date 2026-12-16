import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { assignmentInAgency } from '@/lib/scope';
import { scanQr } from '@/modules/attendance/qr';

const schema = z.object({ code: z.string().min(16), latitude: z.number(), longitude: z.number(), direction: z.enum(['check_in', 'check_out']) });

export async function POST(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (!(await assignmentInAgency(p.data.code, g.user.agencyId))) return NextResponse.json({ ok: false, reason: 'Unknown code' }, { status: 422 });
  const r = await scanQr({ ...p.data, supervisorId: g.user.id });
  return NextResponse.json(r, { status: r.ok ? 200 : 422 });
}

