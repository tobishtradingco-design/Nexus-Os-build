import { NextRequest, NextResponse } from 'next/server';
import { createServiceClient } from '@/lib/db.server';
import { safeEqual } from '@/lib/token';
import { getSecretValue } from '@/modules/secrets/desk';
import { sendTemplate } from '@/modules/whatsapp/client';
import { templateNames } from '@/modules/whatsapp/messages';

const ack = () => NextResponse.json({ ResultCode: 0, ResultDesc: 'Accepted' });

export async function POST(req: NextRequest) {
  const secret = await getSecretValue('MPESA_CALLBACK_SECRET');
  if (!secret || !safeEqual(req.nextUrl.searchParams.get('s') ?? '', secret)) return new NextResponse('Unauthorized', { status: 401 });
  const body = await req.json().catch(() => null);
  const r = body?.Result;
  if (!r?.OriginatorConversationID) return ack();

  const db = createServiceClient();
  const ok = Number(r.ResultCode) === 0;
  const { data: tx } = await db.from('mpesa_transactions').update({
    status: ok ? 'success' : 'failed', result_code: String(r.ResultCode), result_desc: r.ResultDesc,
    daraja_reference: r.TransactionID ?? null, completed_at: new Date().toISOString(),
  }).eq('idempotency_key', r.OriginatorConversationID).eq('status', 'pending').select('payout_line_id, amount, phone_number').maybeSingle();
  if (!tx) return ack();

  await db.from('payout_lines').update({ status: ok ? 'paid' : 'failed' }).eq('id', tx.payout_line_id);
  const { data: line } = await db.from('payout_lines').select('payroll_run_id, talent(full_name)').eq('id', tx.payout_line_id).single();
  const runId = (line as any)?.payroll_run_id as string | undefined;

  if (ok) {
    try {
      await sendTemplate(tx.phone_number, templateNames.payoutReceipt, [{ type: 'body', parameters: [
        { type: 'text', text: (line as any)?.talent?.full_name ?? 'there' }, { type: 'text', text: `KES ${Number(tx.amount).toLocaleString('en-KE')}` }, { type: 'text', text: String(r.TransactionID ?? '') },
      ] }]);
    } catch { /* receipt is best effort */ }
  }
  if (runId) {
    if (ok) {
      const { count } = await db.from('payout_lines').select('id', { count: 'exact', head: true }).eq('payroll_run_id', runId).neq('status', 'paid');
      if (count === 0) await db.from('payroll_runs').update({ status: 'completed' }).eq('id', runId);
    } else {
      await db.from('payroll_runs').update({ status: 'partial' }).eq('id', runId).eq('status', 'processing');
    }
  }
  return ack();
}

