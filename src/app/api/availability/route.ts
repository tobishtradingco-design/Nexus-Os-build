import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

const schema = z.object({ talentId: z.string().uuid(), startsAt: z.string().datetime(), endsAt: z.string().datetime(), availability: z.enum(['available','unavailable']), note: z.string().max(500).optional() }).refine(v => new Date(v.endsAt) > new Date(v.startsAt), { message: 'End must be after start' });
export async function GET(req: NextRequest) {
  const g = await guard('casting.invite'); if (g.error) return g.error;
  const talentId = req.nextUrl.searchParams.get('talentId');
  const db = createServiceClient();
  let query = db.from('talent_availability').select('id,talent_id,starts_at,ends_at,availability,note,source').eq('agency_id', g.user.agencyId).order('starts_at').limit(300);
  if (talentId) query = query.eq('talent_id', talentId);
  const { data, error } = await query;
  if (error) return NextResponse.json({ error: 'Could not load availability' }, { status: 500 });
  return NextResponse.json({ availability: data ?? [] });
}
export async function POST(req: NextRequest) {
  const g = await guard('casting.invite'); if (g.error) return g.error;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid availability window' }, { status: 400 });
  const db = createServiceClient();
  const { data: talent } = await db.from('talent').select('id').eq('id', parsed.data.talentId).eq('agency_id', g.user.agencyId).maybeSingle();
  if (!talent) return NextResponse.json({ error: 'Talent not found' }, { status: 404 });
  const { data, error } = await db.from('talent_availability').insert({ agency_id: g.user.agencyId, talent_id: parsed.data.talentId, starts_at: parsed.data.startsAt, ends_at: parsed.data.endsAt, availability: parsed.data.availability, note: parsed.data.note ?? null, source: 'manager', created_by: g.user.id }).select('*').single();
  if (error) return NextResponse.json({ error: error.code === '23P01' ? 'This availability window overlaps an existing window' : 'Could not save availability' }, { status: error.code === '23P01' ? 409 : 500 });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'talent.availability_recorded', entity_type: 'talent_availability', entity_id: data.id, metadata: { talent_id: talent.id, availability: data.availability, starts_at: data.starts_at, ends_at: data.ends_at } });
  return NextResponse.json({ availability: data });
}
