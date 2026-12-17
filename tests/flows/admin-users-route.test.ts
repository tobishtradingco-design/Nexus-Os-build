import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createMockDb } from '../helpers/mock-db';
import { sessionUsers } from '../helpers/session';

const m = vi.hoisted(() => ({ db: null as any }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/supabase/server', () => ({ createSessionClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }) }));

import { GET, PATCH } from '@/app/api/admin/users/route';

const T = '8f14e45f-ceea-467a-9575-d6a1c5f1e2b7';
const patch = (body: unknown) => PATCH(new NextRequest('http://localhost/api/admin/users', { method: 'PATCH', body: JSON.stringify(body) }));
const db = (role: string, target: unknown = { id: T, role: 'manager' }) => { m.db = createMockDb({ 'users.select': sessionUsers({ role }, { data: target }) }); };

beforeEach(() => db('owner'));

describe('/api/admin/users GET + PATCH', () => {
  it('refuses admins (owner-only)', async () => {
    db('admin');
    expect((await GET()).status).toBe(403);
    expect((await patch({ id: T, active: false })).status).toBe(403);
    expect(m.db.find('users', 'update')).toBeUndefined();
  });
  it('lists staff for the owner', async () => {
    db('owner', [{ id: T, role: 'manager' }]);
    expect((await GET()).status).toBe(200);
  });
  it('404s for a user in another agency', async () => {
    db('owner', null);
    expect((await patch({ id: T, active: false })).status).toBe(404);
    expect(m.db.find('users', 'update')).toBeUndefined();
  });
  it('will not change an owner or the caller', async () => {
    db('owner', { id: T, role: 'owner' });
    expect((await patch({ id: T, role: 'manager' })).status).toBe(403);
    expect((await patch({ id: 'u1', active: false })).status).toBe(400);
    expect(m.db.find('users', 'update')).toBeUndefined();
  });
  it('requires something to change', async () => { expect((await patch({ id: T })).status).toBe(400); });
  it('disables a staff member and audits the change', async () => {
    expect((await patch({ id: T, active: false, role: 'supervisor' })).status).toBe(200);
    expect(m.db.find('users', 'update')!.args[0]).toEqual({ active: false, role: 'supervisor' });
    expect(m.db.find('audit_log', 'insert')!.args[0]).toMatchObject({ action: 'user.updated', entity_id: T, metadata: { from_role: 'manager', role: 'supervisor', active: false } });
  });
});
