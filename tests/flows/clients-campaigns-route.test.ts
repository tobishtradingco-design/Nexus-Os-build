import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createMockDb } from '../helpers/mock-db';
import { sessionUsers } from '../helpers/session';

const m = vi.hoisted(() => ({ db: null as any, authUser: { id: 'u1' } as { id: string } | null }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/supabase/server', () => ({ createSessionClient: async () => ({ auth: { getUser: async () => ({ data: { user: m.authUser } }) } }) }));

import * as clients from '@/app/api/clients/route';
import * as campaigns from '@/app/api/campaigns/route';

const CL = '8f14e45f-ceea-467a-9575-d6a1c5f1e2b7', CA = '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed';
const req = (method: string, body?: unknown) => new NextRequest('http://localhost/x', { method, body: body === undefined ? undefined : JSON.stringify(body) });
const db = (role: string, over: Record<string, any> = {}) => { m.db = createMockDb({ 'users.select': sessionUsers({ role }), ...over }); };
const goodCampaign = { clientId: CL, name: 'Tusker Launch', startDate: '2027-01-10', endDate: '2027-01-12', contractValue: 250000 };

beforeEach(() => { m.authUser = { id: 'u1' }; db('manager'); });

describe('/api/clients', () => {
  it('401s without a session', async () => { m.authUser = null; expect((await clients.GET()).status).toBe(401); });
  it('refuses supervisors', async () => {
    db('supervisor');
    expect((await clients.POST(req('POST', { name: 'EABL' }))).status).toBe(403);
    expect(m.db.find('clients', 'insert')).toBeUndefined();
  });
  it('validates input', async () => {
    expect((await clients.POST(req('POST', { name: 'x' }))).status).toBe(400);
    expect((await clients.POST(req('POST', { name: 'EABL', contactEmail: 'nope' }))).status).toBe(400);
  });
  it('creates a client in the caller agency and audits it', async () => {
    db('manager', { 'clients.insert': { data: { id: CL, name: 'EABL' } } });
    const res = await clients.POST(req('POST', { name: '  EABL ', industry: 'Beverage', contactEmail: 'ops@eabl.test' }));
    expect(res.status).toBe(201);
    expect(m.db.find('clients', 'insert')!.args[0]).toMatchObject({ agency_id: 'ag1', name: 'EABL', industry: 'Beverage', primary_contact_email: 'ops@eabl.test' });
    expect(m.db.find('audit_log', 'insert')!.args[0]).toMatchObject({ action: 'client.created', actor_id: 'u1', entity_id: CL });
  });
  it('lists only the caller agency', async () => {
    db('manager', { 'clients.select': { data: [{ id: CL, name: 'EABL' }] } });
    const res = await clients.GET();
    expect(res.status).toBe(200);
    expect((await res.json()).clients).toHaveLength(1);
    expect(m.db.find('clients', 'select')!.chain).toContain('eq');
  });
});

describe('/api/campaigns', () => {
  it('refuses supervisors', async () => {
    db('supervisor');
    expect((await campaigns.GET()).status).toBe(403);
    expect((await campaigns.POST(req('POST', goodCampaign))).status).toBe(403);
    expect((await campaigns.PATCH(req('PATCH', { id: CA, status: 'active' }))).status).toBe(403);
    expect(m.db.find('campaigns', 'insert')).toBeUndefined();
  });
  it('rejects an end date before the start date', async () => {
    expect((await campaigns.POST(req('POST', { ...goodCampaign, endDate: '2027-01-01' }))).status).toBe(400);
  });
  it('404s when the client belongs to another agency', async () => {
    db('manager', { 'clients.select': { data: null } });
    expect((await campaigns.POST(req('POST', goodCampaign))).status).toBe(404);
    expect(m.db.find('campaigns', 'insert')).toBeUndefined();
  });
  it('creates a planning campaign with its venue and audits it', async () => {
    db('manager', { 'clients.select': { data: { id: CL } }, 'campaigns.insert': { data: { id: CA, name: 'Tusker Launch', status: 'planning' } } });
    const res = await campaigns.POST(req('POST', { ...goodCampaign, venue: { name: 'KICC', latitude: -1.2886, longitude: 36.8233 } }));
    expect(res.status).toBe(201);
    expect(m.db.find('campaigns', 'insert')!.args[0]).toMatchObject({ agency_id: 'ag1', client_id: CL, status: 'planning', contract_value: 250000 });
    expect(m.db.find('campaign_locations', 'insert')!.args[0]).toMatchObject({ campaign_id: CA, name: 'KICC', geofence_radius_m: 150 });
    expect(m.db.find('audit_log', 'insert')!.args[0]).toMatchObject({ action: 'campaign.created', entity_id: CA });
  });
  it('does not invent a venue when none is given', async () => {
    db('manager', { 'clients.select': { data: { id: CL } }, 'campaigns.insert': { data: { id: CA } } });
    expect((await campaigns.POST(req('POST', goodCampaign))).status).toBe(201);
    expect(m.db.find('campaign_locations', 'insert')).toBeUndefined();
  });
  it('rejects a venue without coordinates', async () => {
    expect((await campaigns.POST(req('POST', { ...goodCampaign, venue: { name: 'KICC' } }))).status).toBe(400);
  });
  it('404s a status change on another agency campaign', async () => {
    db('manager', { 'campaigns.select': { data: null } });
    expect((await campaigns.PATCH(req('PATCH', { id: CA, status: 'active' }))).status).toBe(404);
    expect(m.db.find('campaigns', 'update')).toBeUndefined();
  });
  it('changes status and records from/to in the audit log', async () => {
    db('admin', { 'campaigns.select': { data: { id: CA, status: 'planning' } }, 'campaigns.update': { data: { id: CA, status: 'active' } } });
    expect((await campaigns.PATCH(req('PATCH', { id: CA, status: 'active' }))).status).toBe(200);
    expect(m.db.find('audit_log', 'insert')!.args[0]).toMatchObject({ action: 'campaign.status_changed', metadata: { from: 'planning', to: 'active' } });
  });
  it('rejects an unknown status', async () => { expect((await campaigns.PATCH(req('PATCH', { id: CA, status: 'archived' }))).status).toBe(400); });
});
