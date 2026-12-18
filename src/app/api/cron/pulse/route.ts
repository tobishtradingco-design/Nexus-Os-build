import { NextRequest, NextResponse } from 'next/server';
import { safeEqual } from '@/lib/token';
import { getSecretValue } from '@/modules/secrets/desk';
import { runPulseTick } from '@/modules/attendance/pulse-scheduler';
import { pruneExpired } from '@/modules/maintenance/prune';
import { runHourly, runSweeps } from '@/modules/ops/sweeps';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

export async function GET(req: NextRequest) {
  const secret = await getSecretValue('CRON_SECRET');
  if (!secret || secret.length < 16 || !safeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) return new NextResponse('Unauthorized', { status: 401 });
  const out: Record<string, unknown> = { ...(await runPulseTick()) };
  const sweeps = await runSweeps().catch(() => null);
  if (sweeps) Object.assign(out, sweeps);
  if (new Date().getUTCMinutes() < 5) {
    out.pruned = await pruneExpired().catch(() => false);
    const hourly = await runHourly().catch(() => null);
    if (hourly) Object.assign(out, hourly);
  }
  return NextResponse.json(out);
}

