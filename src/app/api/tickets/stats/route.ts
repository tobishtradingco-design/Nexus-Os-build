import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency } from '@/lib/scope';

export async function GET(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;
  const campaignId = z.string().uuid().safeParse(req.nextUrl.searchParams.get('campaignId'));
  if (!campaignId.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (!(await campaignInAgency(campaignId.data, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data } = await createServiceClient().from('tickets').select('category, status').eq('campaign_id', campaignId.data).limit(20000);
  const rows = (data ?? []) as Array<{ category: string; status: string }>;
  const by: Record<string, { total: number; entered: number }> = {};
  for (const r of rows) { const b = (by[r.category] ??= { total: 0, entered: 0 }); b.total++; if (r.status === 'used') b.entered++; }
  return NextResponse.json({ total: rows.length, entered: rows.filter(r => r.status === 'used').length, byCategory: by });
}

