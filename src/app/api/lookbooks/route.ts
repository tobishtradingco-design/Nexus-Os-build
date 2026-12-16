import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency } from '@/lib/scope';
import { createLookbook } from '@/modules/lookbook/service';

const schema = z.object({ campaignId: z.string().uuid(), title: z.string().min(2).max(100), talentIds: z.array(z.string().uuid()).min(1).max(100), days: z.number().int().min(1).max(60).default(14) });

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const r = await createLookbook({ ...p.data, agencyId: g.user.agencyId, userId: g.user.id });
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await createServiceClient().from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'lookbook.created', entity_type: 'campaign', entity_id: p.data.campaignId });
  return NextResponse.json(r);
}

