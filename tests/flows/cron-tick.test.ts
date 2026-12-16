import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, sendTemplate: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/modules/whatsapp/client', () => ({ sendTemplate: m.sendTemplate }));

import { issuePulse, runPulseTick } from '@/modules/attendance/pulse-scheduler';

const NOW = new Date('2026-12-16T12:00:00Z');
const at = (min: number) => new Date(NOW.getTime() + min * 60_000).toISOString();
const active = { id: 'a1', checked_in_at: at(-60), talent: { full_name: 'Amina', phone: '0700000001' }, shifts: { starts_at: at(-180), ends_at: at(180) } };

function setup(extra: Record<string, any> = {}) {
  m.db = createMockDb({
    'pulse_checks.update': { data: [{ id: 'old' }] },
    'shift_assignments.select': { data: [active] },
    'pulse_checks.select': { data: [] },
    'pulse_checks.insert': { data: { id: 'p1' } },
    ...extra,
  });
}
let rand: ReturnType<typeof vi.spyOn>;
beforeEach(() => { m.sendTemplate.mockResolvedValue({}); rand = vi.spyOn(Math, 'random'); });
afterEach(() => rand.mockRestore());

describe('runPulseTick', () => {
  it('expires stale pulses and issues a new one to an eligible person', async () => {
    setup(); rand.mockReturnValue(0.01);
    expect(await runPulseTick(NOW)).toEqual({ expired: 1, issued: 1, considered: 1 });
    expect(m.sendTemplate).toHaveBeenCalledWith('254700000001', 'pulse_check_v1', expect.any(Array));
    expect(m.db.find('pulse_checks', 'insert')?.args[0]).toMatchObject({ assignment_id: 'a1', status: 'open' });
    expect(m.db.find('pulse_checks', 'update')?.args[0]).toMatchObject({ status: 'failed', passed: false });
  });

  it('does nothing when the dice roll is high', async () => {
    setup(); rand.mockReturnValue(0.99);
    expect((await runPulseTick(NOW)).issued).toBe(0);
    expect(m.sendTemplate).not.toHaveBeenCalled();
  });

  it('returns early when nobody is checked in', async () => {
    setup({ 'shift_assignments.select': { data: [] } });
    expect(await runPulseTick(NOW)).toEqual({ expired: 1, issued: 0, considered: 0 });
    expect(m.db.find('pulse_checks', 'insert')).toBeUndefined();
  });

  it('respects the minimum gap after a recent pulse', async () => {
    setup({ 'pulse_checks.select': { data: [{ assignment_id: 'a1', requested_at: at(-30), status: 'passed' }] } }); rand.mockReturnValue(0);
    expect((await runPulseTick(NOW)).issued).toBe(0);
  });

  it('does not stack a second pulse on an open one', async () => {
    setup({ 'pulse_checks.select': { data: [{ assignment_id: 'a1', requested_at: at(-3), status: 'open' }] } }); rand.mockReturnValue(0);
    expect((await runPulseTick(NOW)).issued).toBe(0);
  });

  it('skips people who checked in recently', async () => {
    setup({ 'shift_assignments.select': { data: [{ ...active, checked_in_at: at(-10) }] } }); rand.mockReturnValue(0);
    expect((await runPulseTick(NOW)).issued).toBe(0);
  });

  it('only counts pulses that were really sent', async () => {
    setup(); rand.mockReturnValue(0); m.sendTemplate.mockRejectedValue(new Error('template not approved'));
    expect((await runPulseTick(NOW)).issued).toBe(0);
    expect(m.db.find('pulse_checks', 'delete')).toBeDefined();
  });
});

describe('issuePulse', () => {
  it('reports an already-open pulse instead of sending twice', async () => {
    setup({ 'pulse_checks.insert': { data: null, error: { code: '23505' } } });
    expect(await issuePulse('a1')).toEqual({ issued: false, reason: 'already_open' });
    expect(m.sendTemplate).not.toHaveBeenCalled();
  });
  it('gives the talent a 10 minute window in the deadline', async () => {
    setup();
    await issuePulse('a1');
    const deadline = new Date((m.db.find('pulse_checks', 'insert')!.args[0] as any).deadline_at).getTime();
    expect(deadline - Date.now()).toBeGreaterThan(9.5 * 60_000);
    expect(deadline - Date.now()).toBeLessThanOrEqual(10 * 60_000);
  });
});

