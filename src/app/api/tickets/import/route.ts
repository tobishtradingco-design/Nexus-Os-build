import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency } from '@/lib/scope';
import crypto from 'crypto';

const schema = z.object({ campaignId: z.string().uuid(), guests: z.string().min(3).max(40_000) });
const CATS = ['regular', 'vip', 'press', 'staff', 'complimentary'];

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (!(await campaignInAgency(p.data.campaignId, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const rows = p.data.guests.split('\n').map(l => l.trim()).filter(Boolean).slice(0, 500).map(l => {
    const [name, phone, cat, table, ...notes] = l.split(',').map(s => s.trim());
    const category = CATS.includes((cat ?? '').toLowerCase()) ? cat.toLowerCase() : 'regular';
    return { campaign_id: p.data.campaignId, ticket_code: crypto.randomBytes(10).toString('hex'), holder_name: (name ?? '').slice(0, 100), holder_phone: phone || null, category, table_no: table || null, notes: notes.join(', ').slice(0, 200) || null, status: 'valid' };
  }).filter(r => r.holder_name);
  if (!rows.length) return NextResponse.json({ error: 'No guests found. Use: name, phone, category, table, notes' }, { status: 400 });
  const { error } = await createServiceClient().from('tickets').insert(rows);
  return error ? NextResponse.json({ error: 'Failed' }, { status: 500 }) : NextResponse.json({ created: rows.length });
}

