import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { clientIp } from '@/lib/ratelimit';
import { startLead } from '@/modules/leads/service';

const schema = z.object({ code: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/), phone: z.string().min(7).max(20), name: z.string().max(80).optional(), consent: z.boolean() });
const status = { consent_required: 400, invalid_phone: 400, invalid_code: 404, already_claimed: 409, rate_limited: 429, send_failed: 502 } as const;

export async function POST(req: NextRequest) {
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const r = await startLead({ ...p.data, ip: clientIp(req) });
  return r.ok ? NextResponse.json({ leadId: r.leadId }) : NextResponse.json({ error: r.reason }, { status: status[r.reason] });
}

