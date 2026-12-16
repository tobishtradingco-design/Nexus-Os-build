import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

const schema = z.object({
  name: z.string().min(2).max(120),
  industry: z.string().max(80).optional(),
});

export async function GET() {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const { data } = await createServiceClient()
    .from('clients')
    .select('id, name, industry')
    .eq('agency_id', g.user.agencyId)
    .order('name');
  return NextResponse.json({ clients: data ?? [] });
}

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });

  const db = createServiceClient();
  const { data, error } = await db
    .from('clients')
    .insert({ agency_id: g.user.agencyId, name: parsed.data.name.trim(), industry: parsed.data.industry?.trim() ?? null })
    .select('id, name, industry')
    .single();
  if (error || !data) return NextResponse.json({ error: 'Could not create client' }, { status: 500 });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'client.created', entity_type: 'client', entity_id: data.id });
  return NextResponse.json({ client: data });
}
