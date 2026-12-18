import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, sendTemplate: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/modules/whatsapp/client', () => ({ sendTemplate: m.sendTemplate }));

import { POST } from '@/app/api/mpesa/result/route';
import { warmSecretsCache } from '@/modules/secrets/desk';

const result = (code: number) => ({ Result: { ResultCode: code, ResultDesc: code ? 'Insufficient funds' : 'OK', OriginatorConversationID: 'payout-l1-1', TransactionID: 'SJ12ABC' } });
const post = (body: unknown, s = 'cb-secret') => POST(new NextRequest(`http://localhost/api/mpesa/result?s=${s}`, { method: 'POST', body: JSON.stringify(body) }));
const tx = { data: { payout_line_id: 'l1', amount: 1235, phone_number: '254700000001' } };
const lineRow = { data: { payroll_run_id: 'r1', talent: { full_name: 'Amina' } } };
let prev: string | undefined;
beforeEach(async () => {
  prev = process.env.MPESA_CALLBACK_SECRET;
  process.env.MPESA_CALLBACK_SECRET = 'cb-secret';
  m.sendTemplate.mockResolvedValue({});
  m.db = createMockDb();
  await warmSecretsCache();
});
afterEach(() => { if (prev === undefined) delete process.env.MPESA_CALLBACK_SECRET; else process.env.MPESA_CALLBACK_SECRET = prev; });

describe('POST /api/mpesa/result', () => {
  it('rejects callbacks without the shared secret', async () => {
    m.db = createMockDb();
    expect((await post(result(0), 'wrong')).status).toBe(401);
    expect(m.db.log).toHaveLength(0);
  });

  it('marks the line paid, sends a receipt and completes the run when nothing is left', async () => {
    m.db = createMockDb({
      'mpesa_transactions.update': tx,
      'payout_lines.select': { ...lineRow, count: 0 },
    });
    expect((await post(result(0))).status).toBe(200);
    expect(m.db.find('mpesa_transactions', 'update')?.args[0]).toMatchObject({ status: 'success', daraja_reference: 'SJ12ABC' });
    expect(m.db.all('payout_lines', 'update')[0].args[0]).toEqual({ status: 'paid' });
    expect(m.sendTemplate).toHaveBeenCalledWith('254700000001', 'payout_receipt_v1', expect.any(Array));
    expect(m.db.find('payroll_runs', 'update')?.args[0]).toEqual({ status: 'completed' });
  });

  it('keeps the run open while other lines are unpaid', async () => {
    m.db = createMockDb({ 'mpesa_transactions.update': tx, 'payout_lines.select': { ...lineRow, count: 4 } });
    await post(result(0));
    expect(m.db.find('payroll_runs', 'update')).toBeUndefined();
  });

  it('marks a failed payment and flags the run partial without sending a receipt', async () => {
    m.db = createMockDb({ 'mpesa_transactions.update': tx, 'payout_lines.select': lineRow });
    await post(result(2001));
    expect(m.db.find('mpesa_transactions', 'update')?.args[0]).toMatchObject({ status: 'failed', result_code: '2001' });
    expect(m.db.all('payout_lines', 'update')[0].args[0]).toEqual({ status: 'failed' });
    expect(m.db.find('payroll_runs', 'update')?.args[0]).toEqual({ status: 'partial' });
    expect(m.sendTemplate).not.toHaveBeenCalled();
  });

  it('ignores replayed callbacks for transactions that are no longer pending', async () => {
    m.db = createMockDb({ 'mpesa_transactions.update': { data: null } });
    expect((await post(result(0))).status).toBe(200);
    expect(m.db.find('payout_lines', 'update')).toBeUndefined();
    expect(m.sendTemplate).not.toHaveBeenCalled();
  });

  it('still confirms the payment when the WhatsApp receipt fails', async () => {
    m.sendTemplate.mockRejectedValue(new Error('window closed'));
    m.db = createMockDb({ 'mpesa_transactions.update': tx, 'payout_lines.select': { ...lineRow, count: 0 } });
    expect((await post(result(0))).status).toBe(200);
    expect(m.db.all('payout_lines', 'update')[0].args[0]).toEqual({ status: 'paid' });
  });

  it('acknowledges malformed bodies', async () => {
    m.db = createMockDb();
    expect((await post({ nothing: true })).status).toBe(200);
  });
});

