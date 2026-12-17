import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, sendTemplate: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/modules/whatsapp/client', () => ({ sendTemplate: m.sendTemplate }));

import { promoteStandby, sendVendorReminders, sweepNoShows } from '@/modules/ops/sweeps';

const NOW = new Date('2026-12-16T12:00:00Z'); const at = (min: number) => new Date(NOW.getTime() + min * 60_000).toISOString();
const waiting = { id: 'w1', talent_id: 't9', talent: { full_name: 'Bea', phone: '0700000009' }, shifts: { title: 'Usher' } };
beforeEach(() => { process.env.APP_SIGNING_SECRET = 'k'; process.env.NEXT_PUBLIC_APP_URL = 'https://app.test'; m.sendTemplate.mockResolvedValue({}); });

describe('sweepNoShows', () => {
  const db = (over: Record<string, any> = {}) => { m.db = createMockDb({ 'shift_assignments.select': ({ n }) => ({ data: n === 1 ? [{ id: 'a1', shift_id: 's1' }] : [waiting] }), 'shift_assignments.update': ({ n }) => ({ data: n === 1 ? [{ id: 'a1', shift_id: 's1' }] : [{ id: 'w1' }] }), ...over }); };
  it('marks the absent and promotes the longest-waiting standby', async () => {
    db();
    expect(await sweepNoShows(NOW)).toEqual({ noShows: 1, promoted: 1 });
    expect(m.db.all('shift_assignments', 'update')[0].args[0]).toEqual({ status: 'no_show' });
    expect(m.db.all('shift_assignments', 'update')[1].args[0]).toMatchObject({ status: 'accepted' });
    expect(m.db.find('whatsapp_conversations', 'upsert')!.args[0]).toMatchObject({ phone: '254700000009', state: 'awaiting_contract' });
    expect(m.sendTemplate).toHaveBeenCalledWith('254700000009', 'standby_promoted_v1', expect.any(Array));
  });
  it('does nothing when everyone has checked in', async () => {
    db({ 'shift_assignments.select': { data: [] } });
    expect(await sweepNoShows(NOW)).toEqual({ noShows: 0, promoted: 0 }); expect(m.db.find('shift_assignments', 'update')).toBeUndefined();
  });
  it('stops promoting when the database says the shift is full', async () => {
    db({ 'shift_assignments.update': ({ n }: { n: number }) => (n === 1 ? { data: [{ id: 'a1', shift_id: 's1' }] } : { data: null, error: { code: 'SH001' } }) });
    expect((await sweepNoShows(NOW)).promoted).toBe(0); expect(m.sendTemplate).not.toHaveBeenCalled();
  });
  it('skips a standby person someone else already promoted', async () => {
    m.db = createMockDb({ 'shift_assignments.select': { data: [waiting] }, 'shift_assignments.update': { data: [] } });
    expect(await promoteStandby('s1', 1)).toBe(0);
  });
});

describe('sendVendorReminders', () => {
  const item = { id: 'i1', title: 'Sound check', scheduled_at: at(180), vendors: { name: 'AV Co', phone: '0711111111' }, campaigns: { name: 'Launch' } };
  it('sends one message even when several reminder windows are already due', async () => {
    m.db = createMockDb({ 'run_of_show_items.select': { data: [item] } });
    expect(await sendVendorReminders(NOW)).toEqual({ reminders: 1 });
    expect(m.db.all('vendor_reminders', 'insert')).toHaveLength(3); expect(m.sendTemplate).toHaveBeenCalledTimes(1);
    expect(m.sendTemplate).toHaveBeenCalledWith('254711111111', 'vendor_reminder_v1', expect.any(Array));
  });
  it('never repeats a reminder already recorded', async () => {
    m.db = createMockDb({ 'run_of_show_items.select': { data: [item] }, 'vendor_reminders.insert': { error: { code: '23505' } } });
    expect(await sendVendorReminders(NOW)).toEqual({ reminders: 0 }); expect(m.sendTemplate).not.toHaveBeenCalled();
  });
  it('skips vendors with no phone', async () => {
    m.db = createMockDb({ 'run_of_show_items.select': { data: [{ ...item, vendors: { name: 'AV Co', phone: null } }] } });
    expect(await sendVendorReminders(NOW)).toEqual({ reminders: 0 });
  });
});

