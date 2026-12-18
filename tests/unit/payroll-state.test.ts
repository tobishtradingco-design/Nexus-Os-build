import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));

import {
  approvePayrollRun,
  computeRunSnapshotHash,
  invalidatePayrollApproval,
} from '@/modules/payroll/state';

const RUN = '8f14e45f-ceea-467a-9575-d6a1c5f1e2b7';
const LINE = {
  id: 'l1',
  gross_pay: 3500,
  transport_allowance: 500,
  penalties: 0,
  withholding_tax: 200,
  net_pay: 3800,
};

beforeEach(() => {
  m.db = createMockDb();
});

describe('payroll state machine (F1/F2 maker-checker)', () => {
  it('computes a deterministic canonical snapshot hash independent of row order', () => {
    const h1 = computeRunSnapshotHash([LINE, { ...LINE, id: 'l2', net_pay: 4000 }]);
    const h2 = computeRunSnapshotHash([{ ...LINE, id: 'l2', net_pay: 4000 }, LINE]);
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);

    const hMutated = computeRunSnapshotHash([LINE, { ...LINE, id: 'l2', net_pay: 3900 }]);
    expect(hMutated).not.toBe(h1);
  });

  it('refuses self-approval when approver equals run creator (maker-checker)', async () => {
    m.db = createMockDb({
      'payroll_runs.select': { data: { id: RUN, agency_id: 'ag1', status: 'draft', created_by: 'u1' } },
    });
    const res = await approvePayrollRun(RUN, 'u1', 'ag1');
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.status).toBe(403);
    expect(m.db.find('payroll_runs', 'update')).toBeUndefined();
  });

  it('approves a draft run with a distinct checker and records snapshot hash + audit', async () => {
    m.db = createMockDb({
      'payroll_runs.select': { data: { id: RUN, agency_id: 'ag1', status: 'draft', created_by: 'u1' } },
      'payout_lines.select': { data: [LINE] },
      'payroll_runs.update': { data: [{ id: RUN }] },
    });
    const res = await approvePayrollRun(RUN, 'u2', 'ag1');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.status).toBe('approved');
      expect(res.snapshotHash).toBe(computeRunSnapshotHash([LINE]));
    }
    expect(m.db.find('audit_log', 'insert')?.args[0]).toMatchObject({ action: 'payroll.approved', actor_id: 'u2' });
  });

  it('atomically clears approval fields when invalidated after pay change', async () => {
    m.db = createMockDb({
      'payroll_runs.select': { data: { id: RUN, status: 'approved', approved_by: 'u2' } },
    });
    const invalidated = await invalidatePayrollApproval(RUN, 'u1', 'ag1', 'Adjusted penalty');
    expect(invalidated).toBe(true);
    expect(m.db.find('payroll_runs', 'update')?.args[0]).toEqual({
      status: 'draft',
      approved_by: null,
      approved_at: null,
      approval_snapshot_hash: null,
    });
    expect(m.db.find('audit_log', 'insert')?.args[0]).toMatchObject({
      action: 'payroll.approval_invalidated',
      actor_id: 'u1',
    });
  });
});
