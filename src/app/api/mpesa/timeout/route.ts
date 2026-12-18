import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/db.server';
import { safeEqual } from '@/lib/token';
import { getSecretValue } from '@/modules/secrets/desk';

export async function POST(req: NextRequest) {
  const secret = await getSecretValue('MPESA_CALLBACK_SECRET');
  if (!secret || !safeEqual(req.nextUrl.searchParams.get('s') ?? '', secret)) return new NextResponse('Unauthorized', { status: 401 });
  const body = await req.json().catch(() => ({}));
  await createServiceClient().from('audit_log').insert({ action: 'mpesa.timeout', entity_type: 'mpesa_transaction', metadata: body });
  return NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });
}

