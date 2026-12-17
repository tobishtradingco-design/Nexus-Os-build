import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { shiftInAgency } from '@/lib/scope';
import { createServiceClient } from '@/lib/db.server';
import { BLOCK_BELOW } from '@/modules/talent/reliability';
import { conflictingTalent } from '@/modules/talent/conflicts';
import { sendShiftInvites } from '@/modules/whatsapp/invite-flow';

const schema = z.object({ shiftId: z.string().uuid(), talentIds: z.array(z.string().uuid()).min(1).max(200) });

export async function POST(request: NextRequest) {
  const g = await guard('casting.invite');
  if (g.error) return g.error;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  if (!(await shiftInAgency(parsed.data.shiftId, g.user.agencyId))) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const { data: ok } = await createServiceClient().from('talent').select('id').in('id', parsed.data.talentIds).eq('agency_id', g.user.agencyId).eq('is_active', true).gte('reliability_score', BLOCK_BELOW);
  const [{ data: shift }, { data: busy }] = await Promise.all([
    createServiceClient().from('shifts').select('starts_at, ends_at').eq('id', parsed.data.shiftId).maybeSingle(),
    createServiceClient().from('shift_assignments').select('talent_id, shifts!inner(starts_at, ends_at)').in('talent_id', (ok ?? []).map(t => t.id)).in('status', ['accepted', 'confirmed', 'checked_in']),
  ]);
  const clash = shift ? conflictingTalent(((busy ?? []) as any[]).map(b => ({ talentId: b.talent_id, start: b.shifts.starts_at, end: b.shifts.ends_at })), shift.starts_at, shift.ends_at) : new Set<string>();
  let unavailable = new Set<string>();
  if (shift && (ok ?? []).length) {
    const { data: blocked } = await createServiceClient().from('talent_availability').select('talent_id').in('talent_id', (ok ?? []).map(t => t.id)).eq('availability', 'unavailable').lt('starts_at', shift.ends_at).gt('ends_at', shift.starts_at);
    unavailable = new Set((blocked ?? []).map((row: any) => row.talent_id));
  }
  const talentIds = (ok ?? []).map(t => t.id).filter(id => !clash.has(id) && !unavailable.has(id));
  if (!talentIds.length) return NextResponse.json({ error: 'No eligible talent' }, { status: 400 });
  return NextResponse.json(await sendShiftInvites(parsed.data.shiftId, talentIds));
}

