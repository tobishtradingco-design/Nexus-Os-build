import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, b2c: vi.fn(), approve: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/modules/payroll/mpesa', () => ({ b2cPay: m.b2c }));
vi.mock('@/modules/payroll/service', () => ({ approvePayout: m.approve }));

import { disburseLine } from '@/modules/payroll/disburse';

const line = (over: Record<string, unknown> = {}) => ({ id: 'l1', net_pay: 1234.56, status: 'approved', talent: { phone: '0700000001' }, ...over });
function db(over: Record<string, any> = {}) {
  m.db = createMockDb({ 'payout_lines.select': { data: line() }, 'mpesa_transactions.select': { data: [] }, 'mpesa_transactions.insert': { error: null }, ...over });
}
beforeEach(() => { m.approve.mockResolvedValue({ status: 'approved' }); m.b2c.mockResolvedValue({ ok: true, body: { ConversationID: 'AG_1' } }); });

describe('disburseLine', () => {
  it('sends a rounded amount to a normalised number with an attempt-scoped key', async () => {
    db();
    expect(await disburseLine('l1')).toEqual({ status: 'processing' });
    expect(m.b2c).toHaveBeenCalledWith({ phone: '254700000001', amount: 1235, idempotencyKey: 'payout-l1-1' });
    expect(m.db.find('mpesa_transactions', 'insert')?.args[0]).toMatchObject({ amount: 1235, phone_number: '254700000001', status: 'pending', attempt: 1 });
    expect(m.db.all('payout_lines', 'update').at(-1)?.args[0]).toEqual({ status: 'processing' });
  });

  it('never pays a line that is already paid', async () => {
    db({ 'payout_lines.select': { data: line({ status: 'paid' }) } });
    expect(await disburseLine('l1')).toEqual({ status: 'paid', skipped: true });
    expect(m.b2c).not.toHaveBeenCalled();
  });

  it('heals a line whose callback was missed but has a successful transaction', async () => {
    db({ 'mpesa_transactions.select': { data: [{ status: 'success' }] } });
    expect((await disburseLine('l1')).status).toBe('paid');
    expect(m.db.find('payout_lines', 'update')?.args[0]).toEqual({ status: 'paid' });
    expect(m.b2c).not.toHaveBeenCalled();
  });

  it('does not resend while a transaction is still pending', async () => {
    db({ 'mpesa_transactions.select': { data: [{ status: 'pending' }] } });
    expect(await disburseLine('l1')).toEqual({ status: 'processing', skipped: true });
    expect(m.b2c).not.toHaveBeenCalled();
  });

  it('holds the payout when assets are outstanding', async () => {
    db(); m.approve.mockResolvedValue({ status: 'held', reason: 'Outstanding asset custody' });
    expect((await disburseLine('l1')).status).toBe('held');
    expect(m.b2c).not.toHaveBeenCalled();
  });

  it('retries a failed line under a new key', async () => {
    db({ 'mpesa_transactions.select': { data: [{ status: 'failed' }] } });
    await disburseLine('l1');
    expect(m.b2c).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: 'payout-l1-2' }));
  });

  it('marks the line failed when Safaricom rejects the request', async () => {
    db(); m.b2c.mockResolvedValue({ ok: false, body: { errorMessage: 'Invalid initiator' } });
    expect(await disburseLine('l1')).toEqual({ status: 'failed' });
    expect(m.db.all('mpesa_transactions', 'update').at(-1)?.args[0]).toMatchObject({ status: 'failed' });
    expect(m.db.all('payout_lines', 'update').at(-1)?.args[0]).toEqual({ status: 'failed' });
  });

  it('leaves the transaction pending after a network error so it is never double-sent', async () => {
    db(); m.b2c.mockRejectedValue(new Error('ETIMEDOUT'));
    expect(await disburseLine('l1')).toEqual({ status: 'processing', unknown: true });
    expect(m.db.all('mpesa_transactions', 'update')).toHaveLength(0);
    expect(m.db.all('payout_lines', 'update').some((e: any) => e.args[0].status === 'failed')).toBe(false);
  });

  it('backs off when a concurrent request already inserted the transaction', async () => {
    db({ 'mpesa_transactions.insert': { error: { code: '23505' } } });
    expect(await disburseLine('l1')).toEqual({ status: 'processing', skipped: true });
    expect(m.b2c).not.toHaveBeenCalled();
  });

  it('skips zero-value lines', async () => {
    db({ 'payout_lines.select': { data: line({ net_pay: 0.2 }) } });
    expect((await disburseLine('l1')).status).toBe('skipped');
    expect(m.b2c).not.toHaveBeenCalled();
  });
});

