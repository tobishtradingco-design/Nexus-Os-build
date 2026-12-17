import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, user: null as any, allow: vi.fn() }));
vi.mock('@supabase/ssr', () => ({ createServerClient: () => ({ auth: { getUser: async () => ({ data: { user: m.user } }) } }) }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/ratelimit', () => ({ allow: m.allow, clientIp: () => '1.1.1.1', hashIp: (x: string) => x }));

import { middleware } from '@/middleware';
import { POST as sign } from '@/app/api/contracts/sign/route';
import { signToken } from '@/lib/token';
import { approvePayout } from '@/modules/payroll/service';
import { scanQr } from '@/modules/attendance/qr';

const mk = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) => new NextRequest(`https://app.test${path}`, { method: init.method, headers: { host: 'app.test', ...(init.headers ?? {}) } });
const passes = (r: Response) => r.headers.get('x-middleware-next') === '1';

beforeEach(() => { m.user = null; m.allow.mockResolvedValue(true); process.env.APP_SIGNING_SECRET = 'k'; m.db = createMockDb(); });

describe('middleware', () => {
  it('blocks cross-origin writes to cookie-authenticated APIs', async () => {
    m.user = { id: 'u1' };
    expect((await middleware(mk('/api/payroll/disburse', { method: 'POST', headers: { origin: 'https://evil.test' } }))).status).toBe(403);
    expect((await middleware(mk('/api/payroll/disburse', { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' } }))).status).toBe(403);
  });
  it('allows same-origin writes for signed-in users and 401s anonymous ones', async () => {
    m.user = { id: 'u1' }; expect(passes(await middleware(mk('/api/payroll/disburse', { method: 'POST', headers: { origin: 'https://app.test' } })))).toBe(true);
    m.user = null; expect((await middleware(mk('/api/payroll/disburse', { method: 'POST', headers: { origin: 'https://app.test' } }))).status).toBe(401);
  });
  it('lets machine callers through regardless of origin', async () => {
    expect(passes(await middleware(mk('/api/whatsapp/webhook', { method: 'POST', headers: { origin: 'https://graph.facebook.com' } })))).toBe(true);
    expect(passes(await middleware(mk('/api/mpesa/timeout', { method: 'POST' })))).toBe(true);
  });
  it.each(['/portal/abc', '/q/abc', '/l/abc', '/contracts/abc', '/api/leads/start'])('keeps %s public', async p => { expect(passes(await middleware(mk(p)))).toBe(true); });
  it('does not treat lookalike paths as public', async () => {
    for (const p of ['/portalx', '/quick', '/login-admin', '/api/leadsx']) { const r = await middleware(mk(p)); expect(passes(r)).toBe(false); }
  });
  it('sends anonymous page requests to /login with a return path', async () => {
    const r = await middleware(mk('/payroll')); expect(r.status).toBe(307); expect(r.headers.get('location')).toContain('/login?next=%2Fpayroll');
  });
});

describe('contract signing', () => {
  const A = '11111111-1111-4111-8111-111111111111';
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAAN';
  const body = (over: Record<string, unknown> = {}) => new NextRequest('https://app.test/api/contracts/sign', { method: 'POST', body: JSON.stringify({ assignmentId: A, token: signToken(A), signerName: 'Amina W', signature: PNG, ...over }) });
  it('rejects a forged token', async () => { expect((await sign(body({ token: 'f'.repeat(32) }))).status).toBe(403); });
  it('rejects oversize signatures', async () => { expect((await sign(body({ signature: `data:image/png;base64,${'A'.repeat(300_100)}` }))).status).toBe(400); });
  it('is rate limited', async () => { m.allow.mockResolvedValue(false); expect((await sign(body())).status).toBe(429); });
  it('cannot be re-signed, and does not overwrite the stored signature', async () => {
    m.db = createMockDb({ 'contracts.select': { data: { signed_at: '2026-12-16T00:00:00Z' } } });
    expect((await sign(body())).status).toBe(409); expect(m.db.upload).not.toHaveBeenCalled();
  });
  it('rejects a signature whose bytes are not a PNG', async () => {
    m.db = createMockDb({ 'contracts.select': { data: null } });
    expect((await sign(body({ signature: 'data:image/png;base64,AAAA' }))).status).toBe(400);
    expect(m.db.upload).not.toHaveBeenCalled(); expect(m.db.find('contracts', 'upsert')).toBeUndefined();
  });
  it('stores the first signature', async () => {
    m.db = createMockDb({ 'contracts.select': { data: null } }); expect((await sign(body())).status).toBe(200);
    expect(m.db.upload).toHaveBeenCalledTimes(1); expect(m.db.find('contracts', 'upsert')).toBeDefined();
  });
});

describe('payout hold on unreturned assets', () => {
  const line = { 'payout_lines.select': { data: { id: 'l1', assignment_id: 'a1' } }, 'asset_holds.select': { data: [] }, 'payout_lines.update': {} };
  it('holds pay while an issued item has not come back', async () => {
    m.db = createMockDb({ ...line, 'custody_events.select': { data: [{ asset_id: 'x', direction: 'issue' }] } });
    expect(await approvePayout('l1')).toMatchObject({ status: 'held', reason: expect.stringMatching(/unreturned/i) });
    expect(m.db.find('payout_lines', 'update')).toBeUndefined();
  });
  it('approves once every issued item is returned', async () => {
    m.db = createMockDb({ ...line, 'custody_events.select': { data: [{ asset_id: 'x', direction: 'issue' }, { asset_id: 'x', direction: 'return' }] } });
    expect(await approvePayout('l1')).toEqual({ status: 'approved' });
  });
  it('still holds on an open damage hold', async () => {
    m.db = createMockDb({ ...line, 'asset_holds.select': { data: [{ id: 'h' }] } });
    expect(await approvePayout('l1')).toMatchObject({ status: 'held' });
  });
});

describe('QR check-in window', () => {
  const at = (startH: number, endH: number) => createMockDb({
    'assignment_qr_tokens.select': { data: { assignment_id: 'a1', expires_at: new Date(Date.now() + 3600_000).toISOString() } },
    'shift_assignments.select': { data: { id: 'a1', status: 'confirmed', talent: { full_name: 'X' }, shifts: { starts_at: new Date(Date.now() + startH * 3600_000).toISOString(), ends_at: new Date(Date.now() + endH * 3600_000).toISOString(), campaign_locations: { latitude: -1.2228, longitude: 36.8035, geofence_radius_m: 120 } } } },
  });
  const scan = () => scanQr({ code: 'c', supervisorId: 'u', latitude: -1.2228, longitude: 36.8035, direction: 'check_in' });
  it('rejects scans long before the shift', async () => { m.db = at(5, 9); expect(await scan()).toEqual({ ok: false, reason: 'Outside shift window' }); });
  it('rejects scans long after the shift', async () => { m.db = at(-9, -5); expect(await scan()).toEqual({ ok: false, reason: 'Outside shift window' }); });
  it('accepts scans during the shift', async () => { m.db = at(-1, 7); expect(await scan()).toMatchObject({ ok: true }); });
});

