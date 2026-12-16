import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));

import { buildPayrollRun } from '@/modules/payroll/run';

const asg = (id: string, outAt = '2026-12-16T14:00:00Z') => ({
  id, talent_id: `t-${id}`, checked_in_at: '2026-12-16T06:00:00Z', checked_out_at: outAt,
  shifts: { pay_rate: 4000, starts_at: '2026-12-16T06:00:00Z', ends_at: '2026-12-16T14:00:00Z' },
});
const setup = (over: Record<string, any> = {}) => {
  m.db = createMockDb({
    'tax_profiles.select': { data: { rate: 5 } }, 'shift_assignments.select': { data: [asg('a1'), asg('a2')] },
    'payout_lines.select': { data: [{ assignment_id: 'a1' }] }, 'payroll_runs.insert': { data: { id: 'r1' } }, 'payout_lines.insert': { error: null }, ...over,
  });
};
const inserted = () => m.db.find('payout_lines', 'insert').args[0] as any[];

beforeEach(() => setup());

describe('buildPayrollRun', () => {
  it('creates lines only for assignments that have not been paid out', async () => {
    expect(await buildPayrollRun('ag1', 'c1', 'u1')).toMatchObject({ runId: 'r1', lines: 1, taxRate: 0.05 });
    expect(inserted()).toHaveLength(1);
    expect(inserted()[0]).toMatchObject({ assignment_id: 'a2', payroll_run_id: 'r1', gross_pay: 4000, withholding_tax: 200, net_pay: 3800 });
    expect(m.db.find('payroll_runs', 'insert')?.args[0]).toMatchObject({ created_by: 'u1', status: 'draft', agency_id: 'ag1' });
  });

  it('returns an error and creates no run when everything is already paid out', async () => {
    setup({ 'shift_assignments.select': { data: [asg('a1')] } });
    expect(await buildPayrollRun('ag1', 'c1', 'u1')).toEqual({ error: 'No unpaid completed assignments for this campaign' });
    expect(m.db.find('payroll_runs', 'insert')).toBeUndefined();
  });

  it('prorates a short shift', async () => {
    setup({ 'shift_assignments.select': { data: [asg('a2', '2026-12-16T10:00:00Z')] }, 'payout_lines.select': { data: [] } });
    await buildPayrollRun('ag1', 'c1', 'u1');
    expect(inserted()[0]).toMatchObject({ gross_pay: 2000, net_pay: 1900 });
  });

  it('pays overtime beyond the scheduled hours at 1.5x', async () => {
    setup({ 'shift_assignments.select': { data: [asg('a2', '2026-12-16T15:00:00Z')] }, 'payout_lines.select': { data: [] } });
    await buildPayrollRun('ag1', 'c1', 'u1');
    expect(inserted()[0]).toMatchObject({ gross_pay: 4750, overtime_pay: 750, withholding_tax: 237.5, net_pay: 4512.5 });
  });

  it('uses a zero tax rate when no tax profile exists', async () => {
    setup({ 'tax_profiles.select': { data: null }, 'payout_lines.select': { data: [] }, 'shift_assignments.select': { data: [asg('a2')] } });
    await buildPayrollRun('ag1', 'c1', 'u1');
    expect(inserted()[0]).toMatchObject({ withholding_tax: 0, net_pay: 4000 });
  });

  it('skips assignments with no check-out time', async () => {
    setup({ 'shift_assignments.select': { data: [{ ...asg('a2'), checked_out_at: null }] }, 'payout_lines.select': { data: [] } });
    expect(await buildPayrollRun('ag1', 'c1', 'u1')).toHaveProperty('error');
  });

  it('removes the empty run if inserting lines fails', async () => {
    setup({ 'payout_lines.insert': { error: { message: 'boom' } } });
    await expect(buildPayrollRun('ag1', 'c1', 'u1')).rejects.toBeTruthy();
    expect(m.db.find('payroll_runs', 'delete')).toBeDefined();
  });
});

