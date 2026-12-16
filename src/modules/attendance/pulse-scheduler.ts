import { createServiceClient } from '@/lib/db.server';
import { sendTemplate } from '@/modules/whatsapp/client';
import { templateNames } from '@/modules/whatsapp/messages';
import { normalizePhone } from '@/modules/whatsapp/normalize';

export const PULSE = { windowMin: 10, maxPerShift: 3, minGapMin: 60, firstAfterMin: 45, tailBufferMin: 15, probabilityPerTick: 0.15 };
const MIN = 60_000;

export interface PulseCandidate { checkedInAt: Date; shiftEndsAt: Date; history: Array<{ requested_at: string; status: string }> }

export function shouldIssuePulse(c: PulseCandidate, now: Date, rand: number): boolean {
  if (c.history.some(p => p.status === 'open')) return false;
  if (c.history.length >= PULSE.maxPerShift) return false;
  if ((now.getTime() - c.checkedInAt.getTime()) / MIN < PULSE.firstAfterMin) return false;
  const last = c.history.reduce((m, p) => Math.max(m, new Date(p.requested_at).getTime()), 0);
  if (last && (now.getTime() - last) / MIN < PULSE.minGapMin) return false;
  if ((c.shiftEndsAt.getTime() - now.getTime()) / MIN < PULSE.windowMin + PULSE.tailBufferMin) return false;
  return rand <= PULSE.probabilityPerTick;
}

export async function issuePulse(assignmentId: string) {
  const db = createServiceClient();
  const { data: a } = await db.from('shift_assignments').select('id, talent(full_name, phone)').eq('id', assignmentId).single();
  if (!a) throw new Error('Assignment not found');
  const talent = (a as any).talent;
  const deadline = new Date(Date.now() + PULSE.windowMin * MIN).toISOString();
  const ins = await db.from('pulse_checks').insert({ assignment_id: assignmentId, deadline_at: deadline, status: 'open' }).select('id').single();
  if (ins.error) return { issued: false as const, reason: ins.error.code === '23505' ? 'already_open' : 'insert_failed' };
  try {
    await sendTemplate(normalizePhone(talent.phone), templateNames.pulseCheck, [{
      type: 'body', parameters: [{ type: 'text', text: talent.full_name }, { type: 'text', text: String(PULSE.windowMin) }],
    }]);
  } catch {
    await db.from('pulse_checks').delete().eq('id', ins.data.id);
    return { issued: false as const, reason: 'send_failed' };
  }
  return { issued: true as const, pulseId: ins.data.id as string };
}

export async function runPulseTick(now = new Date()) {
  const db = createServiceClient();
  const iso = now.toISOString();
  const { data: expired } = await db.from('pulse_checks').update({ status: 'failed', passed: false })
    .eq('status', 'open').lt('deadline_at', iso).select('id');

  const { data: rows } = await db.from('shift_assignments')
    .select('id, checked_in_at, shifts!inner(starts_at, ends_at)')
    .eq('status', 'checked_in').lte('shifts.starts_at', iso).gte('shifts.ends_at', iso);
  const active = (rows ?? []) as any[];
  if (!active.length) return { expired: expired?.length ?? 0, issued: 0, considered: 0 };

  const { data: history } = await db.from('pulse_checks').select('assignment_id, requested_at, status').in('assignment_id', active.map(a => a.id));
  const byAssignment = new Map<string, any[]>();
  for (const h of (history ?? []) as any[]) byAssignment.set(h.assignment_id, [...(byAssignment.get(h.assignment_id) ?? []), h]);

  let issued = 0;
  for (const a of active) {
    const ok = shouldIssuePulse({ checkedInAt: new Date(a.checked_in_at), shiftEndsAt: new Date(a.shifts.ends_at), history: byAssignment.get(a.id) ?? [] }, now, Math.random());
    if (!ok) continue;
    if ((await issuePulse(a.id)).issued) issued++;
  }
  return { expired: expired?.length ?? 0, issued, considered: active.length };
}

