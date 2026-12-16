import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createServiceClient } from '@/lib/db.server';
import { allow } from '@/lib/ratelimit';
import { hashLookbook, resolveLookbook } from '@/modules/lookbook/service';

const schema = z.object({ token: z.string().max(64), talentId: z.string().uuid(), picked: z.boolean() });

export async function POST(req: NextRequest) {
  const p = schema.safeParse(await req.json().catch(() => null));
  if (!p.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  const lb = await resolveLookbook(p.data.token);
  if (!lb) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!(await allow(`pick:${hashLookbook(p.data.token)}`, 300, 3600))) return NextResponse.json({ error: 'Too many changes' }, { status: 429 });
  const db = createServiceClient();
  const { data: member } = await db.from('lookbook_talent').select('talent_id').eq('lookbook_id', lb.id).eq('talent_id', p.data.talentId).maybeSingle();
  if (!member) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (p.data.picked) await db.from('client_talent_picks').upsert({ lookbook_id: lb.id, talent_id: p.data.talentId }, { onConflict: 'lookbook_id,talent_id', ignoreDuplicates: true });
  else await db.from('client_talent_picks').delete().eq('lookbook_id', lb.id).eq('talent_id', p.data.talentId);
  return NextResponse.json({ ok: true });
}

