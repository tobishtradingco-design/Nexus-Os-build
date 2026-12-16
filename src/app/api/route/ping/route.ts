import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency } from '@/lib/scope';
import { allow } from '@/lib/ratelimit';

const schema = z.object({ campaignId: z.string().uuid(), latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100_000).optional() });

export async function POST(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (!(await allow(`route:${g.user.id}`, 400, 3600))) return NextResponse.json({ error: 'Too many pings' }, { status: 429 });
  if (!(await campaignInAgency(p.data.campaignId, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { error } = await createServiceClient().from('route_points').insert({ campaign_id: p.data.campaignId, user_id: g.user.id, latitude: p.data.latitude, longitude: p.data.longitude, accuracy: p.data.accuracy ?? null });
  return error ? NextResponse.json({ error: 'Failed' }, { status: 500 }) : NextResponse.json({ ok: true });
}

