import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';

const schema = z.object({ name: z.string().min(2).max(120), category: z.string().min(2).max(60), serialNumber: z.string().max(80).optional(), replacementValue: z.number().min(0).max(100_000_000).optional() });

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const db = createServiceClient();
  const { data: asset, error } = await db.from('assets').insert({ agency_id: g.user.agencyId, name: p.data.name, category: p.data.category, serial_number: p.data.serialNumber ?? null, replacement_value: p.data.replacementValue ?? 0, status: 'available' }).select('id').single();
  if (error || !asset) return NextResponse.json({ error: 'Failed' }, { status: 500 });
  const code = `NX-${crypto.randomBytes(8).toString('hex')}`;
  const tag = await db.from('asset_tags').insert({ asset_id: asset.id, qr_code: code, label: p.data.name });
  if (tag.error) { await db.from('assets').delete().eq('id', asset.id); return NextResponse.json({ error: 'Failed' }, { status: 500 }); }
  return NextResponse.json({ id: asset.id, code });
}

