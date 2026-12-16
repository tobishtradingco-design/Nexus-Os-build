import crypto from 'crypto';
import { createServiceClient } from '@/lib/db.server';
import { isWithinGeofence } from '@/lib/utils';

export async function issueQr(assignmentId: string) {
  const db = createServiceClient();
  const code = crypto.randomBytes(16).toString('hex');
  const { error } = await db.from('assignment_qr_tokens').insert({
    assignment_id: assignmentId, code, expires_at: new Date(Date.now() + 36 * 3600_000).toISOString(),
  });
  if (error) throw error;
  return code;
}

export async function scanQr(params: { code: string; supervisorId: string; latitude: number; longitude: number; direction: 'check_in' | 'check_out' }) {
  const db = createServiceClient();
  const { data: t } = await db.from('assignment_qr_tokens').select('*').eq('code', params.code).maybeSingle();
  if (!t) return { ok: false, reason: 'Unknown code' };
  if (new Date(t.expires_at) < new Date()) return { ok: false, reason: 'Code expired' };

  const { data: a } = await db.from('shift_assignments')
    .select('id, status, talent(full_name), shifts(starts_at, ends_at, campaign_locations(latitude, longitude, geofence_radius_m))')
    .eq('id', t.assignment_id).single();
  if (!a) return { ok: false, reason: 'Assignment missing' };
  const loc = (a as any).shifts?.campaign_locations;
  const inside = loc ? isWithinGeofence(params.latitude, params.longitude, Number(loc.latitude), Number(loc.longitude), loc.geofence_radius_m) : false;
  if (!inside) return { ok: false, reason: 'Scanner outside geofence' };

  const sh = (a as any).shifts;
  if (sh?.starts_at && sh?.ends_at) {
    const t = Date.now();
    if (t < new Date(sh.starts_at).getTime() - 3600_000 || t > new Date(sh.ends_at).getTime() + 3600_000) return { ok: false, reason: 'Outside shift window' };
  }
  if (params.direction === 'check_in' && a.status !== 'confirmed') return { ok: false, reason: `Status is ${a.status}` };
  if (params.direction === 'check_out' && a.status !== 'checked_in') return { ok: false, reason: 'Not checked in' };

  const now = new Date().toISOString();
  const ev = await db.from('attendance_events').insert({
    assignment_id: a.id, event_type: params.direction, latitude: params.latitude, longitude: params.longitude,
    within_geofence: true, metadata: { method: 'qr', supervisor_id: params.supervisorId },
  });
  if (ev.error) return { ok: false, reason: 'Could not record the scan. Try again.' };
  const up = await db.from('shift_assignments').update(
    params.direction === 'check_in' ? { status: 'checked_in', checked_in_at: now } : { status: 'checked_out', checked_out_at: now }
  ).eq('id', a.id);
  if (up.error) return { ok: false, reason: 'Could not update the shift. Try again.' };
  return { ok: true, name: (a as any).talent?.full_name, direction: params.direction };
}

