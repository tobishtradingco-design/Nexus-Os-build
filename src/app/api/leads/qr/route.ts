import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency } from '@/lib/scope';

const schema = z.object({ campaignId: z.string().uuid() });

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (!(await campaignInAgency(p.data.campaignId, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const db = createServiceClient();
  const { data } = await db.from('shift_assignments').select('talent_id, shifts!inner(campaign_id)').eq('shifts.campaign_id', p.data.campaignId).in('status', ['accepted', 'confirmed', 'checked_in', 'checked_out']);
  const talentIds = [...new Set(((data ?? []) as any[]).map(a => a.talent_id as string))];
  if (!talentIds.length) return NextResponse.json({ created: 0 });
  const rows = talentIds.map(t => ({ campaign_id: p.data.campaignId, talent_id: t, purpose: 'lead', code: crypto.randomBytes(8).toString('hex') }));
  const { error } = await db.from('qr_codes').upsert(rows, { onConflict: 'campaign_id,talent_id,purpose', ignoreDuplicates: true });
  if (error) return NextResponse.json({ error: 'Failed' }, { status: 500 });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'leads.qr_generated', entity_type: 'campaign', entity_id: p.data.campaignId });
  return NextResponse.json({ created: rows.length });
}

