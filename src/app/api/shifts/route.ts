import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

const schema = z.object({
  campaignId: z.string().uuid(),
  locationId: z.string().uuid().optional(),
  title: z.string().min(2).max(120),
  startsAt: z.string().min(10),
  endsAt: z.string().min(10),
  payRate: z.number().positive().max(100000),
  headcountTarget: z.number().int().min(1).max(500),
});

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const d = parsed.data;

  const starts = new Date(d.startsAt);
  const ends = new Date(d.endsAt);
  if (isNaN(starts.getTime()) || isNaN(ends.getTime()) || ends <= starts) {
    return NextResponse.json({ error: 'Shift end time must be after start time' }, { status: 400 });
  }

  const db = createServiceClient();
  const { data: camp } = await db.from('campaigns').select('id').eq('id', d.campaignId).eq('agency_id', g.user.agencyId).maybeSingle();
  if (!camp) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });

  const { data: shift, error } = await db
    .from('shifts')
    .insert({
      campaign_id: d.campaignId,
      location_id: d.locationId ?? null,
      title: d.title.trim(),
      starts_at: starts.toISOString(),
      ends_at: ends.toISOString(),
      pay_rate: d.payRate,
      headcount_target: d.headcountTarget,
    })
    .select('id, title, starts_at, ends_at, pay_rate, headcount_target')
    .single();
  if (error || !shift) return NextResponse.json({ error: 'Could not create shift' }, { status: 500 });

  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'shift.created', entity_type: 'shift', entity_id: shift.id });
  return NextResponse.json({ shift });
}
