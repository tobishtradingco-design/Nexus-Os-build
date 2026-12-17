export interface Slot { talentId: string; start: string; end: string }

/** Talent who already hold an assignment overlapping the requested window. */
export function conflictingTalent(existing: Slot[], startsAt: string, endsAt: string): Set<string> {
  const a = new Date(startsAt).getTime(), b = new Date(endsAt).getTime();
  const out = new Set<string>();
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return out;
  for (const s of existing) {
    const x = new Date(s.start).getTime(), y = new Date(s.end).getTime();
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < b && y > a) out.add(s.talentId);
  }
  return out;
}

