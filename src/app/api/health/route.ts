import { NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/db.server';
import { logEvent, sanitizeErrorMessage } from '@/lib/logger';
import { getProductionBootCheck } from '@/modules/secrets/desk';

export const dynamic = 'force-dynamic';

export async function GET() {
  const startedAt = Date.now();
  const boot = getProductionBootCheck();

  let dbOk = true;
  let dbError: string | undefined;

  try {
    const db = createServiceClient();
    const { error } = await db.from('agencies').select('id').limit(1);
    if (error) {
      dbOk = false;
      dbError = sanitizeErrorMessage(error.message);
    }
  } catch (err) {
    dbOk = false;
    dbError = sanitizeErrorMessage(err);
  }

  const latencyMs = Math.max(0, Date.now() - startedAt);
  const ready = dbOk && boot.ok;

  if (!ready) {
    logEvent('error', 'health.degraded', {
      dbOk,
      bootOk: boot.ok,
      environment: boot.environment,
      errorCount: boot.errors.length,
    });
  }

  return NextResponse.json(
    {
      ok: ready,
      status: ready ? 'ready' : 'degraded',
      timestamp: new Date().toISOString(),
      latencyMs,
      environment: boot.environment,
      demoMode: boot.demoMode,
      database: dbOk ? 'ok' : 'error',
      rootKeyMode: boot.rootKeyMode,
      prodMockOverride: boot.prodMockOverride,
      errors: boot.errors,
      warnings: boot.warnings,
      ...(dbError ? { databaseMessage: 'Database connectivity check failed' } : {}),
    },
    {
      status: ready ? 200 : 503,
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    },
  );
}
