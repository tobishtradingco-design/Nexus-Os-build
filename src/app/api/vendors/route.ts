import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency } from '@/lib/scope';
import { normalizePhone } from '@/modules/whatsapp/normalize';

const schema = z.object({ name: z.string().min(2).max(100), category: z.string().max(60).optional(), phone: z.string().max(20).optional(), email: z.string().email().optional() });

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const phone = p.data.phone ? normalizePhone(p.data.phone) : null;
  if (phone && !/^254[17]\d{8}$/.test(phone)) return NextResponse.json({ error: 'Enter a Kenyan mobile number' }, { status: 400 });
  const { error } = await createServiceClient().from('vendors').insert({ agency_id: g.user.agencyId, name: p.data.name, category: p.data.category ?? null, phone, email: p.data.email ?? null });
  return error ? NextResponse.json({ error: 'Failed' }, { status: 500 }) : NextResponse.json({ ok: true });
}

