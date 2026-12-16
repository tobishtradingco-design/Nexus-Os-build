import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

const schema = z.object({ assetId: z.string().uuid(), assignmentId: z.string().uuid(), note: z.string().min(3).max(300) });

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'A note is required' }, { status: 400 });
  const db = createServiceClient();
  const { data: asset } = await db.from('assets').select('id, name').eq('id', p.data.assetId).eq('agency_id', g.user.agencyId).maybeSingle();
  const { data: asg } = await db.from('shift_assignments').select('id, shifts!inner(campaigns!inner(agency_id))').eq('id', p.data.assignmentId).eq('shifts.campaigns.agency_id', g.user.agencyId).maybeSingle();
  if (!asset || !asg) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const r = await db.rpc('custody_writeoff', { p_asset: p.data.assetId, p_assignment: p.data.assignmentId, p_user: g.user.id, p_note: p.data.note });
  if (r.error) return NextResponse.json({ error: 'Failed' }, { status: 500 });
  if (r.data !== 'ok') return NextResponse.json({ error: 'That item was not issued to this person.' }, { status: 409 });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'asset.written_off', entity_type: 'asset', entity_id: p.data.assetId, metadata: { assignment_id: p.data.assignmentId, note: p.data.note } });
  return NextResponse.json({ ok: true });
}

