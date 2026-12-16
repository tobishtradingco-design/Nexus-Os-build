import { NextRequest, NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { archiveCampaign } from '@/modules/archive/service';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const { id } = await params;
  const r = await archiveCampaign(id, g.user.agencyId);
  if (!r) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await createServiceClient().from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'campaign.archived', entity_type: 'campaign', entity_id: id });
  return NextResponse.json({ ok: true });
}

