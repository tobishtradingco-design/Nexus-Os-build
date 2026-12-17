import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency } from '@/lib/scope';

const schema = z.object({ userId: z.string().uuid(), assigned: z.boolean() });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const { id } = await params;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (!(await campaignInAgency(id, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const db = createServiceClient();
  const { data: u } = await db.from('users').select('id, role').eq('id', p.data.userId).eq('agency_id', g.user.agencyId).maybeSingle();
  if (!u) return NextResponse.json({ error: 'User not found' }, { status: 404 });
  if (p.data.assigned) {
    const { error } = await db.from('campaign_supervisors').upsert({ campaign_id: id, user_id: u.id }, { onConflict: 'campaign_id,user_id', ignoreDuplicates: true });
    if (error) return NextResponse.json({ error: 'Failed' }, { status: 500 });
  } else {
    await db.from('campaign_supervisors').delete().eq('campaign_id', id).eq('user_id', u.id);
  }
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: p.data.assigned ? 'campaign.supervisor_assigned' : 'campaign.supervisor_removed', entity_type: 'campaign', entity_id: id });
  return NextResponse.json({ ok: true });
}

