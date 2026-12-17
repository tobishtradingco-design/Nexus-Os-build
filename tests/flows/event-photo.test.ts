import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, allow: vi.fn(), download: vi.fn(), sendText: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/ratelimit', () => ({ allow: m.allow }));
vi.mock('@/modules/whatsapp/client', () => ({ downloadMedia: m.download, sendText: m.sendText }));
import { handleEventPhoto } from '@/modules/whatsapp/event-photo';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);
const img = { type: 'image' as const, from: '254712345678', text: '', mediaId: 'm1', raw: {}, providerMessageId: 'x' };
const ok = { 'talent.select': { data: { id: 't1' } }, 'shift_assignments.select': { data: { id: 'a1', shifts: { campaign_id: 'c1', location_id: 'l1' } } } };

beforeEach(() => { m.allow.mockResolvedValue(true); m.download.mockResolvedValue(JPEG); m.sendText.mockResolvedValue({}); });

describe('handleEventPhoto', () => {
  it('ignores non-images', async () => { m.db = createMockDb(); expect(await handleEventPhoto({ ...img, type: 'text' })).toBe(false); expect(m.db.log).toHaveLength(0); });
  it('ignores senders who are not staff, or staff not checked in', async () => {
    m.db = createMockDb({ 'talent.select': { data: null } }); expect(await handleEventPhoto(img)).toBe(false);
    m.db = createMockDb({ 'talent.select': { data: { id: 't1' } }, 'shift_assignments.select': { data: null } }); expect(await handleEventPhoto(img)).toBe(false);
  });
  it('stores the photo as pending for manager approval', async () => {
    m.db = createMockDb(ok); expect(await handleEventPhoto(img)).toBe(true);
    expect(m.db.upload).toHaveBeenCalledTimes(1);
    expect(m.db.find('event_photos', 'insert')!.args[0]).toMatchObject({ campaign_id: 'c1', status: 'pending', talent_id: 't1' });
    expect((m.db.find('event_photos', 'insert')!.args[0] as any).file_path).toMatch(/^c1\/[0-9a-f-]+\.jpg$/);
  });
  it('rejects a download whose bytes are not a JPEG or PNG', async () => {
    m.db = createMockDb(ok); m.download.mockResolvedValue(Buffer.from('<html>not a photo</html>'));
    expect(await handleEventPhoto(img)).toBe(true);
    expect(m.db.upload).not.toHaveBeenCalled(); expect(m.db.find('event_photos', 'insert')).toBeUndefined();
  });
  it('stops at the hourly limit', async () => { m.db = createMockDb(ok); m.allow.mockResolvedValue(false); expect(await handleEventPhoto(img)).toBe(true); expect(m.download).not.toHaveBeenCalled(); });
  it('refuses oversize photos', async () => { m.db = createMockDb(ok); m.download.mockResolvedValue(Buffer.alloc(5_000_001)); await handleEventPhoto(img); expect(m.db.upload).not.toHaveBeenCalled(); });
});

