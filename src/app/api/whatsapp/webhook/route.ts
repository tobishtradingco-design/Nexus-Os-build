import { NextRequest, NextResponse } from 'next/server';
import { safeEqual } from '@/lib/token';
import { getSecret, getSecretValue } from '@/modules/secrets/desk';
import { verifyWhatsAppSignature } from '@/modules/whatsapp/signature';
import { handleWebhookPayload } from '@/modules/whatsapp/webhook-handler';
import type { WhatsAppWebhookPayload } from '@/modules/whatsapp/types';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const mode = params.get('hub.mode');
  const token = params.get('hub.verify_token');
  const challenge = params.get('hub.challenge');
  const expectedVerifyToken = await getSecretValue('WHATSAPP_VERIFY_TOKEN');
  if (mode === 'subscribe' && !!token && !!expectedVerifyToken && safeEqual(token, expectedVerifyToken)) {
    return new NextResponse(challenge ?? '', { status: 200 });
  }
  return new NextResponse('Forbidden', { status: 403 });
}

const MAX_WEBHOOK_BYTES = 1_048_576;

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  if (Buffer.byteLength(rawBody, 'utf8') > MAX_WEBHOOK_BYTES) {
    return new NextResponse('Payload too large', { status: 413 });
  }
  const signature = request.headers.get('x-hub-signature-256');
  await getSecret('WHATSAPP_APP_SECRET');
  if (!verifyWhatsAppSignature(rawBody, signature)) {
    return new NextResponse('Invalid signature', { status: 401 });
  }
  let payload: WhatsAppWebhookPayload;
  try { payload = JSON.parse(rawBody); }
  catch { return new NextResponse('Invalid JSON', { status: 400 }); }

  const result = await handleWebhookPayload(payload);
  return NextResponse.json(result, { status: 200 });
}

