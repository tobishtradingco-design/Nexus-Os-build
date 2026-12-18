import { createServiceClient } from '@/lib/db.server';
import { signToken } from '@/lib/token';
import { getSecret, getSecretValue } from '@/modules/secrets/desk';
import { sendTemplate } from '@/modules/whatsapp/client';
import { templateNames } from '@/modules/whatsapp/messages';
import { normalizePhone } from '@/modules/whatsapp/normalize';
import { recomputeScores } from '@/modules/talent/reliability';

export const NO_SHOW_AFTER_MIN = 30;
export const REMINDER_HOURS = [48, 24, 4];
const MIN = 60_000;

/** Fills freed slots from the standby list, oldest first. Capacity is enforced by the database trigger. */
export async function promoteStandby(shiftId: string, slots: number): Promise<number> {
  const db = createServiceClient();
  const { data: waiting } = await db.from('shift_assignments').select('id, talent_id, talent(full_name, phone), shifts(title)')
    .eq('shift_id', shiftId).eq('status', 'standby').order('created_at', { ascending: true }).limit(slots);
  let promoted = 0;
  for (const w of (waiting ?? []) as any[]) {
    const up = await db.from('shift_assignments').update({ status: 'accepted', accepted_at: new Date().toISOString() }).eq('id', w.id).eq('status', 'standby').select('id');
    if (up.error) break;
    if (!up.data?.length) continue;
    const phone = normalizePhone(w.talent.phone);
    await getSecret('APP_SIGNING_SECRET');
    const appUrl = (await getSecretValue('NEXT_PUBLIC_APP_URL')) ?? 'http://127.0.0.1:3000';
    const url = `${appUrl}/contracts/${w.id}?t=${signToken(w.id)}`;
    await db.from('whatsapp_conversations').upsert({ phone, talent_id: w.talent_id, state: 'awaiting_contract', context: { shift_id: shiftId, assignment_id: w.id, contract_url: url, shift_title: w.shifts?.title }, updated_at: new Date().toISOString() }, { onConflict: 'phone' });
    await sendTemplate(phone, templateNames.standbyPromoted, [{ type: 'body', parameters: [{ type: 'text', text: w.talent.full_name }, { type: 'text', text: w.shifts?.title ?? 'your shift' }, { type: 'text', text: url }] }]).catch(() => undefined);
    promoted++;
  }
  return promoted;
}

/** Marks people who never checked in as no-shows once the grace period passes, then promotes standby talent. */
export async function sweepNoShows(now = new Date()) {
  const db = createServiceClient();
  const { data } = await db.from('shift_assignments').select('id, shift_id, shifts!inner(starts_at, ends_at)')
    .in('status', ['confirmed', 'accepted']).lt('shifts.starts_at', new Date(now.getTime() - NO_SHOW_AFTER_MIN * MIN).toISOString()).gt('shifts.ends_at', now.toISOString());
  const rows = (data ?? []) as Array<{ id: string; shift_id: string }>;
  if (!rows.length) return { noShows: 0, promoted: 0 };
  const up = await db.from('shift_assignments').update({ status: 'no_show' }).in('id', rows.map(r => r.id)).in('status', ['confirmed', 'accepted']).select('id, shift_id');
  const marked = (up.data ?? []) as Array<{ id: string; shift_id: string }>;
  const perShift = new Map<string, number>();
  for (const r of marked) perShift.set(r.shift_id, (perShift.get(r.shift_id) ?? 0) + 1);
  let promoted = 0;
  for (const [shiftId, n] of perShift) promoted += await promoteStandby(shiftId, n);
  return { noShows: marked.length, promoted };
}

/** Sends 48h, 24h and 4h reminders to vendors. Only the closest reminder due is sent, and each is sent once. */
export async function sendVendorReminders(now = new Date()) {
  const db = createServiceClient();
  const { data } = await db.from('run_of_show_items').select('id, title, scheduled_at, vendors!inner(name, phone), campaigns!inner(name)')
    .gt('scheduled_at', now.toISOString()).lt('scheduled_at', new Date(now.getTime() + 49 * 60 * MIN).toISOString()).not('vendor_id', 'is', null);
  let sent = 0;
  for (const it of (data ?? []) as any[]) {
    if (!it.vendors?.phone) continue;
    const hoursLeft = (new Date(it.scheduled_at).getTime() - now.getTime()) / (60 * MIN);
    const fresh: number[] = [];
    for (const o of REMINDER_HOURS.filter(h => hoursLeft <= h)) {
      const ins = await db.from('vendor_reminders').insert({ item_id: it.id, offset_hours: o });
      if (!ins.error) fresh.push(o);
    }
    if (!fresh.length) continue;
    const when = new Date(it.scheduled_at).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi' });
    const ok = await sendTemplate(normalizePhone(it.vendors.phone), templateNames.vendorReminder, [{ type: 'body', parameters: [{ type: 'text', text: it.vendors.name }, { type: 'text', text: it.title }, { type: 'text', text: when }, { type: 'text', text: it.campaigns.name }] }]).then(() => true, () => false);
    if (ok) sent++;
  }
  return { reminders: sent };
}

export async function runSweeps(now = new Date()) {
  const [a, b] = await Promise.all([sweepNoShows(now), sendVendorReminders(now)]);
  return { ...a, ...b };
}

export async function runHourly() {
  const { data } = await createServiceClient().from('agencies').select('id');
  let scored = 0;
  for (const a of (data ?? []) as Array<{ id: string }>) scored += await recomputeScores(a.id);
  return { scored };
}

