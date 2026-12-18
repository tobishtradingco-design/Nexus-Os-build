import { logEvent, sanitizeErrorMessage } from '@/lib/logger';
import { getSecretValue } from '@/modules/secrets/desk';

const MPESA_TIMEOUT_MS = 12_000;

async function baseUrl() {
  const env = await getSecretValue('MPESA_ENV');
  return env === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';
}

async function token() {
  const [consumerKey, consumerSecret, apiBase] = await Promise.all([
    getSecretValue('MPESA_CONSUMER_KEY'),
    getSecretValue('MPESA_CONSUMER_SECRET'),
    baseUrl(),
  ]);
  if (!consumerKey || !consumerSecret) throw new Error('M-Pesa credentials are not configured');
  const auth = Buffer.from(`${consumerKey}:${consumerSecret}`).toString('base64');
  const res = await fetch(`${apiBase}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${auth}` },
    signal: AbortSignal.timeout(MPESA_TIMEOUT_MS),
  });
  if (!res.ok) {
    logEvent('error', 'mpesa.oauth_failed', { status: res.status });
    throw new Error('M-Pesa auth failed');
  }
  const payload = await res.json().catch(() => null);
  if (!payload?.access_token) throw new Error('M-Pesa auth response missing access token');
  return payload.access_token as string;
}

export async function b2cPay(params: { phone: string; amount: number; idempotencyKey: string }) {
  const [apiBase, bearer, initiatorName, securityCredential, shortcode, timeoutUrl, callbackUrl] = await Promise.all([
    baseUrl(),
    token(),
    getSecretValue('MPESA_INITIATOR_NAME'),
    getSecretValue('MPESA_SECURITY_CREDENTIAL'),
    getSecretValue('MPESA_SHORTCODE'),
    getSecretValue('MPESA_TIMEOUT_URL'),
    getSecretValue('MPESA_CALLBACK_URL'),
  ]);
  try {
    const res = await fetch(`${apiBase}/mpesa/b2c/v3/paymentrequest`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(MPESA_TIMEOUT_MS),
      body: JSON.stringify({
        OriginatorConversationID: params.idempotencyKey,
        InitiatorName: initiatorName,
        SecurityCredential: securityCredential,
        CommandID: 'BusinessPayment',
        Amount: Math.round(params.amount),
        PartyA: shortcode,
        PartyB: params.phone,
        Remarks: 'Shift payout',
        QueueTimeOutURL: timeoutUrl,
        ResultURL: callbackUrl,
        Occassion: 'Nexpulse',
      }),
    });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok && body.ResponseCode === '0', body };
  } catch (err) {
    logEvent('error', 'mpesa.b2c_request_error', {
      idempotencyKey: params.idempotencyKey,
      message: sanitizeErrorMessage(err),
    });
    return { ok: false, body: { errorMessage: 'M-Pesa provider request timed out or failed' } };
  }
}

