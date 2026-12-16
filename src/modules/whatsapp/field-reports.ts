import crypto from 'crypto';
import { createServiceClient } from '@/lib/db.server';
import { allow } from '@/lib/ratelimit';
import { sniffImage } from '@/lib/image';
import { downloadMedia, sendText } from './client';
import { templateNames } from './messages';
import { sendTemplate } from './client';
import { normalizePhone } from './normalize';
import type { NormalizedMessage } from './types';

const MAX_BYTES = 5_000_000;
const COMPETITOR = /^\s*competitor\s+(.+)$/i;
const EXPENSE = /^\s*expense\s+(\d+(?:\.\d{1,2})?)\s*(.*)$/i;
const DONE = /^\s*(done|next)\b/i;

export const parseCompetitor = (caption: string) => {
  const m = COMPETITOR.exec(caption); if (!m) return null;
  const p = /^(.*?)(?:\s+(?:ksh?|kes)?\s*(\d+(?:\.\d{1,2})?))?\s*$/i.exec(m[1].trim());
  const brand = (p?.[1] ?? '').trim().slice(0, 60);
  return brand ? { brand, price: p?.[2] ? Number(p[2]) : null } : null;
};
export const parseExpense = (caption: string) => {
  const m = EXPENSE.exec(caption); if (!m) return null;
  const amount = Number(m[1]);
  return amount > 0 && amount <= 50_000 ? { amount, description: m[2].trim().slice(0, 200) || 'Field expense' } : null;
};

async function crew(from: string) {
  const db = createServiceClient();
  const { data: talent } = await db.from('talent').select('id').in('phone', [from, `0${from.slice(3)}`, `+${from}`]).limit(1).maybeSingle();
  if (!talent) return null;
  const { data: a } = await db.from('shift_assignments').select('id, shifts!inner(campaign_id, location_id)').eq('talent_id', talent.id).eq('status', 'checked_in').limit(1).maybeSingle();
  return a ? { talentId: talent.id as string, campaignId: (a as any).shifts.campaign_id as string, locationId: (a as any).shifts.location_id as string | null } : null;
}

async function storePhoto(msg: NormalizedMessage, folder: string) {
  const buf = await downloadMedia(msg.mediaId!);
  if (buf.length > MAX_BYTES || !sniffImage(buf)) return null;
  const path = `${folder}/${crypto.randomUUID()}.jpg`;
  const up = await createServiceClient().storage.from('event-photos').upload(path, buf, { contentType: 'image/jpeg' });
  return up.error ? null : path;
}

/** Photo with caption "COMPETITOR <brand> <price>" from someone checked in. */
export async function handleCompetitor(msg: NormalizedMessage): Promise<boolean> {
  if (msg.type !== 'image' || !msg.mediaId) return false;
  const parsed = parseCompetitor(msg.text); if (!parsed) return false;
  const who = await crew(msg.from); if (!who) return false;
  if (!(await allow(`competitor:${who.talentId}`, 60, 3600))) { await sendText(msg.from, 'Photo limit reached for this hour.'); return true; }
  const path = await storePhoto(msg, `${who.campaignId}/competitor`);
  if (!path) { await sendText(msg.from, 'That photo could not be used. Please send it again.'); return true; }
  const ins = await createServiceClient().from('competitor_sightings').insert({ campaign_id: who.campaignId, location_id: who.locationId, brand: parsed.brand, observed_price: parsed.price, photo_url: path, captured_by: who.talentId });
  await sendText(msg.from, ins.error ? 'Could not save that. Please try again.' : `Logged ${parsed.brand}${parsed.price ? ` at KES ${parsed.price}` : ''}. Thank you.`);
  return true;
}

/** Photo of a receipt with caption "EXPENSE <amount> <what for>". Goes to a manager for approval; no money moves. */
export async function handleExpense(msg: NormalizedMessage): Promise<boolean> {
  if (msg.type !== 'image' || !msg.mediaId) return false;
  const parsed = parseExpense(msg.text); if (!parsed) return false;
  const who = await crew(msg.from); if (!who) return false;
  if (!(await allow(`expense:${who.talentId}`, 20, 3600))) { await sendText(msg.from, 'Expense limit reached for this hour.'); return true; }
  const path = await storePhoto(msg, `${who.campaignId}/receipts`);
  if (!path) { await sendText(msg.from, 'That photo could not be used. Please send the receipt again.'); return true; }
  const db = createServiceClient();
  const ins = await db.from('expense_requests').insert({ campaign_id: who.campaignId, requested_by_talent: who.talentId, amount: parsed.amount, description: parsed.description, status: 'submitted' }).select('id').single();
  if (ins.error || !ins.data) { await sendText(msg.from, 'Could not save that. Please try again.'); return true; }
  await db.from('expense_receipts').insert({ expense_id: ins.data.id, file_url: path, receipt_total: parsed.amount });
  await sendText(msg.from, `Receipt for KES ${parsed.amount.toLocaleString('en-KE')} received. A manager will approve it.`);
  return true;
}

/** Crew lead replies DONE (or a photo captioned DONE) to tick off the next logistics milestone. */
export async function handleMilestone(msg: NormalizedMessage): Promise<boolean> {
  const isText = msg.type === 'text', isPhoto = msg.type === 'image' && !!msg.mediaId;
  if (!(isText || isPhoto) || !DONE.test(msg.text)) return false;
  const db = createServiceClient();
  const { data: talent } = await db.from('talent').select('id').in('phone', [msg.from, `0${msg.from.slice(3)}`, `+${msg.from}`]).limit(1).maybeSingle();
  if (!talent) return false;
  const { data: job } = await db.from('logistics_jobs').select('id, title, status, client_phone').eq('crew_talent_id', talent.id).in('status', ['pending', 'active']).order('scheduled_start', { ascending: true }).limit(1).maybeSingle();
  if (!job) return false;
  if (!(await allow(`milestone:${talent.id}`, 60, 3600))) { await sendText(msg.from, 'Too many updates. Please wait.'); return true; }
  const { data: ms } = await db.from('job_milestones').select('id, name, sequence, requires_photo, completed_at').eq('job_id', job.id).order('sequence', { ascending: true });
  const list = (ms ?? []) as Array<{ id: string; name: string; requires_photo: boolean; completed_at: string | null }>;
  const next = list.find(m => !m.completed_at);
  if (!next) { await sendText(msg.from, 'This job is already complete.'); return true; }
  if (next.requires_photo && !isPhoto) { await sendText(msg.from, `Send a photo with the caption DONE to finish: ${next.name}.`); return true; }

  let photo: string | null = null;
  if (isPhoto) { photo = await storePhoto(msg, `logistics/${job.id}`); if (!photo) { await sendText(msg.from, 'That photo could not be used. Please send it again.'); return true; } }
  const up = await db.from('job_milestones').update({ completed_at: new Date().toISOString(), photo_url: photo }).eq('id', next.id).is('completed_at', null).select('id');
  if (!up.data?.length) { await sendText(msg.from, 'That step was already recorded.'); return true; }
  const after = list.filter(m => !m.completed_at && m.id !== next.id)[0];
  await db.from('logistics_jobs').update({ status: after ? 'active' : 'completed' }).eq('id', job.id);
  if (job.client_phone) await sendTemplate(normalizePhone(job.client_phone), templateNames.jobUpdate, [{ type: 'body', parameters: [{ type: 'text', text: job.title ?? 'Your job' }, { type: 'text', text: next.name }] }]).catch(() => undefined);
  await sendText(msg.from, after ? `Recorded: ${next.name}. Next: ${after.name}.` : `Recorded: ${next.name}. Job complete.`);
  return true;
}

