import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const STATUSES = ['planning', 'active', 'completed'] as const;

const createSchema = z.object({
  clientId: z.string().uuid(),
  name: z.string().trim().min(2).max(140),
  description: z.string().trim().max(2000).optional(),
  startDate: day,
  endDate: day,
  contractValue: z.number().nonnegative().max(1_000_000_000),
  status: z.enum(STATUSES).optional(),
  venue: z.object({
    name: z.string().trim().min(2).max(120),
    address: z.string().trim().max(200).optional(),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    geofenceRadiusM: z.number().int().min(30).max(2000).optional(),
  }).optional(),
}).refine(d => d.endDate >= d.startDate, { message: 'End date must be on or after start date', path: ['endDate'] });

const patchSchema = z.object({ id: z.string().uuid(), status: z.enum(STATUSES) });

const COLUMNS = 'id, name, status, start_date, end_date, contract_value, clients(name)';

export async function GET() {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const { data, error } = await createServiceClient().from('campaigns').select(COLUMNS)
    .eq('agency_id', g.user.agencyId).order('start_date', { ascending: false });
  if (error) return NextResponse.json({ error: 'Could not load campaigns' }, { status: 500 });
  return NextResponse.json({ campaigns: data ?? [] });
}

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 });
  const d = parsed.data;

  const db = createServiceClient();
  const { data: client } = await db.from('clients').select('id').eq('id', d.clientId).eq('agency_id', g.user.agencyId).maybeSingle();
  if (!client) return NextResponse.json({ error: 'Client not found' }, { status: 404 });

  const { data: camp, error } = await db.from('campaigns').insert({
    agency_id: g.user.agencyId, client_id: d.clientId, name: d.name, description: d.description ?? null,
    start_date: d.startDate, end_date: d.endDate, contract_value: d.contractValue, status: d.status ?? 'planning',
  }).select(COLUMNS).single();
  if (error || !camp) return NextResponse.json({ error: 'Could not create campaign' }, { status: 500 });

  // A venue is only created with real coordinates; check-in geofencing depends on them, so no default location is invented.
  if (d.venue) {
    const { error: locError } = await db.from('campaign_locations').insert({
      campaign_id: camp.id, name: d.venue.name, address: d.venue.address ?? null,
      latitude: d.venue.latitude, longitude: d.venue.longitude, geofence_radius_m: d.venue.geofenceRadiusM ?? 150,
    });
    if (locError) return NextResponse.json({ error: 'Campaign created but the venue could not be saved', campaign: camp }, { status: 500 });
  }

  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'campaign.created', entity_type: 'campaign', entity_id: camp.id, metadata: { client_id: d.clientId, venue: !!d.venue } });
  return NextResponse.json({ campaign: camp }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });

  const db = createServiceClient();
  const { data: before } = await db.from('campaigns').select('id, status').eq('id', parsed.data.id).eq('agency_id', g.user.agencyId).maybeSingle();
  if (!before) return NextResponse.json({ error: 'Campaign not found' }, { status: 404 });
  const { data, error } = await db.from('campaigns').update({ status: parsed.data.status })
    .eq('id', before.id).eq('agency_id', g.user.agencyId).select('id, status').maybeSingle();
  if (error || !data) return NextResponse.json({ error: 'Could not update campaign' }, { status: 500 });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'campaign.status_changed', entity_type: 'campaign', entity_id: data.id, metadata: { from: before.status, to: parsed.data.status } });
  return NextResponse.json({ campaign: data });
}
