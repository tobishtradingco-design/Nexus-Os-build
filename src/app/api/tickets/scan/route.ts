import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency } from '@/lib/scope';
import { supervisorCanScan } from '@/lib/scan-scope';
import { allow } from '@/lib/ratelimit';
import { sendTemplate } from '@/modules/whatsapp/client';
import { templateNames } from '@/modules/whatsapp/messages';
import { normalizePhone } from '@/modules/whatsapp/normalize';

const schema = z.object({ campaignId: z.string().uuid(), code: z.string().regex(/^[a-f0-9]{20}$/), device: z.string().max(60).default('gate') });

export async function POST(req: NextRequest) {
  const g = await guard('attendance.scan');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid code' }, { status: 400 });
  if (!(await allow(`gate:${g.user.id}`, 3000, 3600))) return NextResponse.json({ error: 'Too many scans' }, { status: 429 });
  if (!(await campaignInAgency(p.data.campaignId, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!(await supervisorCanScan(p.data.campaignId, g.user.id, g.user.role))) return NextResponse.json({ error: 'You are not assigned to this campaign' }, { status: 403 });
  const db = createServiceClient();
  const r = await db.rpc('ticket_scan', { p_code: p.data.code, p_campaign: p.data.campaignId, p_device: p.data.device });
  if (r.error) return NextResponse.json({ error: 'Failed' }, { status: 500 });
  const out = r.data as { result: string; name?: string; category?: string; table_no?: string };
  if (out.result === 'ok' && out.category === 'vip') {
    const { data: c } = await db.from('campaigns').select('host_phone, name').eq('id', p.data.campaignId).maybeSingle();
    if (c?.host_phone) await sendTemplate(normalizePhone(c.host_phone), templateNames.vipArrival, [{ type: 'body', parameters: [{ type: 'text', text: out.name ?? 'A VIP guest' }, { type: 'text', text: out.table_no ?? 'no table set' }, { type: 'text', text: c.name }] }]).catch(() => undefined);
  }
  return NextResponse.json(out);
}

