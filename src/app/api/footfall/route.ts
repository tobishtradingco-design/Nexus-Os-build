import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency } from '@/lib/scope';

const schema = z.object({ campaignId: z.string().uuid(), locationId: z.string().uuid().optional(), count: z.number().int().min(0).max(100_000) });

export async function POST(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (!(await campaignInAgency(p.data.campaignId, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const db = createServiceClient();
  if (p.data.locationId) {
    const { data: loc } = await db.from('campaign_locations').select('id').eq('id', p.data.locationId).eq('campaign_id', p.data.campaignId).maybeSingle();
    if (!loc) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  const { error } = await db.from('footfall_counts').insert({ campaign_id: p.data.campaignId, location_id: p.data.locationId ?? null, count: p.data.count, recorded_by: g.user.id });
  return error ? NextResponse.json({ error: 'Failed' }, { status: 500 }) : NextResponse.json({ ok: true });
}

