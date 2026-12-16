import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { shiftInAgency } from '@/lib/scope';
import { createServiceClient } from '@/lib/db.server';
import { BLOCK_BELOW } from '@/modules/talent/reliability';
import { sendShiftInvites } from '@/modules/whatsapp/invite-flow';

const schema = z.object({ shiftId: z.string().uuid(), talentIds: z.array(z.string().uuid()).min(1).max(200) });

export async function POST(request: NextRequest) {
  const g = await guard('casting.invite');
  if (g.error) return g.error;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  if (!(await shiftInAgency(parsed.data.shiftId, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data: ok } = await createServiceClient().from('talent').select('id').in('id', parsed.data.talentIds).eq('agency_id', g.user.agencyId).eq('is_active', true).gte('reliability_score', BLOCK_BELOW);
  const talentIds = (ok ?? []).map(t => t.id);
  if (!talentIds.length) return NextResponse.json({ error: 'No eligible talent' }, { status: 400 });
  return NextResponse.json(await sendShiftInvites(parsed.data.shiftId, talentIds));
}

