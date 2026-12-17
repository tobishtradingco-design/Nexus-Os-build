import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

const schema = z.object({
  campaignId: z.string().uuid(),
  locationId: z.string().uuid().optional(),
  title: z.string().trim().min(2).max(120),
  roleType: z.string().trim().min(2).max(60),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  reportTime: z.string().datetime({ offset: true }).optional(),
  dressCode: z.string().trim().max(200).optional(),
  payRate: z.number().positive().max(100000),
  headcountTarget: z.number().int().min(1).max(500),
  status: z.enum(['draft', 'open']).optional(),
}).refine(d => new Date(d.endsAt) > new Date(d.startsAt), { message: 'Shift end time must be after start time', path: ['endsAt'] })
  .refine(d => !d.reportTime || new Date(d.reportTime) <= new Date(d.startsAt), { message: 'Report time must be at or before the start', path: ['reportTime'] });

/** Creates a shift. It starts as 'draft' unless the caller opens it; the status sweep only advances open/casting/filled shifts. */
export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  const d = parsed.data;

  const db = createServiceClient();
  const { data: camp } = await db.from('campaigns').select('id').eq('id', d.campaignId).eq('agency_id', g.user.agencyId).maybeSingle();
  if (!camp) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
  if (d.locationId) {
    const { data: loc } = await db.from('campaign_locations').select('id').eq('id', d.locationId).eq('campaign_id', d.campaignId).maybeSingle();
    if (!loc) return NextResponse.json({ error: 'Location not found for this campaign' }, { status: 404 });
  }

  const { data: shift, error } = await db.from('shifts').insert({
    campaign_id: d.campaignId, location_id: d.locationId ?? null, title: d.title, role_type: d.roleType,
    starts_at: new Date(d.startsAt).toISOString(), ends_at: new Date(d.endsAt).toISOString(),
    report_time: d.reportTime ? new Date(d.reportTime).toISOString() : null, dress_code: d.dressCode ?? null,
    pay_rate: d.payRate, headcount_target: d.headcountTarget, status: d.status ?? 'draft',
  }).select('id, title, role_type, status, starts_at, ends_at, pay_rate, headcount_target').single();
  if (error || !shift) return NextResponse.json({ error: 'Could not create shift' }, { status: 500 });

  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'shift.created', entity_type: 'shift', entity_id: shift.id, metadata: { campaign_id: d.campaignId } });
  return NextResponse.json({ shift }, { status: 201 });
}
