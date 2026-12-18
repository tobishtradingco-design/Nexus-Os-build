import { NextResponse } from 'next/server';
import { guard } from '@/lib/auth';
import { hasSupabaseEndpoint, isSupabaseConfigured } from '@/lib/demo-config';
import { logEvent, newCorrelationId } from '@/lib/logger';

export const dynamic = 'force-dynamic';

export async function GET() {
  const g = await guard('admin.console');
  if (g.error) return g.error;

  const correlationId = newCorrelationId();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const serviceKeyPresent = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());

  if (!hasSupabaseEndpoint() || !url || !anonKey) {
    return NextResponse.json(
      {
        ok: false,
        reachable: false,
        configured: false,
        authActive: false,
        serviceKeyPresent,
        schemaReady: false,
        message: 'NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are not configured yet.',
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const startedAt = Date.now();
  try {
    const [jwksRes, campaignsRes] = await Promise.all([
      fetch(`${url}/auth/v1/.well-known/jwks.json`, {
        signal: AbortSignal.timeout(6000),
      }),
      fetch(`${url}/rest/v1/campaigns?select=id,name,status&limit=3`, {
        headers: {
          apikey: anonKey,
          ...(serviceKeyPresent && process.env.SUPABASE_SERVICE_ROLE_KEY
            ? { Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` }
            : {}),
        },
        signal: AbortSignal.timeout(6000),
      }),
    ]);

    const latencyMs = Date.now() - startedAt;
    const jwksOk = jwksRes.ok;
    const restText = await campaignsRes.text().catch(() => '');
    let schemaReady = campaignsRes.ok;
    let sampleCount = 0;
    let needsMigration = false;
    let diagnostic = '';

    if (campaignsRes.ok) {
      try {
        const parsed = JSON.parse(restText);
        if (Array.isArray(parsed)) {
          sampleCount = parsed.length;
        }
      } catch {
        // ignore JSON parse issues
      }
      diagnostic = `Connected to ${new URL(url).host}. Remote Postgres schema is present (sample campaigns read: ${sampleCount}).`;
    } else if (restText.includes('PGRST205') || campaignsRes.status === 404) {
      schemaReady = false;
      needsMigration = true;
      diagnostic = `Connected to ${new URL(url).host}, but tables are not pushed yet (PGRST205). Run npx supabase link & db push to apply migrations 0001–0017.`;
    } else {
      diagnostic = `Connected to ${new URL(url).host} (HTTP ${campaignsRes.status}). Check secret key and RLS setup.`;
    }

    logEvent('info', 'supabase.connection_check', {
      correlationId,
      jwksOk,
      schemaReady,
      needsMigration,
      authActive: isSupabaseConfigured(),
      latencyMs,
    });

    return NextResponse.json(
      {
        ok: jwksOk,
        reachable: jwksOk,
        configured: true,
        authActive: isSupabaseConfigured(),
        serviceKeyPresent,
        projectHost: new URL(url).host,
        jwksOk,
        schemaReady,
        needsMigration,
        sampleCount,
        latencyMs,
        message: diagnostic,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        reachable: false,
        configured: true,
        authActive: isSupabaseConfigured(),
        serviceKeyPresent,
        schemaReady: false,
        message: 'Could not reach Supabase project endpoint within timeout.',
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
