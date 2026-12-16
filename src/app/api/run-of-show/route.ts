import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency } from '@/lib/scope';

const schema = z.object({ campaignId: z.string().uuid(), title: z.string().min(2).max(120), scheduledAt: z.string().datetime(), vendorId: z.string().uuid().optional(), notes: z.string().max(300).optional() });

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (!(await campaignInAgency(p.data.campaignId, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const db = createServiceClient();
  if (p.data.vendorId) { const { data: v } = await db.from('vendors').select('id').eq('id', p.data.vendorId).eq('agency_id', g.user.agencyId).maybeSingle(); if (!v) return NextResponse.json({ error: 'Vendor not found' }, { status: 404 }); }
  const { error } = await db.from('run_of_show_items').insert({ campaign_id: p.data.campaignId, title: p.data.title, scheduled_at: p.data.scheduledAt, vendor_id: p.data.vendorId ?? null, notes: p.data.notes ?? null, status: 'pending' });
  return error ? NextResponse.json({ error: 'Failed' }, { status: 500 }) : NextResponse.json({ ok: true });
}

