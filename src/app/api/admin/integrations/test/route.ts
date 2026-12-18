import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { isValidExternalHttpsUrl } from '@/lib/runtime-config';
import { isDemoMode } from '@/lib/mock-supabase';
import { getSecretValue } from '@/modules/secrets/desk';

const schema = z.object({
  target: z.enum(['database', 'whatsapp', 'mpesa', 'security']),
});

export async function POST(req: NextRequest) {
  const g = await guard('integrations.manage');
  if (g.error) return g.error;

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid test target' }, { status: 400 });

  const { target } = parsed.data;

  if (target === 'database') {
    const url = (await getSecretValue('NEXT_PUBLIC_SUPABASE_URL')) ?? '';
    const anon = (await getSecretValue('NEXT_PUBLIC_SUPABASE_ANON_KEY')) ?? '';
    const svc = (await getSecretValue('SUPABASE_SERVICE_ROLE_KEY')) ?? '';
    if (!url || !anon) {
      return NextResponse.json({ ok: true, status: 'demo', message: 'In-memory Demo Store active. Add Supabase URL & keys to connect live Postgres.' });
    }
    if (!isValidExternalHttpsUrl(url)) {
      return NextResponse.json({ ok: false, status: 'error', message: 'Supabase URL must be a valid external HTTPS URL.' }, { status: 400 });
    }
    if (!svc) {
      return NextResponse.json({ ok: false, status: 'warning', message: 'SUPABASE_SERVICE_ROLE_KEY is missing; server-side queries need it.' });
    }
    try {
      const res = await fetch(`${url.replace(/\/$/, '')}/rest/v1/`, {
        headers: { apikey: anon },
        signal: AbortSignal.timeout(4000),
      });
      return NextResponse.json({
        ok: res.status < 500,
        status: res.status < 500 ? 'connected' : 'error',
        message: res.status < 500 ? `Supabase reachable (HTTP ${res.status}).` : `Supabase returned HTTP ${res.status}.`,
      });
    } catch {
      return NextResponse.json({ ok: false, status: 'error', message: 'Could not reach Supabase endpoint.' });
    }
  }

  if (target === 'whatsapp') {
    const [token, phoneId, verifyToken, appSecret] = await Promise.all([
      getSecretValue('WHATSAPP_TOKEN'),
      getSecretValue('WHATSAPP_PHONE_NUMBER_ID'),
      getSecretValue('WHATSAPP_VERIFY_TOKEN'),
      getSecretValue('WHATSAPP_APP_SECRET'),
    ]);
    const map: Record<string, string | undefined> = {
      WHATSAPP_TOKEN: token,
      WHATSAPP_PHONE_NUMBER_ID: phoneId,
      WHATSAPP_VERIFY_TOKEN: verifyToken,
      WHATSAPP_APP_SECRET: appSecret,
    };
    const missing = Object.entries(map).filter(([, v]) => !v).map(([k]) => k);
    if (missing.length) {
      return NextResponse.json({ ok: false, status: 'incomplete', message: `Missing: ${missing.join(', ')}` });
    }
    if (!/^\d{5,24}$/.test(phoneId ?? '')) {
      return NextResponse.json({ ok: false, status: 'error', message: 'WHATSAPP_PHONE_NUMBER_ID should be numeric.' });
    }
    try {
      const res = await fetch(`https://graph.facebook.com/v21.0/${phoneId}?fields=display_phone_number,verified_name`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(4000),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        return NextResponse.json({ ok: false, status: 'error', message: json?.error?.message ?? `Graph API HTTP ${res.status}` });
      }
      return NextResponse.json({ ok: true, status: 'connected', message: `Connected: ${json.verified_name ?? json.display_phone_number ?? phoneId}` });
    } catch {
      return NextResponse.json({ ok: false, status: 'error', message: 'Network error reaching Meta Graph API.' });
    }
  }

  if (target === 'mpesa') {
    const [shortcode, ck, cs, initiator, secCred, cbSecret, mpesaEnv] = await Promise.all([
      getSecretValue('MPESA_SHORTCODE'),
      getSecretValue('MPESA_CONSUMER_KEY'),
      getSecretValue('MPESA_CONSUMER_SECRET'),
      getSecretValue('MPESA_INITIATOR_NAME'),
      getSecretValue('MPESA_SECURITY_CREDENTIAL'),
      getSecretValue('MPESA_CALLBACK_SECRET'),
      getSecretValue('MPESA_ENV'),
    ]);
    const map: Record<string, string | undefined> = {
      MPESA_SHORTCODE: shortcode,
      MPESA_CONSUMER_KEY: ck,
      MPESA_CONSUMER_SECRET: cs,
      MPESA_INITIATOR_NAME: initiator,
      MPESA_SECURITY_CREDENTIAL: secCred,
      MPESA_CALLBACK_SECRET: cbSecret,
    };
    const missing = Object.entries(map).filter(([, v]) => !v).map(([k]) => k);
    if (missing.length) {
      return NextResponse.json({ ok: false, status: 'incomplete', message: `Missing: ${missing.join(', ')}` });
    }
    const envHost = mpesaEnv === 'production' ? 'api.safaricom.co.ke' : 'sandbox.safaricom.co.ke';
    const auth = Buffer.from(`${ck}:${cs}`).toString('base64');
    try {
      const res = await fetch(`https://${envHost}/oauth/v1/generate?grant_type=client_credentials`, {
        headers: { Authorization: `Basic ${auth}` },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, status: 'error', message: `Daraja OAuth rejected credentials (HTTP ${res.status}).` });
      }
      return NextResponse.json({ ok: true, status: 'connected', message: `Safaricom Daraja (${envHost}) OAuth token verified.` });
    } catch {
      return NextResponse.json({ ok: false, status: 'error', message: 'Network error reaching Safaricom Daraja.' });
    }
  }

  // security
  const [signing, cron, appUrl] = await Promise.all([
    getSecretValue('APP_SIGNING_SECRET'),
    getSecretValue('CRON_SECRET'),
    getSecretValue('NEXT_PUBLIC_APP_URL'),
  ]);
  const secMap: Record<string, string | undefined> = {
    APP_SIGNING_SECRET: signing,
    CRON_SECRET: cron,
    NEXT_PUBLIC_APP_URL: appUrl,
  };
  const missing = Object.entries(secMap).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) {
    return NextResponse.json({ ok: false, status: 'incomplete', message: `Missing: ${missing.join(', ')}` });
  }
  return NextResponse.json({
    ok: true,
    status: 'ready',
    message: isDemoMode()
      ? 'Security secrets resolved cleanly via Secrets Desk / runtime.'
      : 'All signing & cron secrets are configured.',
  });
}
