import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { clientIp } from '@/lib/ratelimit';
import { verifyLead } from '@/modules/leads/service';

const schema = z.object({ leadId: z.string().uuid(), code: z.string().regex(/^\d{6}$/) });

export async function POST(req: NextRequest) {
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const r = await verifyLead({ ...p.data, ip: clientIp(req) });
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.reason }, { status: r.reason === 'rate_limited' ? 429 : 400 });
}

