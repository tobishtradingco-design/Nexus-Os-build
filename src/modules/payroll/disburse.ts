import { createServiceClient } from '@/lib/db.server';
import { normalizePhone } from '@/modules/whatsapp/normalize';
import { b2cPay } from './mpesa';
import { approvePayout } from './service';

export async function disburseLine(payoutLineId: string) {
  const db = createServiceClient();
  const { data: line } = await db.from('payout_lines').select('id, net_pay, status, talent(phone)').eq('id', payoutLineId).single();
  if (!line) throw new Error('Line not found');
  if (line.status === 'paid') return { status: 'paid', skipped: true };

  const { data: prior } = await db.from('mpesa_transactions').select('status').eq('payout_line_id', payoutLineId);
  const txs = (prior ?? []) as Array<{ status: string }>;
  if (txs.some(t => t.status === 'success')) {
    await db.from('payout_lines').update({ status: 'paid' }).eq('id', payoutLineId);
    return { status: 'paid', skipped: true };
  }
  if (txs.some(t => t.status === 'pending')) return { status: 'processing', skipped: true };

  const gate = await approvePayout(payoutLineId);
  if (gate.status === 'held') return gate;

  const amount = Math.round(Number(line.net_pay));
  if (amount < 1) return { status: 'skipped', reason: 'Zero net pay' };

  const attempt = txs.length + 1;
  const key = `payout-${payoutLineId}-${attempt}`;
  const phone = normalizePhone((line as any).talent.phone);
  const ins = await db.from('mpesa_transactions').insert({ payout_line_id: payoutLineId, idempotency_key: key, phone_number: phone, amount, status: 'pending', attempt });
  if (ins.error?.code === '23505') return { status: 'processing', skipped: true };
  if (ins.error) throw ins.error;

  await db.from('payout_lines').update({ status: 'processing' }).eq('id', payoutLineId);
  let res: { ok: boolean; body: any };
  try {
    res = await b2cPay({ phone, amount, idempotencyKey: key });
  } catch {
    return { status: 'processing', unknown: true };
  }
  if (!res.ok) {
    await db.from('mpesa_transactions').update({ status: 'failed', result_desc: JSON.stringify(res.body).slice(0, 500) }).eq('idempotency_key', key);
    await db.from('payout_lines').update({ status: 'failed' }).eq('id', payoutLineId);
    return { status: 'failed' };
  }
  await db.from('mpesa_transactions').update({ conversation_id: res.body.ConversationID }).eq('idempotency_key', key);
  return { status: 'processing' };
}

