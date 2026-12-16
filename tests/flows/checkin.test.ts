import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, sendText: vi.fn(), downloadMedia: vi.fn(), allow: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/ratelimit', () => ({ allow: m.allow }));
vi.mock('@/modules/whatsapp/client', () => ({ sendText: m.sendText, downloadMedia: m.downloadMedia }));

import { handleCheckin } from '@/modules/whatsapp/checkin';

const FROM = '254700000001';
const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const venue = { latitude: -1.2228, longitude: 36.8035, geofence_radius_m: 120 };
const shift = (startMin = 10, endMin = 240) => ({ title: 'Usher', starts_at: at(startMin), ends_at: at(endMin), campaign_locations: venue });
const asg = (status = 'confirmed', s = shift()) => ({ id: 'a1', status, shifts: s });
const text = (t: string) => ({ providerMessageId: 'w', from: FROM, type: 'text' as const, text: t, raw: {} });
const loc = (lat: number, lng: number) => ({ providerMessageId: 'w', from: FROM, type: 'location' as const, text: '', raw: {}, latitude: lat, longitude: lng });
const img = { providerMessageId: 'w', from: FROM, type: 'image' as const, text: '', raw: {}, mediaId: 'media-1' };
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
const open = { id: 'c1', assignment_id: 'a1', kind: 'check_in', shift_assignments: { talent_id: 't1', shifts: { campaign_locations: venue } } };
const sent = () => m.sendText.mock.calls.map(c => c[1] as string).join(' | ');

function start(over: Record<string, any> = {}) {
  m.db = createMockDb({
    'talent.select': { data: { id: 't1', full_name: 'Amina' } }, 'shift_assignments.select': { data: [asg()] },
    'checkin_attempts.update': { data: [{ id: 'x' }] }, 'checkin_attempts.insert': { data: { id: 'c1' } }, ...over,
  });
}
function collect(cur: Record<string, unknown>, over: Record<string, any> = {}) {
  m.db = createMockDb({
    'talent.select': { data: { id: 't1', full_name: 'Amina' } },
    'checkin_attempts.select': ({ n }) => ({ data: n === 1 ? open : { id: 'c1', assignment_id: 'a1', kind: 'check_in', latitude: -1.2228, longitude: 36.8035, selfie_url: 'c1.jpg', ...cur } }),
    'checkin_attempts.update': { data: [{ id: 'c1' }] }, 'shift_assignments.update': { data: [{ id: 'a1' }] }, ...over,
  });
}
beforeEach(() => { m.allow.mockResolvedValue(true); m.sendText.mockResolvedValue({}); m.downloadMedia.mockResolvedValue(JPEG); });

describe('starting a check-in', () => {
  it('ignores unrelated text without touching the database', async () => {
    m.db = createMockDb();
    expect(await handleCheckin(text('hello'))).toBe(false); expect(m.db.log).toHaveLength(0);
  });
  it('ignores numbers that are not registered talent', async () => {
    m.db = createMockDb({ 'talent.select': { data: null } });
    expect(await handleCheckin(text('CHECKIN'))).toBe(false);
  });
  it('accepts spelling variants', async () => {
    for (const t of ['checkin', 'Check in', 'CHECK-IN']) { start(); expect(await handleCheckin(text(t))).toBe(true); }
  });
  it('opens a ten minute attempt and asks for a selfie and location', async () => {
    start(); expect(await handleCheckin(text('CHECKIN'))).toBe(true);
    const row = m.db.find('checkin_attempts', 'insert')!.args[0] as any;
    expect(row).toMatchObject({ assignment_id: 'a1', kind: 'check_in' });
    expect(new Date(row.deadline_at).getTime() - Date.now()).toBeGreaterThan(9 * 60_000);
    expect(sent()).toMatch(/selfie/); expect(sent()).toMatch(/location/);
  });
  it('refuses when there is no confirmed shift', async () => {
    start({ 'shift_assignments.select': { data: [] } });
    await handleCheckin(text('CHECKIN'));
    expect(sent()).toMatch(/no confirmed shift/); expect(m.db.find('checkin_attempts', 'insert')).toBeUndefined();
  });
  it('refuses before the check-in window opens', async () => {
    start({ 'shift_assignments.select': { data: [asg('confirmed', shift(180, 400))] } });
    await handleCheckin(text('CHECKIN'));
    expect(m.db.find('checkin_attempts', 'insert')).toBeUndefined();
  });
  it('refuses long after the shift has ended', async () => {
    start({ 'shift_assignments.select': { data: [asg('confirmed', shift(-600, -400))] } });
    await handleCheckin(text('CHECKIN'));
    expect(m.db.find('checkin_attempts', 'insert')).toBeUndefined();
  });
  it('is rate limited', async () => {
    m.allow.mockResolvedValue(false); start();
    await handleCheckin(text('CHECKIN'));
    expect(sent()).toMatch(/Too many/); expect(m.db.find('checkin_attempts', 'insert')).toBeUndefined();
  });
  it('re-prompts instead of failing when an attempt is already open', async () => {
    start({ 'checkin_attempts.insert': { data: null, error: { code: '23505' } } });
    expect(await handleCheckin(text('CHECKIN'))).toBe(true); expect(sent()).toMatch(/selfie/);
  });
  it('starts a check-out for someone who is checked in', async () => {
    start({ 'shift_assignments.select': { data: [asg('checked_in')] } });
    await handleCheckin(text('CHECKOUT'));
    expect(m.db.find('checkin_attempts', 'insert')!.args[0]).toMatchObject({ kind: 'check_out' });
  });
});

describe('collecting the selfie and location', () => {
  it('returns false when there is no open attempt', async () => {
    m.db = createMockDb({ 'talent.select': { data: { id: 't1' } }, 'checkin_attempts.select': { data: null } });
    expect(await handleCheckin(loc(-1.2228, 36.8035))).toBe(false);
  });
  it('computes the geofence on the server and waits for the selfie', async () => {
    collect({ location_received_at: 'x', selfie_received_at: null, within_geofence: true });
    expect(await handleCheckin(loc(-1.2228, 36.8035))).toBe(true);
    expect(m.db.find('checkin_attempts', 'update')!.args[0]).toMatchObject({ within_geofence: true });
    expect(sent()).toMatch(/send your selfie/); expect(m.db.find('attendance_events', 'insert')).toBeUndefined();
  });
  it('stores the selfie and waits for the location', async () => {
    collect({ location_received_at: null, selfie_received_at: 'y' });
    await handleCheckin(img);
    expect(m.downloadMedia).toHaveBeenCalledWith('media-1'); expect(m.db.upload).toHaveBeenCalled(); expect(sent()).toMatch(/send your current location/);
  });
  it('rejects a file that is not an image', async () => {
    m.downloadMedia.mockResolvedValue(Buffer.from('<html>'));
    collect({}); await handleCheckin(img);
    expect(m.db.upload).not.toHaveBeenCalled(); expect(sent()).toMatch(/could not be used/);
  });
  it('checks the person in when both parts arrive inside the venue', async () => {
    collect({ location_received_at: 'x', selfie_received_at: 'y', within_geofence: true });
    await handleCheckin(img);
    expect(m.db.find('shift_assignments', 'update')!.args[0]).toMatchObject({ status: 'checked_in' });
    expect(m.db.find('attendance_events', 'insert')!.args[0]).toMatchObject({ event_type: 'check_in', within_geofence: true, selfie_url: 'c1.jpg', metadata: { method: 'whatsapp', attempt_id: 'c1' } });
    expect(sent()).toMatch(/checked in/);
  });
  it('fails the attempt and does not check in when the location is outside the venue', async () => {
    collect({ location_received_at: 'x', selfie_received_at: 'y', within_geofence: false });
    await handleCheckin(loc(-1.3, 36.9));
    expect(m.db.all('checkin_attempts', 'update').at(-1)!.args[0]).toMatchObject({ status: 'failed' });
    expect(m.db.find('shift_assignments', 'update')).toBeUndefined(); expect(m.db.find('attendance_events', 'insert')).toBeUndefined();
    expect(sent()).toMatch(/outside the venue/);
  });
  it('does nothing twice when another message already decided the attempt', async () => {
    collect({ location_received_at: 'x', selfie_received_at: 'y', within_geofence: true }, { 'checkin_attempts.update': ({ n }: { n: number }) => ({ data: n === 1 ? [{ id: 'c1' }] : [] }) });
    await handleCheckin(img);
    expect(m.db.find('attendance_events', 'insert')).toBeUndefined();
  });
  it('does not log an event when the shift status changed underneath', async () => {
    collect({ location_received_at: 'x', selfie_received_at: 'y', within_geofence: true }, { 'shift_assignments.update': { data: [] } });
    await handleCheckin(img);
    expect(m.db.find('attendance_events', 'insert')).toBeUndefined(); expect(sent()).toMatch(/status changed/);
  });
  it('completes a check-out', async () => {
    collect({ kind: 'check_out', location_received_at: 'x', selfie_received_at: 'y', within_geofence: true });
    await handleCheckin(img);
    expect(m.db.find('shift_assignments', 'update')!.args[0]).toMatchObject({ status: 'checked_out' });
    expect(m.db.find('attendance_events', 'insert')!.args[0]).toMatchObject({ event_type: 'check_out' });
  });
});

