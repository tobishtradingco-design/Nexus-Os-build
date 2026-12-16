import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

const schema = z.object({ note: z.string().min(3).max(300), restock: z.boolean().default(false) });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const { id } = await params;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'A note is required' }, { status: 400 });
  const db = createServiceClient();
  const { data: hold } = await db.from('asset_holds').select('id, asset_id, assets!inner(agency_id)').eq('id', id).is('released_at', null).eq('assets.agency_id', g.user.agencyId).maybeSingle();
  if (!hold) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await db.from('asset_holds').update({ released_at: new Date().toISOString(), released_by: g.user.id, release_note: p.data.note }).eq('id', id);
  if (p.data.restock) await db.from('assets').update({ status: 'available' }).eq('id', (hold as any).asset_id);
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'asset.hold_released', entity_type: 'asset_hold', entity_id: id, metadata: { note: p.data.note, restock: p.data.restock } });
  return NextResponse.json({ ok: true });
}

