import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, guard: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/auth', () => ({ guard: m.guard }));

import { POST } from '@/app/api/assets/writeoff/route';

const A = '8f14e45f-ceea-467a-9575-d6a1c5f1e2b7', B = '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed';
const call = (body: unknown) => POST(new NextRequest('http://localhost/x', { method: 'POST', body: JSON.stringify(body) }));
const db = (over: Record<string, any> = {}) => { m.db = createMockDb({ 'assets.select': { data: { id: A, name: 'Tablet' } }, 'shift_assignments.select': { data: { id: B } }, 'rpc.custody_writeoff': { data: 'ok' }, ...over }); };

beforeEach(() => { m.guard.mockResolvedValue({ user: { id: 'u1', agencyId: 'ag1', role: 'manager' } }); db(); });

describe('POST /api/assets/writeoff', () => {
  it('passes through auth failures', async () => {
    m.guard.mockResolvedValue({ error: NextResponse.json({}, { status: 403 }) });
    expect((await call({ assetId: A, assignmentId: B, note: 'lost at venue' })).status).toBe(403);
  });
  it('requires a note', async () => expect((await call({ assetId: A, assignmentId: B, note: '' })).status).toBe(400));
  it('404s when the asset or assignment belongs to another agency', async () => {
    db({ 'assets.select': { data: null } });
    expect((await call({ assetId: A, assignmentId: B, note: 'lost at venue' })).status).toBe(404);
    expect(m.db.find('rpc', 'custody_writeoff')).toBeUndefined();
  });
  it('409s when the item was not issued to that person', async () => {
    db({ 'rpc.custody_writeoff': { data: 'not_issued_to_assignment' } });
    expect((await call({ assetId: A, assignmentId: B, note: 'lost at venue' })).status).toBe(409);
  });
  it('writes off the item and logs who did it', async () => {
    expect((await call({ assetId: A, assignmentId: B, note: 'lost at venue' })).status).toBe(200);
    expect(m.db.find('rpc', 'custody_writeoff')!.args[0]).toEqual({ p_asset: A, p_assignment: B, p_user: 'u1', p_note: 'lost at venue' });
    expect(m.db.find('audit_log', 'insert')!.args[0]).toMatchObject({ action: 'asset.written_off', actor_id: 'u1' });
  });
});

