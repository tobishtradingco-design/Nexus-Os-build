import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency } from '@/lib/scope';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const { id } = await params;
  const db = createServiceClient();
  const { data: lb } = await db.from('lookbooks').select('id, campaigns!inner(agency_id)').eq('id', id).eq('campaigns.agency_id', g.user.agencyId).maybeSingle();
  if (!lb) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  await db.from('lookbooks').update({ revoked_at: new Date().toISOString() }).eq('id', id);
  return NextResponse.json({ ok: true });
}

