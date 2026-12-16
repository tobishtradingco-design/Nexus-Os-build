import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

const createSchema = z.object({
  clientId: z.string().uuid(),
  name: z.string().min(2).max(140),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  contractValue: z.number().nonnegative(),
  status: z.enum(['draft', 'active', 'completed']).optional(),
  venueName: z.string().max(120).optional(),
  venueAddress: z.string().max(200).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  geofenceRadiusM: z.number().int().min(30).max(2000).optional(),
});

const patchSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['draft', 'active', 'completed']),
});

export async function GET() {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const { data } = await createServiceClient()
    .from('campaigns')
    .select('id, name, status, start_date, end_date, contract_value, clients(name)')
    .eq('agency_id', g.user.agencyId)
    .order('start_date', { ascending: false });
  return NextResponse.json({ campaigns: data ?? [] });
}

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const d = parsed.data;
  if (d.endDate < d.startDate) return NextResponse.json({ error: 'End date must be on or after start date' }, { status: 400 });

  const db = createServiceClient();
  const { data: client } = await db.from('clients').select('id').eq('id', d.clientId).eq('agency_id', g.user.agencyId).maybeSingle();
  if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 });

  const { data: camp, error } = await db
    .from('campaigns')
    .insert({
      agency_id: g.user.agencyId,
      client_id: d.clientId,
      name: d.name.trim(),
      start_date: d.startDate,
      end_date: d.endDate,
      contract_value: d.contractValue,
      status: d.status ?? 'active',
    })
    .select('id, name, status, start_date, end_date, contract_value, clients(name)')
    .single();
  if (error || !camp) return NextResponse.json({ error: 'Could not create campaign' }, { status: 500 });

  if (d.venueName?.trim()) {
    await db.from('campaign_locations').insert({
      campaign_id: camp.id,
      name: d.venueName.trim(),
      address: d.venueAddress?.trim() ?? 'Nairobi',
      latitude: d.latitude ?? -1.2864,
      longitude: d.longitude ?? 36.8172,
      geofence_radius_m: d.geofenceRadiusM ?? 150,
    });
  }

  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'campaign.created', entity_type: 'campaign', entity_id: camp.id });
  return NextResponse.json({ campaign: camp });
}

export async function PATCH(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });

  const db = createServiceClient();
  const { data, error } = await db
    .from('campaigns')
    .update({ status: parsed.data.status })
    .eq('id', parsed.data.id)
    .eq('agency_id', g.user.agencyId)
    .select('id, status')
    .maybeSingle();
  if (error || !data) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'campaign.status_changed', entity_type: 'campaign', entity_id: data.id, metadata: { status: parsed.data.status } });
  return NextResponse.json({ campaign: data });
}
