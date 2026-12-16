import { NextRequest, NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const { id } = await params;
  const db = createServiceClient();
  const { data: link } = await db.from('client_portal_tokens').select('id, campaigns!inner(agency_id)').eq('id', id).eq('campaigns.agency_id', g.user.agencyId).maybeSingle();
  if (!link) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await db.from('client_portal_tokens').update({ revoked_at: new Date().toISOString() }).eq('id', id);
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'portal.link_revoked', entity_type: 'portal_link', entity_id: id });
  return NextResponse.json({ ok: true });
}

