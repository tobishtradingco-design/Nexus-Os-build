import { createServiceClient } from '@/lib/db.server';
import { allow } from '@/lib/ratelimit';
import { sniffImage } from '@/lib/image';
import { isWithinGeofence } from '@/lib/utils';
import { downloadMedia, sendText } from './client';
import type { NormalizedMessage } from './types';

export const CHECKIN = { windowMin: 10, earlyMin: 60, lateMin: 120, maxBytes: 5_000_000 };
const COMMAND = /^\s*(check[\s-]?in|check[\s-]?out)\s*$/i;
const MIN = 60_000;

const phoneVariants = (from: string) => [from, `0${from.slice(3)}`, `+${from}`];
const geo = (a: any) => a?.shifts?.campaign_locations ?? a?.shift_assignments?.shifts?.campaign_locations;

async function findTalent(from: string) {
  const { data } = await createServiceClient().from('talent').select('id, full_name').in('phone', phoneVariants(from)).limit(1).maybeSingle();
  return data as { id: string; full_name: string } | null;
}

/** Handles the CHECKIN and CHECKOUT commands plus the selfie and location replies. Returns true when the message was consumed. */
export async function handleCheckin(msg: NormalizedMessage): Promise<boolean> {
  if (msg.type === 'text') {
    const m = COMMAND.exec(msg.text);
    return m ? startAttempt(msg, /out/i.test(m[1]) ? 'check_out' : 'check_in') : false;
  }
  if (msg.type === 'location' || msg.type === 'image') return collect(msg);
  return false;
}

async function startAttempt(msg: NormalizedMessage, kind: 'check_in' | 'check_out'): Promise<boolean> {
  const talent = await findTalent(msg.from);
  if (!talent) return false;
  if (!(await allow(`checkin:${talent.id}`, 12, 3600))) { await sendText(msg.from, 'Too many attempts. Please speak to your supervisor.'); return true; }

  const db = createServiceClient();
  const wanted = kind === 'check_in' ? ['confirmed'] : ['checked_in'];
  const { data } = await db.from('shift_assignments')
    .select('id, status, shifts!inner(title, starts_at, ends_at, campaign_locations(latitude, longitude, geofence_radius_m))')
    .eq('talent_id', talent.id).in('status', wanted);
  const now = Date.now();
  const open = ((data ?? []) as any[]).find(a => now >= new Date(a.shifts.starts_at).getTime() - CHECKIN.earlyMin * MIN && now <= new Date(a.shifts.ends_at).getTime() + CHECKIN.lateMin * MIN);
  if (!open) {
    const why = kind === 'check_in'
      ? 'You have no confirmed shift starting now. Check-in opens one hour before the shift. If you have not signed your contract and confirmed the dress code, finish that first.'
      : 'You are not checked in to a shift right now.';
    await sendText(msg.from, why); return true;
  }
  if (!geo(open)) { await sendText(msg.from, 'This shift has no venue location set. Please contact your supervisor.'); return true; }

  await db.from('checkin_attempts').update({ status: 'failed', decided_at: new Date().toISOString() }).eq('assignment_id', open.id).eq('status', 'open').lt('deadline_at', new Date().toISOString());
  const ins = await db.from('checkin_attempts').insert({ assignment_id: open.id, kind, deadline_at: new Date(now + CHECKIN.windowMin * MIN).toISOString() }).select('id').single();
  if (ins.error && ins.error.code !== '23505') { await sendText(msg.from, 'Something went wrong. Please try again.'); return true; }
  await sendText(msg.from, `${kind === 'check_in' ? 'Check-in' : 'Check-out'} for ${open.shifts.title} started. Within ${CHECKIN.windowMin} minutes send (1) a selfie in your uniform and (2) your location: tap the attachment icon, choose Location, then Send your current location.`);
  return true;
}

async function collect(msg: NormalizedMessage): Promise<boolean> {
  const talent = await findTalent(msg.from);
  if (!talent) return false;
  const db = createServiceClient();
  const { data: att } = await db.from('checkin_attempts')
    .select('id, assignment_id, kind, shift_assignments!inner(talent_id, shifts(campaign_locations(latitude, longitude, geofence_radius_m)))')
    .eq('status', 'open').gt('deadline_at', new Date().toISOString()).eq('shift_assignments.talent_id', talent.id)
    .order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!att) return false;

  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {};
  if (msg.type === 'location' && msg.latitude != null && msg.longitude != null) {
    const loc = geo(att);
    const inside = loc ? isWithinGeofence(msg.latitude, msg.longitude, Number(loc.latitude), Number(loc.longitude), loc.geofence_radius_m) : false;
    Object.assign(patch, { latitude: msg.latitude, longitude: msg.longitude, within_geofence: inside, location_received_at: now });
  }
  if (msg.type === 'image' && msg.mediaId) {
    const buf = await downloadMedia(msg.mediaId);
    if (buf.length > CHECKIN.maxBytes || !sniffImage(buf)) { await sendText(msg.from, 'That photo could not be used. Please send a normal selfie.'); return true; }
    const path = `${att.id}.jpg`;
    const up = await db.storage.from('checkin-selfies').upload(path, buf, { contentType: 'image/jpeg', upsert: true });
    if (up.error) { await sendText(msg.from, 'Photo upload failed. Please send it again.'); return true; }
    Object.assign(patch, { selfie_url: path, selfie_received_at: now });
  }
  if (!Object.keys(patch).length) return true;
  await db.from('checkin_attempts').update(patch).eq('id', att.id).eq('status', 'open');

  const { data: cur } = await db.from('checkin_attempts').select('id, assignment_id, kind, latitude, longitude, within_geofence, selfie_url, location_received_at, selfie_received_at').eq('id', att.id).single();
  if (!cur) return true;
  if (!cur.location_received_at) { await sendText(msg.from, 'Selfie received. Now send your current location.'); return true; }
  if (!cur.selfie_received_at) { await sendText(msg.from, 'Location received. Now send your selfie.'); return true; }

  const ok = cur.within_geofence === true;
  const { data: done } = await db.from('checkin_attempts').update({ status: ok ? 'passed' : 'failed', decided_at: now }).eq('id', att.id).eq('status', 'open').select('id');
  if (!done?.length) return true;
  if (!ok) { await sendText(msg.from, 'You are outside the venue area, so this was not accepted. Move to the venue and send CHECKIN again.'); return true; }

  const checkIn = cur.kind === 'check_in';
  const upd = await db.from('shift_assignments')
    .update(checkIn ? { status: 'checked_in', checked_in_at: now } : { status: 'checked_out', checked_out_at: now })
    .eq('id', cur.assignment_id).eq('status', checkIn ? 'confirmed' : 'checked_in').select('id');
  if (!upd.data?.length) { await sendText(msg.from, 'Your shift status changed while we were checking you. Please speak to your supervisor.'); return true; }
  await db.from('attendance_events').insert({
    assignment_id: cur.assignment_id, event_type: cur.kind, latitude: cur.latitude, longitude: cur.longitude, selfie_url: cur.selfie_url,
    within_geofence: true, metadata: { method: 'whatsapp', attempt_id: att.id },
  });
  await sendText(msg.from, checkIn ? 'You are checked in. Your supervisor will review your uniform. Have a great shift.' : 'You are checked out. Thank you.');
  return true;
}

