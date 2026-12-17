import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, guard: vi.fn(), inAgency: vi.fn(), disburse: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/auth', () => ({ guard: m.guard }));
vi.mock('@/lib/scope', () => ({ runInAgency: m.inAgency }));
vi.mock('@/modules/payroll/disburse', () => ({ disburseLine: m.disburse }));

import { POST } from '@/app/api/payroll/disburse/route';

const RUN = '8f14e45f-ceea-467a-9575-d6a1c5f1e2b7';
const call = () => POST(new NextRequest('http://localhost/api/payroll/disburse', { method: 'POST', body: JSON.stringify({ runId: RUN }) }));
const APPROVED = { 'payroll_runs.select': { data: { status: 'approved', approved_by: 'u2' } } };
const statuses = () => m.db.all('payroll_runs', 'update').map((e: any) => e.args[0].status);

beforeEach(() => {
  m.guard.mockResolvedValue({ user: { id: 'u1', agencyId: 'ag1', role: 'admin' } });
  m.inAgency.mockResolvedValue(true);
  m.disburse.mockResolvedValue({ status: 'processing' });
  m.db = createMockDb({ ...APPROVED, 'payroll_runs.update': { data: [{ id: RUN }] }, 'payout_lines.select': { data: [{ id: 'l1' }, { id: 'l2' }, { id: 'l3' }] } });
});

describe('POST /api/payroll/disburse', () => {
  it('passes through an auth failure', async () => {
    m.guard.mockResolvedValue({ error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) });
    expect((await call()).status).toBe(403);
    expect(m.disburse).not.toHaveBeenCalled();
  });
  it('404s for a run in another agency', async () => {
    m.inAgency.mockResolvedValue(false);
    expect((await call()).status).toBe(404);
    expect(m.disburse).not.toHaveBeenCalled();
  });
  it('refuses to send a run that has not been approved', async () => {
    for (const run of [{ status: 'draft', approved_by: null }, { status: 'approved', approved_by: null }]) {
      m.db = createMockDb({ 'payroll_runs.select': { data: run }, 'payroll_runs.update': { data: [{ id: RUN }] } });
      expect((await call()).status).toBe(409);
      expect(m.db.all('payroll_runs', 'update')).toHaveLength(0);
    }
    expect(m.disburse).not.toHaveBeenCalled();
  });
  it('does not let the approving admin also send the run', async () => {
    m.db = createMockDb({ 'payroll_runs.select': { data: { status: 'approved', approved_by: 'u1' } }, 'payroll_runs.update': { data: [{ id: RUN }] } });
    expect((await call()).status).toBe(409);
    expect(m.disburse).not.toHaveBeenCalled();
  });
  it('returns 409 when another request holds the run lock', async () => {
    m.db = createMockDb({ ...APPROVED, 'payroll_runs.update': { data: [] } });
    expect((await call()).status).toBe(409);
    expect(m.disburse).not.toHaveBeenCalled();
  });
  it('locks the run, pays every eligible line and leaves it processing', async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(m.disburse).toHaveBeenCalledTimes(3);
    expect(statuses()).toEqual(['processing', 'processing']);
    expect(m.db.find('audit_log', 'insert')?.args[0]).toMatchObject({ action: 'payroll.disburse', actor_id: 'u1' });
    expect((await res.json()).status).toBe('processing');
  });
  it('marks the run partial when any line is held or failed', async () => {
    m.disburse.mockResolvedValueOnce({ status: 'held' });
    expect((await (await call()).json()).status).toBe('partial');
    expect(statuses().at(-1)).toBe('partial');
  });
  it('treats a thrown error on one line as a failure without stopping the rest', async () => {
    m.disburse.mockRejectedValueOnce(new Error('db down'));
    const body = await (await call()).json();
    expect(m.disburse).toHaveBeenCalledTimes(3);
    expect(body.status).toBe('partial');
    expect(body.results.filter((r: any) => r.status === 'error')).toHaveLength(1);
  });
});

