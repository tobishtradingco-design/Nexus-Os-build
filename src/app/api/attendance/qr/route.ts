import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { assignmentCampaignScope } from '@/lib/scope';
import { scanQr } from '@/modules/attendance/qr';

const schema = z.object({ code: z.string().min(16), latitude: z.number(), longitude: z.number(), direction: z.enum(['check_in', 'check_out']) });

export async function POST(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const scope = await assignmentCampaignScope(g.user, { code: p.data.code });
  if (!scope.allowed) return NextResponse.json({ ok: false, error: 'Not found', reason: 'Unknown code or unassigned campaign' }, { status: 404 });
  const r = await scanQr({ ...p.data, supervisorId: g.user.id });
  return NextResponse.json(r, { status: r.ok ? 200 : 422 });
}

