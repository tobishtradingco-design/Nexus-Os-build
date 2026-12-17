import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createMockDb } from '../helpers/mock-db';
import { sessionUsers } from '../helpers/session';

const m = vi.hoisted(() => ({ db: null as any }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/supabase/server', () => ({ createSessionClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }) }));

import { POST } from '@/app/api/shifts/route';

const CA = '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed', LOC = '8f14e45f-ceea-467a-9575-d6a1c5f1e2b7';
const good = { campaignId: CA, title: 'Saturday activation', roleType: 'brand ambassador', startsAt: '2027-01-10T09:00:00+03:00', endsAt: '2027-01-10T17:00:00+03:00', payRate: 2500, headcountTarget: 12 };
const call = (body: unknown) => POST(new NextRequest('http://localhost/api/shifts', { method: 'POST', body: JSON.stringify(body) }));
const db = (role: string, over: Record<string, any> = {}) => {
  m.db = createMockDb({ 'users.select': sessionUsers({ role }), 'campaigns.select': { data: { id: CA } }, 'campaign_locations.select': { data: { id: LOC } }, 'shifts.insert': { data: { id: 's1', status: 'draft' } }, ...over });
};

beforeEach(() => db('manager'));

describe('POST /api/shifts', () => {
  it('refuses supervisors', async () => {
    db('supervisor');
    expect((await call(good)).status).toBe(403);
    expect(m.db.find('shifts', 'insert')).toBeUndefined();
  });
  it.each([
    ['end before start', { ...good, endsAt: '2027-01-10T08:00:00+03:00' }],
    ['missing role type', { ...good, roleType: undefined }],
    ['non-ISO time', { ...good, startsAt: 'tomorrow 9am' }],
    ['report time after start', { ...good, reportTime: '2027-01-10T10:00:00+03:00' }],
  ])('validates input: %s', async (_n, body) => { expect((await call(body)).status).toBe(400); });
  it('404s for a campaign in another agency', async () => {
    db('manager', { 'campaigns.select': { data: null } });
    expect((await call(good)).status).toBe(404);
    expect(m.db.find('shifts', 'insert')).toBeUndefined();
  });
  it('404s for a location that is not part of the campaign', async () => {
    db('manager', { 'campaign_locations.select': { data: null } });
    expect((await call({ ...good, locationId: LOC })).status).toBe(404);
    expect(m.db.find('shifts', 'insert')).toBeUndefined();
  });
  it('creates a draft shift with UTC times and audits it', async () => {
    const res = await call({ ...good, locationId: LOC });
    expect(res.status).toBe(201);
    expect(m.db.find('shifts', 'insert')!.args[0]).toMatchObject({ campaign_id: CA, location_id: LOC, role_type: 'brand ambassador', status: 'draft', starts_at: '2027-01-10T06:00:00.000Z', ends_at: '2027-01-10T14:00:00.000Z', headcount_target: 12 });
    expect(m.db.find('audit_log', 'insert')!.args[0]).toMatchObject({ action: 'shift.created', entity_id: 's1', agency_id: 'ag1' });
  });
});
