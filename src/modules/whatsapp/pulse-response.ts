import { createServiceClient } from '@/lib/db.server';
import { isWithinGeofence } from '@/lib/utils';
import { downloadMedia, sendText } from './client';
import type { NormalizedMessage } from './types';

export async function handlePulseMessage(msg: NormalizedMessage): Promise<boolean> {
  if (msg.type !== 'location' && msg.type !== 'image') return false;
  const db = createServiceClient();
  const variants = [msg.from, `0${msg.from.slice(3)}`, `+${msg.from}`];
  const { data: talent } = await db.from('talent').select('id').in('phone', variants).limit(1).maybeSingle();
  if (!talent) return false;

  const { data: pulse } = await db.from('pulse_checks')
    .select('id, assignment_id, shift_assignments!inner(talent_id, shifts(campaign_locations(latitude, longitude, geofence_radius_m)))')
    .eq('status', 'open').gt('deadline_at', new Date().toISOString()).eq('shift_assignments.talent_id', talent.id)
    .order('requested_at', { ascending: false }).limit(1).maybeSingle();
  if (!pulse) return false;

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {};
  if (msg.type === 'location' && msg.latitude != null && msg.longitude != null) {
    const loc = (pulse as any).shift_assignments?.shifts?.campaign_locations;
    const inside = loc ? isWithinGeofence(msg.latitude, msg.longitude, Number(loc.latitude), Number(loc.longitude), loc.geofence_radius_m) : false;
    Object.assign(patch, { latitude: msg.latitude, longitude: msg.longitude, location_received_at: now, within_geofence: inside });
  }
  if (msg.type === 'image' && msg.mediaId) {
    const buf = await downloadMedia(msg.mediaId);
    const up = await db.storage.from('pulse-selfies').upload(`${pulse.id}.jpg`, buf, { contentType: 'image/jpeg', upsert: true });
    if (!up.error) Object.assign(patch, { selfie_url: `${pulse.id}.jpg`, selfie_media_id: msg.mediaId, selfie_received_at: now });
  }
  if (!Object.keys(patch).length) return true;
  await db.from('pulse_checks').update(patch).eq('id', pulse.id).eq('status', 'open');

  const { data: cur } = await db.from('pulse_checks').select('*').eq('id', pulse.id).single();
  if (!cur) return true;
  if (!cur.location_received_at) { await sendText(msg.from, 'Selfie received. Now share your live location pin to finish the check.'); return true; }
  if (!cur.selfie_received_at) { await sendText(msg.from, 'Location received. Now send a selfie to finish the check.'); return true; }

  const ok = cur.within_geofence === true;
  const { data: done } = await db.from('pulse_checks').update({ status: ok ? 'passed' : 'failed', passed: ok, responded_at: now })
    .eq('id', pulse.id).eq('status', 'open').select('id');
  if (done?.length) {
    await db.from('attendance_events').insert({
      assignment_id: cur.assignment_id, event_type: 'pulse', latitude: cur.latitude, longitude: cur.longitude,
      selfie_url: cur.selfie_url, within_geofence: ok, metadata: { pulse_id: pulse.id },
    });
    await sendText(msg.from, ok ? 'Pulse check passed. Thank you.' : 'Your location is outside the activation zone, so this check failed. Contact your supervisor.');
  }
  return true;
}

