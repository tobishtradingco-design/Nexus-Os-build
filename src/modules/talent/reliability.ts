import { createServiceClient } from '@/lib/db.server';

export const BLOCK_BELOW = 40;
export interface History { completed: number; noShows: number; late: number; pulsePassed: number; pulseFailed: number; writeOffs: number }

export function scoreTalent(h: History): { score: number; tier: 'gold' | 'silver' | 'standard' } {
  const shifts = h.completed + h.noShows;
  if (shifts === 0) return { score: 70, tier: 'standard' };
  const attendance = h.completed / shifts;
  const pulses = h.pulsePassed + h.pulseFailed;
  const pulse = pulses ? h.pulsePassed / pulses : 1;
  const punctual = h.completed ? 1 - Math.min(1, h.late / h.completed) : 1;
  const kit = 1 - Math.min(1, h.writeOffs / 2);
  const conduct = 0.4 * pulse + 0.3 * punctual + 0.3 * kit;
  const score = Math.max(0, Math.min(100, Math.round(100 * attendance * (0.5 + 0.5 * conduct))));
  const tier = h.completed >= 5 && score >= 90 ? 'gold' : h.completed >= 3 && score >= 75 ? 'silver' : 'standard';
  return { score, tier };
}

/** Recomputes every talent member's score and tier for one agency from real attendance, pulse and custody records. */
export async function recomputeScores(agencyId: string): Promise<number> {
  const db = createServiceClient();
  const hist = new Map<string, History>();
  const get = (id: string) => { if (!hist.has(id)) hist.set(id, { completed: 0, noShows: 0, late: 0, pulsePassed: 0, pulseFailed: 0, writeOffs: 0 }); return hist.get(id)!; };

  const { data: asg } = await db.from('shift_assignments').select('talent_id, status, checked_in_at, shifts!inner(starts_at, campaigns!inner(agency_id))')
    .eq('shifts.campaigns.agency_id', agencyId).in('status', ['checked_out', 'no_show']);
  for (const a of (asg ?? []) as any[]) {
    const h = get(a.talent_id);
    if (a.status === 'no_show') { h.noShows++; continue; }
    h.completed++;
    if (a.checked_in_at && new Date(a.checked_in_at).getTime() - new Date(a.shifts.starts_at).getTime() > 15 * 60_000) h.late++;
  }
  const { data: pulses } = await db.from('pulse_checks').select('status, shift_assignments!inner(talent_id, shifts!inner(campaigns!inner(agency_id)))')
    .eq('shift_assignments.shifts.campaigns.agency_id', agencyId).in('status', ['passed', 'failed']);
  for (const p of (pulses ?? []) as any[]) { const h = get(p.shift_assignments.talent_id); if (p.status === 'passed') h.pulsePassed++; else h.pulseFailed++; }
  const { data: lost } = await db.from('custody_events').select('shift_assignments!inner(talent_id, shifts!inner(campaigns!inner(agency_id)))')
    .eq('condition', 'written_off').eq('shift_assignments.shifts.campaigns.agency_id', agencyId);
  for (const l of (lost ?? []) as any[]) get(l.shift_assignments.talent_id).writeOffs++;

  let n = 0;
  for (const [id, h] of hist) {
    const { score, tier } = scoreTalent(h);
    const { error } = await db.from('talent').update({ reliability_score: score, tier, shifts_completed: h.completed, scored_at: new Date().toISOString() }).eq('id', id).eq('agency_id', agencyId);
    if (!error) n++;
  }
  return n;
}

