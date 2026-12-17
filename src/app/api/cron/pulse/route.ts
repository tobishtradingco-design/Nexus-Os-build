import { NextRequest, NextResponse } from 'next/server';
import { safeEqual } from '@/lib/token';
import { runPulseTick } from '@/modules/attendance/pulse-scheduler';
import { pruneExpired } from '@/modules/maintenance/prune';
import { runHourly, runSweeps } from '@/modules/ops/sweeps';
import { createServiceClient } from '@/lib/db.server';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16 || !safeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) return new NextResponse('Unauthorized', { status: 401 });
  const db = createServiceClient();
  const started = new Date().toISOString();
  const { data: run } = await db.from('system_job_runs').insert({ job_name: 'hourly_ops', status: 'running', started_at: started }).select('id').single();
  try {
    const out: Record<string, unknown> = { ...(await runPulseTick()) };
    let shifts: { data: number | null; error: unknown };
    try { shifts = await db.rpc('sync_shift_statuses', { p_now: new Date().toISOString() }); }
    catch { shifts = { data: null, error: true }; }
    out.shiftStatusTransitions = shifts.error ? 'unavailable' : shifts.data;
    const sweeps = await runSweeps().catch(() => null);
    if (sweeps) Object.assign(out, sweeps);
    if (new Date().getUTCMinutes() < 5) {
      out.pruned = await pruneExpired().catch(() => false);
      const hourly = await runHourly().catch(() => null);
      if (hourly) Object.assign(out, hourly);
    }
    if (run?.id) await db.from('system_job_runs').update({ status: 'succeeded', finished_at: new Date().toISOString(), details: out }).eq('id', run.id);
    return NextResponse.json(out);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown cron failure';
    if (run?.id) await db.from('system_job_runs').update({ status: 'failed', finished_at: new Date().toISOString(), details: { error: message.slice(0, 500) } }).eq('id', run.id);
    return NextResponse.json({ error: 'Scheduled job failed' }, { status: 500 });
  }
}
