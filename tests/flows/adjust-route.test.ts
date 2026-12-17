import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, guard: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/auth', () => ({ guard: m.guard }));

import { POST } from '@/app/api/payouts/[id]/adjust/route';

const call = (body: unknown) => POST(new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify(body) }), { params: Promise.resolve({ id: 'l1' }) });
const line = (over: Record<string, unknown> = {}) => ({ id: 'l1', payroll_run_id: 'r1', gross_pay: 4000, transport_allowance: 0, penalties: 0, status: 'pending', payroll_runs: { id: 'r1', status: 'draft' }, ...over });
const setup = (l: unknown) => { m.db = createMockDb({ 'payout_lines.select': { data: l }, 'tax_profiles.select': { data: { rate: 5 } } }); };

beforeEach(() => { m.guard.mockResolvedValue({ user: { id: 'u1', agencyId: 'ag1', role: 'admin' } }); setup(line()); });

describe('POST /api/payouts/[id]/adjust', () => {
  it('passes through auth failures', async () => {
    m.guard.mockResolvedValue({ error: NextResponse.json({}, { status: 403 }) });
    expect((await call({ type: 'penalty', amount: 100, reason: 'late' })).status).toBe(403);
  });
  it('rejects a missing reason', async () => expect((await call({ type: 'penalty', amount: 100, reason: '' })).status).toBe(400));
  it('rejects negative amounts', async () => expect((await call({ type: 'penalty', amount: -5, reason: 'oops' })).status).toBe(400));
  it('404s for a line outside the agency', async () => { setup(null); expect((await call({ type: 'penalty', amount: 100, reason: 'late' })).status).toBe(404); });
  it('refuses to edit a line that is already processing or paid', async () => {
    setup(line({ status: 'paid' }));
    expect((await call({ type: 'penalty', amount: 100, reason: 'late' })).status).toBe(409);
    expect(m.db.find('payout_lines', 'update')).toBeUndefined();
  });
  it('applies a penalty before tax', async () => {
    const res = await call({ type: 'penalty', amount: 500, reason: 'Left early' });
    expect((await res.json()).net).toBe(3325);
    expect(m.db.find('payout_lines', 'update')?.args[0]).toEqual({ transport_allowance: 0, penalties: 500, withholding_tax: 175, net_pay: 3325 });
    expect(m.db.find('payout_adjustments', 'insert')?.args[0]).toMatchObject({ type: 'penalty', amount: 500, created_by: 'u1' });
    expect(m.db.find('audit_log', 'insert')?.args[0]).toMatchObject({ action: 'payout.adjust' });
  });
  it('revokes an approved run before changing a payout amount', async () => {
    m.db = createMockDb({
      'payout_lines.select': { data: line({ status: 'approved', payroll_runs: { id: 'r1', status: 'approved' } }) },
      'payroll_runs.update': { data: [{ id: 'r1' }] },
      'tax_profiles.select': { data: { rate: 5 } },
    });
    const res = await call({ type: 'allowance', amount: 300, reason: 'Transport' });
    expect((await res.json()).approvalRevoked).toBe(true);
    expect(m.db.find('payroll_runs', 'update')?.args[0]).toEqual({ status: 'draft', approved_by: null, approved_at: null });
    expect(m.db.find('payout_lines', 'update')?.args[0]).toMatchObject({ transport_allowance: 300 });
  });
  it('refuses an adjustment when the run is already processing', async () => {
    setup(line({ payroll_runs: { id: 'r1', status: 'processing' } }));
    expect((await call({ type: 'penalty', amount: 100, reason: 'late' })).status).toBe(409);
    expect(m.db.find('payout_lines', 'update')).toBeUndefined();
  });
  it('adds an allowance after tax', async () => {
    const res = await call({ type: 'allowance', amount: 300, reason: 'Transport' });
    expect((await res.json()).net).toBe(4100);
    expect(m.db.find('payout_lines', 'update')?.args[0]).toMatchObject({ transport_allowance: 300, withholding_tax: 200 });
  });
});

