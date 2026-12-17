import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, sendText: vi.fn(), downloadMedia: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/modules/whatsapp/client', () => ({ sendText: m.sendText, downloadMedia: m.downloadMedia }));

import { handlePulseMessage } from '@/modules/whatsapp/pulse-response';

const FROM = '254700000001';
const openPulse = { id: 'p1', assignment_id: 'a1', shift_assignments: { talent_id: 't1', shifts: { campaign_locations: { latitude: -1.2228, longitude: 36.8035, geofence_radius_m: 120 } } } };
const location = (lat: number, lng: number) => ({ providerMessageId: 'w1', from: FROM, type: 'location' as const, text: '', raw: {}, latitude: lat, longitude: lng });
const image = { providerMessageId: 'w2', from: FROM, type: 'image' as const, text: '', raw: {}, mediaId: 'media-1' };

function db(cur: Record<string, unknown>, extra: Record<string, any> = {}) {
  m.db = createMockDb({
    'talent.select': { data: { id: 't1' } },
    'pulse_checks.select': ({ n }) => ({ data: n === 1 ? openPulse : cur }),
    'pulse_checks.update': { data: [{ id: 'p1' }] },
    ...extra,
  });
}
beforeEach(() => { m.sendText.mockResolvedValue({}); m.downloadMedia.mockResolvedValue(Buffer.from('jpg')); });

describe('handlePulseMessage', () => {
  it('ignores text messages', async () => {
    m.db = createMockDb();
    expect(await handlePulseMessage({ providerMessageId: 'x', from: FROM, type: 'text', text: 'hi', raw: {} })).toBe(false);
    expect(m.db.log).toHaveLength(0);
  });
  it('ignores people who are not talent', async () => {
    m.db = createMockDb({ 'talent.select': { data: null } });
    expect(await handlePulseMessage(location(-1.2228, 36.8035))).toBe(false);
  });
  it('ignores talent with no open pulse', async () => {
    m.db = createMockDb({ 'talent.select': { data: { id: 't1' } }, 'pulse_checks.select': { data: null } });
    expect(await handlePulseMessage(location(-1.2228, 36.8035))).toBe(false);
  });

  it('asks for the selfie after an in-zone location arrives first', async () => {
    db({ id: 'p1', assignment_id: 'a1', location_received_at: 'x', selfie_received_at: null, within_geofence: true });
    expect(await handlePulseMessage(location(-1.2228, 36.8035))).toBe(true);
    expect(m.db.find('pulse_checks', 'update')?.args[0]).toMatchObject({ within_geofence: true });
    expect(m.sendText).toHaveBeenCalledWith(FROM, expect.stringContaining('selfie'));
    expect(m.db.find('attendance_events', 'insert')).toBeUndefined();
  });

  it('stores the selfie and asks for location when the photo arrives first', async () => {
    db({ id: 'p1', assignment_id: 'a1', location_received_at: null, selfie_received_at: 'x' });
    await handlePulseMessage(image);
    expect(m.downloadMedia).toHaveBeenCalledWith('media-1');
    expect(m.db.upload).toHaveBeenCalled();
    expect(m.sendText).toHaveBeenCalledWith(FROM, expect.stringContaining('location'));
  });

  it('passes the pulse when both parts are in and the person is inside the zone', async () => {
    db({ id: 'p1', assignment_id: 'a1', latitude: -1.2228, longitude: 36.8035, selfie_url: 'p1.jpg', location_received_at: 'x', selfie_received_at: 'y', within_geofence: true });
    await handlePulseMessage(image);
    expect(m.db.all('pulse_checks', 'update').at(-1)?.args[0]).toMatchObject({ status: 'passed', passed: true });
    expect(m.db.find('attendance_events', 'insert')?.args[0]).toMatchObject({ event_type: 'pulse', within_geofence: true });
    expect(m.sendText).toHaveBeenCalledWith(FROM, expect.stringContaining('passed'));
  });

  it('fails the pulse when the location is outside the zone', async () => {
    db({ id: 'p1', assignment_id: 'a1', latitude: -1.3, longitude: 36.9, selfie_url: 'p1.jpg', location_received_at: 'x', selfie_received_at: 'y', within_geofence: false });
    await handlePulseMessage(location(-1.3, 36.9));
    expect(m.db.all('pulse_checks', 'update').at(-1)?.args[0]).toMatchObject({ status: 'failed', passed: false });
    expect(m.sendText).toHaveBeenCalledWith(FROM, expect.stringContaining('outside'));
  });

  it('does not double-record when another message already finalised the pulse', async () => {
    db({ id: 'p1', assignment_id: 'a1', location_received_at: 'x', selfie_received_at: 'y', within_geofence: true },
      { 'pulse_checks.update': ({ n }: { n: number }) => ({ data: n === 1 ? [{ id: 'p1' }] : [] }) });
    await handlePulseMessage(image);
    expect(m.db.find('attendance_events', 'insert')).toBeUndefined();
    expect(m.sendText).not.toHaveBeenCalled();
  });
});

