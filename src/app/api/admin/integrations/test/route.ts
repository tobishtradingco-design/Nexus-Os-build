import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { isValidExternalHttpsUrl } from '@/lib/runtime-config';
import { allow } from '@/lib/ratelimit';

const schema = z.object({
  target: z.enum(['database', 'whatsapp', 'mpesa', 'security']),
});

export async function POST(req: NextRequest) {
  const g = await guard('users.manage');
  if (g.error) return g.error;
  // Each test calls an external provider with live credentials; keep it from being used as a hammer.
  if (!(await allow(`integrations-test:${g.user.id}`, 30, 3600))) return NextResponse.json({ error: 'Too many tests; try again later' }, { status: 429 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid test target' }, { status: 400 });

  const { target } = parsed.data;

  if (target === 'database') {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
    const svc = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
    if (!url || !anon) {
      return NextResponse.json({ ok: false, status: 'incomplete', message: 'Missing: NEXT_PUBLIC_SUPABASE_URL and/or NEXT_PUBLIC_SUPABASE_ANON_KEY' });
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
    const token = process.env.WHATSAPP_TOKEN ?? '';
    const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID ?? '';
    const missing = ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_VERIFY_TOKEN', 'WHATSAPP_APP_SECRET'].filter(k => !process.env[k]);
    if (missing.length) {
      return NextResponse.json({ ok: false, status: 'incomplete', message: `Missing: ${missing.join(', ')}` });
    }
    if (!/^\d{5,24}$/.test(phoneId)) {
      return NextResponse.json({ ok: false, status: 'error', message: 'WHATSAPP_PHONE_NUMBER_ID should be numeric.' });
    }
    try {
      const res = await fetch(`https://graph.facebook.com/v21.0/${phoneId}?fields=display_phone_number,verified_name`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(4000),
      });
      const json = (await res.json().catch(() => ({}))) as { verified_name?: string; display_phone_number?: string };
      if (!res.ok) {
        return NextResponse.json({ ok: false, status: 'error', message: `Graph API rejected the credentials (HTTP ${res.status}).` });
      }
      return NextResponse.json({ ok: true, status: 'connected', message: `Connected: ${json.verified_name ?? json.display_phone_number ?? phoneId}` });
    } catch {
      return NextResponse.json({ ok: false, status: 'error', message: 'Network error reaching Meta Graph API.' });
    }
  }

  if (target === 'mpesa') {
    const required = ['MPESA_SHORTCODE', 'MPESA_CONSUMER_KEY', 'MPESA_CONSUMER_SECRET', 'MPESA_INITIATOR_NAME', 'MPESA_SECURITY_CREDENTIAL', 'MPESA_CALLBACK_SECRET'];
    const missing = required.filter(k => !process.env[k]);
    if (missing.length) {
      return NextResponse.json({ ok: false, status: 'incomplete', message: `Missing: ${missing.join(', ')}` });
    }
    const env = process.env.MPESA_ENV === 'production' ? 'api.safaricom.co.ke' : 'sandbox.safaricom.co.ke';
    const auth = Buffer.from(`${process.env.MPESA_CONSUMER_KEY}:${process.env.MPESA_CONSUMER_SECRET}`).toString('base64');
    try {
      const res = await fetch(`https://${env}/oauth/v1/generate?grant_type=client_credentials`, {
        headers: { Authorization: `Basic ${auth}` },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, status: 'error', message: `Daraja OAuth rejected credentials (HTTP ${res.status}).` });
      }
      return NextResponse.json({ ok: true, status: 'connected', message: `Safaricom Daraja (${env}) OAuth token verified.` });
    } catch {
      return NextResponse.json({ ok: false, status: 'error', message: 'Network error reaching Safaricom Daraja.' });
    }
  }

  // security
  const missing = ['APP_SIGNING_SECRET', 'CRON_SECRET', 'NEXT_PUBLIC_APP_URL'].filter(k => !process.env[k]);
  if (missing.length) {
    return NextResponse.json({ ok: false, status: 'incomplete', message: `Missing: ${missing.join(', ')}` });
  }
  return NextResponse.json({
    ok: true,
    status: 'ready',
    message: 'All signing & cron secrets are configured.',
  });
}
