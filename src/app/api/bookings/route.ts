import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency } from '@/lib/scope';

const schema = z.object({ campaignId: z.string().uuid(), assetId: z.string().uuid(), startsAt: z.string().datetime(), endsAt: z.string().datetime() });

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success || new Date(p.data.endsAt) <= new Date(p.data.startsAt)) return NextResponse.json({ error: 'Invalid dates' }, { status: 400 });
  if (!(await campaignInAgency(p.data.campaignId, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const db = createServiceClient();
  const { data: a } = await db.from('assets').select('id').eq('id', p.data.assetId).eq('agency_id', g.user.agencyId).maybeSingle();
  if (!a) return NextResponse.json({ error: 'Asset not found' }, { status: 404 });
  const { error } = await db.from('asset_bookings').insert({ asset_id: p.data.assetId, campaign_id: p.data.campaignId, starts_at: p.data.startsAt, ends_at: p.data.endsAt, created_by: g.user.id });
  if (error?.code === '23P01') return NextResponse.json({ error: 'That item is already booked for part of this window.' }, { status: 409 });
  return error ? NextResponse.json({ error: 'Failed' }, { status: 500 }) : NextResponse.json({ ok: true });
}

