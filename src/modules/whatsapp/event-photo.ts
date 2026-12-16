import crypto from 'crypto';
import { createServiceClient } from '@/lib/db.server';
import { allow } from '@/lib/ratelimit';
import { downloadMedia, sendText } from './client';
import type { NormalizedMessage } from './types';

const MAX_BYTES = 5_000_000;

export async function handleEventPhoto(msg: NormalizedMessage): Promise<boolean> {
  if (msg.type !== 'image' || !msg.mediaId) return false;
  const db = createServiceClient();
  const { data: talent } = await db.from('talent').select('id').in('phone', [msg.from, `0${msg.from.slice(3)}`, `+${msg.from}`]).limit(1).maybeSingle();
  if (!talent) return false;
  const { data: a } = await db.from('shift_assignments').select('id, shifts!inner(campaign_id, location_id)').eq('talent_id', talent.id).eq('status', 'checked_in').limit(1).maybeSingle();
  if (!a) return false;
  if (!(await allow(`photo:${talent.id}`, 60, 3600))) { await sendText(msg.from, 'Photo limit reached for this hour.'); return true; }

  let buf: Buffer;
  try { buf = await downloadMedia(msg.mediaId, MAX_BYTES); } catch { await sendText(msg.from, 'We could not read that photo. Please send a smaller one.'); return true; }
  if (buf.length > MAX_BYTES) { await sendText(msg.from, 'That photo is too large. Please send a smaller one.'); return true; }
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf.length > 8 && buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  if (!isJpeg && !isPng) { await sendText(msg.from, 'Please send a normal photo (JPEG or PNG).'); return true; }
  const campaignId = (a as any).shifts.campaign_id as string;
  const path = `${campaignId}/${crypto.randomUUID()}.${isPng ? 'png' : 'jpg'}`;
  const up = await db.storage.from('event-photos').upload(path, buf, { contentType: isPng ? 'image/png' : 'image/jpeg' });
  if (up.error) return true;
  await db.from('event_photos').insert({ campaign_id: campaignId, location_id: (a as any).shifts.location_id, assignment_id: a.id, talent_id: talent.id, file_path: path, status: 'pending' });
  await sendText(msg.from, 'Photo received. Thank you.');
  return true;
}

