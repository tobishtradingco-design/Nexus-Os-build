import { createServiceClient } from '@/lib/db.server';

export type Health = 'green' | 'yellow' | 'red' | 'grey';

export async function campaignMap(campaignId: string, agencyId: string) {
  const db = createServiceClient();
  const { data: c } = await db.from('campaigns').select('id, name').eq('id', campaignId).eq('agency_id', agencyId).maybeSingle();
  if (!c) return null;

  const [{ data: locs }, { data: shifts }] = await Promise.all([
    db.from('campaign_locations').select('id, name, latitude, longitude, geofence_radius_m').eq('campaign_id', campaignId),
    db.from('shifts').select('id, location_id, headcount_target, starts_at, ends_at').eq('campaign_id', campaignId),
  ]);
  const shiftIds = (shifts ?? []).map(s => s.id);
  const { data: asg } = shiftIds.length
    ? await db.from('shift_assignments').select('id, status, shift_id, talent(full_name)').in('shift_id', shiftIds)
    : { data: [] as any[] };
  const ids = (asg ?? []).map((a: any) => a.id);
  const { data: ev } = ids.length
    ? await db.from('attendance_events').select('assignment_id, latitude, longitude, within_geofence, captured_at').in('assignment_id', ids).not('latitude', 'is', null).order('captured_at', { ascending: false }).limit(1000)
    : { data: [] as any[] };

  const last = new Map<string, any>();
  for (const e of (ev ?? []) as any[]) if (!last.has(e.assignment_id)) last.set(e.assignment_id, e);
  const shiftLoc = new Map((shifts ?? []).map(s => [s.id, s.location_id]));
  const now = Date.now();

  const locations = (locs ?? []).map(l => {
    const ls = (shifts ?? []).filter(s => s.location_id === l.id);
    const target = ls.reduce((n, s) => n + (s.headcount_target ?? 0), 0);
    const present = (asg ?? []).filter((a: any) => shiftLoc.get(a.shift_id) === l.id && a.status === 'checked_in').length;
    const started = ls.some(s => new Date(s.starts_at).getTime() <= now && new Date(s.ends_at).getTime() >= now);
    const ratio = target ? present / target : 0;
    const health: Health = !started ? 'grey' : ratio >= 0.9 ? 'green' : ratio >= 0.6 ? 'yellow' : 'red';
    return { id: l.id, name: l.name, lat: Number(l.latitude), lng: Number(l.longitude), radius: l.geofence_radius_m, target, present, health };
  });

  const people = (asg ?? []).filter((a: any) => a.status === 'checked_in' && last.has(a.id)).map((a: any) => {
    const e = last.get(a.id);
    return { id: a.id, name: a.talent?.full_name ?? 'Unknown', lat: Number(e.latitude), lng: Number(e.longitude), inside: e.within_geofence !== false, at: e.captured_at };
  });
  return { campaign: c, locations, people, generatedAt: new Date().toISOString() };
}

