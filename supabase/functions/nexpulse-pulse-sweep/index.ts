// Supabase Edge Function: nexpulse-pulse-sweep
// Scans active checked-in shift assignments and idempotently queues due pulse verification checks.
// Protected by CRON_SECRET Bearer authentication and zero-PII logging.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'content-type': 'application/json' },
    });
  }

  const cronSecret = Deno.env.get('CRON_SECRET')?.trim();
  const auth = req.headers.get('authorization') ?? '';
  const supplied = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';

  if (!cronSecret || !supplied || !safeEqual(supplied, cronSecret)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return new Response(JSON.stringify({ error: 'Supabase environment incomplete' }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    });
  }

  const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const now = new Date();
  const cutoffIso = new Date(now.getTime() - 45 * 60_000).toISOString();

  const { data: activeAssignments, error: loadErr } = await db
    .from('shift_assignments')
    .select('id, shift_id, talent_id, checked_in_at, shifts!inner(ends_at)')
    .eq('status', 'checked_in')
    .gt('shifts.ends_at', now.toISOString())
    .limit(100);

  if (loadErr) {
    console.error(JSON.stringify({ event: 'pulse_sweep.load_failed', code: loadErr.code ?? 'DB_ERR' }));
    return new Response(JSON.stringify({ error: 'Failed to inspect active shifts' }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    });
  }

  const candidates = (activeAssignments ?? []) as Array<{
    id: string;
    shift_id: string;
    talent_id: string;
    checked_in_at: string | null;
  }>;

  let queued = 0;
  for (const assignment of candidates) {
    if (assignment.checked_in_at && assignment.checked_in_at > cutoffIso) {
      continue;
    }

    const { data: recentPulses } = await db
      .from('pulse_checks')
      .select('id, sent_at')
      .eq('assignment_id', assignment.id)
      .gte('sent_at', cutoffIso)
      .limit(1);

    if (recentPulses && recentPulses.length > 0) {
      continue;
    }

    const dueAt = new Date(now.getTime() + 10 * 60_000).toISOString();
    const { error: insertErr } = await db.from('pulse_checks').insert({
      assignment_id: assignment.id,
      sent_at: now.toISOString(),
      due_at: dueAt,
      status: 'pending',
    });

    if (!insertErr) {
      await db.from('notification_queue').insert({
        channel: 'whatsapp',
        template: 'pulse_check_v1',
        recipient_id: assignment.talent_id,
        payload: { assignment_id: assignment.id, due_at: dueAt },
        status: 'queued',
      });
      queued++;
    }
  }

  console.log(JSON.stringify({
    event: 'pulse_sweep.complete',
    checked: candidates.length,
    queued,
    ts: now.toISOString(),
  }));

  return new Response(
    JSON.stringify({ ok: true, checkedAssignments: candidates.length, queuedPulses: queued }),
    { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } },
  );
});
