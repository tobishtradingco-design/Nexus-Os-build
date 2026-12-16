import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

const schema = z.object({ decision: z.enum(['approved', 'rejected']) });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const { id } = await params;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const db = createServiceClient();
  const { data: ph } = await db.from('event_photos').select('id, campaigns!inner(agency_id)').eq('id', id).eq('campaigns.agency_id', g.user.agencyId).maybeSingle();
  if (!ph) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await db.from('event_photos').update({ status: p.data.decision, decided_by: g.user.id }).eq('id', id);
  return NextResponse.json({ ok: true });
}

