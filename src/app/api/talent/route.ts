import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { campaignInAgency } from '@/lib/scope';
import { normalizePhone } from '@/modules/whatsapp/normalize';

const list = z.array(z.string().max(40)).max(12).optional();
const schema = z.object({ fullName: z.string().min(2).max(100), phone: z.string().min(7).max(20), gender: z.string().max(20).optional(), heightCm: z.number().int().min(120).max(230).optional(), uniformSize: z.string().max(10).optional(), languages: list, skills: list, brandExperience: list, nationalId: z.string().max(20).optional(), kraPin: z.string().max(15).optional() });

export async function POST(req: NextRequest) {
  const g = await guard('campaign.manage');
  if (g.error) return g.error;
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const phone = normalizePhone(p.data.phone);
  if (!/^254[17]\d{8}$/.test(phone)) return NextResponse.json({ error: 'Enter a Kenyan mobile number' }, { status: 400 });
  const db = createServiceClient();
  const { data: dup } = await db.from('talent').select('id').eq('agency_id', g.user.agencyId).eq('phone', phone).maybeSingle();
  if (dup) return NextResponse.json({ error: 'That number is already registered' }, { status: 409 });
  const d = p.data;
  const { error } = await db.from('talent').insert({ agency_id: g.user.agencyId, full_name: d.fullName, phone, gender: d.gender ?? null, height_cm: d.heightCm ?? null, uniform_size: d.uniformSize ?? null, languages: d.languages ?? [], skills: d.skills ?? [], brand_experience: d.brandExperience ?? [], national_id: d.nationalId ?? null, kra_pin: d.kraPin ?? null });
  if (error) return NextResponse.json({ error: 'Failed' }, { status: 500 });
  await db.from('audit_log').insert({ agency_id: g.user.agencyId, actor_id: g.user.id, action: 'talent.created', entity_type: 'talent' });
  return NextResponse.json({ ok: true });
}

