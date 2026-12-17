import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { assignmentCampaignInAgency } from '@/lib/scope';
import { supervisorCanScan } from '@/lib/scan-scope';
import { scanQr } from '@/modules/attendance/qr';

const schema = z.object({ code: z.string().min(16), latitude: z.number(), longitude: z.number(), direction: z.enum(['check_in', 'check_out']) });

export async function POST(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json());
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const campaignId = await assignmentCampaignInAgency(p.data.code, g.user.agencyId);
  if (!campaignId) return NextResponse.json({ ok: false, reason: 'Unknown code' }, { status: 422 });
  if (!(await supervisorCanScan(campaignId, g.user.id, g.user.role))) return NextResponse.json({ ok: false, reason: 'You are not assigned to this campaign' }, { status: 403 });
  const r = await scanQr({ ...p.data, supervisorId: g.user.id });
  return NextResponse.json(r, { status: r.ok ? 200 : 422 });
}

