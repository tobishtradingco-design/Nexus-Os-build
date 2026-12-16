import { NextRequest, NextResponse } from 'next/server';
import { safeEqual } from '@/lib/token';
import { verifyWhatsAppSignature } from '@/modules/whatsapp/signature';
import { handleWebhookPayload } from '@/modules/whatsapp/webhook-handler';
import type { WhatsAppWebhookPayload } from '@/modules/whatsapp/types';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const mode = params.get('hub.mode');
  const token = params.get('hub.verify_token');
  const challenge = params.get('hub.challenge');
  if (mode === 'subscribe' && !!token && !!process.env.WHATSAPP_VERIFY_TOKEN && safeEqual(token, process.env.WHATSAPP_VERIFY_TOKEN)) {
    return new NextResponse(challenge ?? '', { status: 200 });
  }
  return new NextResponse('Forbidden', { status: 403 });
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get('x-hub-signature-256');
  if (!verifyWhatsAppSignature(rawBody, signature)) {
    return new NextResponse('Invalid signature', { status: 401 });
  }
  let payload: WhatsAppWebhookPayload;
  try { payload = JSON.parse(rawBody); }
  catch { return new NextResponse('Invalid JSON', { status: 400 }); }

  const result = await handleWebhookPayload(payload);
  return NextResponse.json(result, { status: 200 });
}

