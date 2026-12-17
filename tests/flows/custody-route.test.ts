import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, guard: vi.fn(), allow: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/auth', () => ({ guard: m.guard }));
vi.mock('@/lib/ratelimit', () => ({ allow: m.allow }));
import { POST } from '@/app/api/assets/custody/route';

const T = 'a'.repeat(32);
const good = { talentCode: T, assetCode: 'NX-0123456789abcdef', direction: 'issue' };
const future = () => new Date(Date.now() + 3600_000).toISOString();
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);
const req = (fields: Record<string, string>, photo?: File) => { const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.set(k, v); if (photo) fd.set('photo', photo); return new NextRequest('http://localhost/api/assets/custody', { method: 'POST', body: fd }); };
const db = (over: Record<string, any> = {}) => createMockDb({
  'assignment_qr_tokens.select': { data: { assignment_id: 'a1', expires_at: future(), shift_assignments: { status: 'confirmed', shifts: { campaign_id: 'c1' } } } },
  'campaign_supervisors.select': { data: { campaign_id: 'c1' }, count: 1 },
  'asset_tags.select': { data: { asset_id: 'as1', assets: { name: 'Jacket L' } } },
  'rpc.custody_issue': { data: 'ok' }, 'rpc.custody_return': { data: 'ok' }, ...over,
});

beforeEach(() => { m.guard.mockResolvedValue({ user: { id: 'u1', agencyId: 'ag1', role: 'supervisor' } }); m.allow.mockResolvedValue(true); m.db = db(); });

describe('POST /api/assets/custody', () => {
  it('passes through auth failures', async () => { m.guard.mockResolvedValue({ error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) }); expect((await POST(req(good))).status).toBe(403); });
  it('rate limits scans per user', async () => { m.allow.mockResolvedValue(false); expect((await POST(req(good))).status).toBe(429); });
  it.each([['bad direction', { ...good, direction: 'steal' }], ['bad talent code', { ...good, talentCode: 'nope' }], ['bad asset code', { ...good, assetCode: '../x' }]])('validates input: %s', async (_n, f) => { expect((await POST(req(f))).status).toBe(400); });
  it('404s for a staff code outside the agency or expired', async () => {
    m.db = db({ 'assignment_qr_tokens.select': { data: null } }); expect((await POST(req(good))).status).toBe(404);
    m.db = db({ 'assignment_qr_tokens.select': { data: { assignment_id: 'a1', expires_at: new Date(Date.now() - 1000).toISOString(), shift_assignments: { status: 'confirmed' } } } }); expect((await POST(req(good))).status).toBe(404);
  });
  it('stops a supervisor scanning for a campaign they are not assigned to', async () => {
    m.db = db({ 'campaign_supervisors.select': { data: null, count: 2 } });
    expect((await POST(req(good))).status).toBe(403);
    expect(m.db.find('rpc', 'custody_issue')).toBeUndefined();
  });
  it('lets a supervisor scan for a campaign with no supervisors assigned yet', async () => {
    m.db = db({ 'campaign_supervisors.select': { data: null, count: 0 } });
    expect((await POST(req(good))).status).toBe(200);
  });
  it('will not issue to someone who is not active on a shift', async () => {
    m.db = db({ 'assignment_qr_tokens.select': { data: { assignment_id: 'a1', expires_at: future(), shift_assignments: { status: 'checked_out', shifts: { campaign_id: 'c1' } } } } });
    expect((await POST(req(good))).status).toBe(409);
  });
  it('404s for an unknown asset', async () => { m.db = db({ 'asset_tags.select': { data: null } }); expect((await POST(req(good))).status).toBe(404); });
  it('rejects a file whose bytes are not the image type it claims', async () => {
    expect((await POST(req(good, new File(['<html>not a jpeg</html>'], 'x.jpg', { type: 'image/jpeg' })))).status).toBe(400);
    expect(m.db.upload).not.toHaveBeenCalled();
  });
  it('rejects non-image and oversize photos', async () => {
    expect((await POST(req(good, new File(['<html>'], 'x.html', { type: 'text/html' })))).status).toBe(400);
    expect((await POST(req(good, new File([new Uint8Array(3_000_001)], 'x.jpg', { type: 'image/jpeg' })))).status).toBe(400);
    expect(m.db.upload).not.toHaveBeenCalled();
  });
  it('requires a photo to return a damaged item', async () => { expect((await POST(req({ ...good, direction: 'return', condition: 'damaged' }))).status).toBe(400); });
  it('issues through the atomic database function and audits it', async () => {
    const res = await POST(req(good)); expect(res.status).toBe(200);
    expect(m.db.find('rpc', 'custody_issue')!.args[0]).toEqual({ p_asset: 'as1', p_assignment: 'a1', p_user: 'u1', p_photo: null });
    expect(m.db.find('audit_log', 'insert')!.args[0]).toMatchObject({ action: 'asset.issue', entity_id: 'as1' });
  });
  it('maps a lost race to 409', async () => { m.db = db({ 'rpc.custody_issue': { data: 'unavailable' } }); expect((await POST(req(good))).status).toBe(409); });
  it('uploads the photo and returns a damaged item with its condition', async () => {
    const res = await POST(req({ ...good, direction: 'return', condition: 'damaged' }, new File([JPEG], 'x.jpg', { type: 'image/jpeg' }))); expect(res.status).toBe(200);
    expect(m.db.upload).toHaveBeenCalledTimes(1);
    const a = m.db.find('rpc', 'custody_return')!.args[0] as any; expect(a.p_condition).toBe('damaged'); expect(a.p_photo).toMatch(/^as1\/[0-9a-f-]+\.jpg$/);
  });
  it('reports an item returned by someone it was never issued to', async () => { m.db = db({ 'rpc.custody_return': { data: 'not_issued_to_assignment' } }); expect((await POST(req({ ...good, direction: 'return' }))).status).toBe(409); });
});

