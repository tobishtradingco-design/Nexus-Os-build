import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, guard: vi.fn(), allow: vi.fn(), inAgency: vi.fn(), canAccess: vi.fn(), sendTemplate: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/auth', () => ({ guard: m.guard }));
vi.mock('@/lib/ratelimit', () => ({ allow: m.allow }));
vi.mock('@/lib/scope', () => ({ campaignInAgency: m.inAgency, canAccessCampaign: m.canAccess }));
vi.mock('@/modules/whatsapp/client', () => ({ sendTemplate: m.sendTemplate }));

import { POST as scan } from '@/app/api/tickets/scan/route';
import { POST as book } from '@/app/api/bookings/route';

const C = '8f14e45f-ceea-467a-9575-d6a1c5f1e2b7', A = '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed', CODE = 'a1b2c3d4e5f60718293a';
const req = (body: unknown) => new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify(body) });
beforeEach(() => {
  m.guard.mockResolvedValue({ user: { id: 'u1', agencyId: 'ag1', role: 'supervisor' } });
  m.allow.mockResolvedValue(true);
  m.inAgency.mockResolvedValue(true);
  m.canAccess.mockResolvedValue(true);
  m.sendTemplate.mockResolvedValue({});
  m.db = createMockDb();
});

describe('POST /api/tickets/scan', () => {
  const rpc = (data: unknown, extra: Record<string, any> = {}) => { m.db = createMockDb({ 'rpc.ticket_scan': { data }, 'campaigns.select': { data: { host_phone: '0733333333', name: 'Launch' } }, ...extra }); };
  it('rejects malformed codes', async () => { expect((await scan(req({ campaignId: C, code: 'nope' }))).status).toBe(400); });
  it('is rate limited', async () => { m.allow.mockResolvedValue(false); expect((await scan(req({ campaignId: C, code: CODE }))).status).toBe(429); });
  it('404s for a campaign in another agency or unassigned supervisor', async () => {
    m.canAccess.mockResolvedValue(false);
    rpc({ result: 'ok' });
    expect((await scan(req({ campaignId: C, code: CODE }))).status).toBe(404);
    expect(m.db.find('rpc', 'ticket_scan')).toBeUndefined();
  });
  it('admits a guest once and alerts the host for a VIP', async () => {
    rpc({ result: 'ok', name: 'Dr Otieno', category: 'vip', table_no: '3' });
    expect(await (await scan(req({ campaignId: C, code: CODE }))).json()).toMatchObject({ result: 'ok', name: 'Dr Otieno' });
    expect(m.sendTemplate).toHaveBeenCalledWith('254733333333', 'vip_arrival_v1', expect.any(Array));
  });
  it('does not alert for regular guests or duplicates', async () => {
    rpc({ result: 'ok', name: 'A', category: 'regular' }); await scan(req({ campaignId: C, code: CODE }));
    rpc({ result: 'duplicate', name: 'A' }); expect((await (await scan(req({ campaignId: C, code: CODE }))).json()).result).toBe('duplicate');
    expect(m.sendTemplate).not.toHaveBeenCalled();
  });
});

describe('POST /api/bookings', () => {
  const body = { campaignId: C, assetId: A, startsAt: '2026-12-20T08:00:00.000Z', endsAt: '2026-12-21T08:00:00.000Z' };
  const db = (over: Record<string, any> = {}) => { m.db = createMockDb({ 'assets.select': { data: { id: A } }, ...over }); };
  it('books a free item', async () => { db(); expect((await book(req(body))).status).toBe(200); expect(m.db.find('asset_bookings', 'insert')!.args[0]).toMatchObject({ asset_id: A, created_by: 'u1' }); });
  it('returns 409 when the database finds an overlap', async () => { db({ 'asset_bookings.insert': { error: { code: '23P01' } } }); expect((await book(req(body))).status).toBe(409); });
  it('rejects an end before the start', async () => { db(); expect((await book(req({ ...body, endsAt: body.startsAt }))).status).toBe(400); });
  it('404s for an asset from another agency', async () => { db({ 'assets.select': { data: null } }); expect((await book(req(body))).status).toBe(404); });
});

