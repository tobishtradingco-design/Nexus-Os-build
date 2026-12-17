import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

const schema = z.object({
  name: z.string().trim().min(2).max(120),
  industry: z.string().trim().max(80).optional(),
  contactName: z.string().trim().max(120).optional(),
  contactPhone: z.string().trim().regex(/^\+?[0-9 ]{7,20}$/).optional(),
  contactEmail: z.string().trim().email().max(200).optional(),
});

const COLUMNS = 'id, name, industry, primary_contact_name, primary_contact_phone, primary_contact_email';

export async function GET() {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const { data, error } = await createServiceClient().from('clients').select(COLUMNS).eq('agency_id', g.user.agencyId).order('name');
  if (error) return NextResponse.json({ error: 'Could not load clients' }, { status: 500 });
  return NextResponse.json({ clients: data ?? [] });
}

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const d = parsed.data;

  const db = createServiceClient();
  const { data, error } = await db.from('clients').insert({
    agency_id: g.user.agencyId, name: d.name, industry: d.industry || null,
    primary_contact_name: d.contactName || null, primary_contact_phone: d.contactPhone || null, primary_contact_email: d.contactEmail || null,
  }).select(COLUMNS).single();
  if (error || !data) return NextResponse.json({ error: 'Could not create client' }, { status: 500 });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'client.created', entity_type: 'client', entity_id: data.id });
  return NextResponse.json({ client: data }, { status: 201 });
}
