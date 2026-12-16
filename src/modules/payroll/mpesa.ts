const base = () => process.env.MPESA_ENV === 'production' ? 'https://api.safaricom.co.ke' : 'https://sandbox.safaricom.co.ke';

async function token() {
  const auth = Buffer.from(`${process.env.MPESA_CONSUMER_KEY}:${process.env.MPESA_CONSUMER_SECRET}`).toString('base64');
  const res = await fetch(`${base()}/oauth/v1/generate?grant_type=client_credentials`, { headers: { Authorization: `Basic ${auth}` } });
  if (!res.ok) throw new Error('M-Pesa auth failed');
  return (await res.json()).access_token as string;
}

export async function b2cPay(params: { phone: string; amount: number; idempotencyKey: string }) {
  const res = await fetch(`${base()}/mpesa/b2c/v3/paymentrequest`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      OriginatorConversationID: params.idempotencyKey,
      InitiatorName: process.env.MPESA_INITIATOR_NAME,
      SecurityCredential: process.env.MPESA_SECURITY_CREDENTIAL,
      CommandID: 'BusinessPayment',
      Amount: Math.round(params.amount),
      PartyA: process.env.MPESA_SHORTCODE,
      PartyB: params.phone,
      Remarks: 'Shift payout',
      QueueTimeOutURL: process.env.MPESA_TIMEOUT_URL,
      ResultURL: process.env.MPESA_CALLBACK_URL,
      Occassion: 'Nexpulse',
    }),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok && body.ResponseCode === '0', body };
}

