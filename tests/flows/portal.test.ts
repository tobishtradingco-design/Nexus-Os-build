import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/modules/dashboard/queries', () => ({ campaignLive: vi.fn() }));

import { createPortalLink, hashToken, portalView, resolvePortal } from '@/modules/portal/service';

beforeEach(() => { process.env.NEXT_PUBLIC_APP_URL = 'https://app.test'; });

describe('portal links', () => {
  it('hashes deterministically and never returns the token itself', () => { const h = hashToken('abc'); expect(h).toMatch(/^[a-f0-9]{64}$/); expect(h).toBe(hashToken('abc')); expect(h).not.toContain('abc'); });
  it('rejects malformed tokens without querying the database', async () => {
    m.db = createMockDb();
    for (const bad of ['short', 'x'.repeat(65), 'has space has space has space', '../../etc/passwd-----------']) expect(await resolvePortal(bad)).toBeNull();
    expect(m.db.log).toHaveLength(0);
  });
  it('returns null for unknown, expired or revoked links and the campaign for live ones', async () => {
    m.db = createMockDb({ 'client_portal_tokens.select': { data: null } }); expect(await resolvePortal('a'.repeat(32))).toBeNull();
    m.db = createMockDb({ 'client_portal_tokens.select': { data: { campaign_id: 'c1' } } }); expect(await resolvePortal('a'.repeat(32))).toEqual({ campaignId: 'c1' });
  });
  it('stores only the hash of a new link', async () => {
    m.db = createMockDb({ 'campaigns.select': { data: { id: 'c1', client_id: 'cl1' } } });
    const r = await createPortalLink({ campaignId: 'c1', agencyId: 'ag1', userId: 'u1', days: 30 });
    const token = r!.url.split('/portal/')[1]; expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    const row = m.db.find('client_portal_tokens', 'insert')!.args[0] as any;
    expect(row.token_hash).toBe(hashToken(token)); expect(JSON.stringify(row)).not.toContain(token);
    expect(new Date(row.expires_at).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
  });
  it('refuses to create a link for another agency’s campaign', async () => {
    m.db = createMockDb({ 'campaigns.select': { data: null } });
    expect(await createPortalLink({ campaignId: 'c1', agencyId: 'other', userId: 'u1', days: 7 })).toBeNull(); expect(m.db.find('client_portal_tokens', 'insert')).toBeUndefined();
  });
});

describe('portalView', () => {
  it('aggregates for the client and exposes no staff names or full phone numbers', async () => {
    m.db = createMockDb({
      'campaigns.select': { data: { name: 'Roadshow', start_date: '2026-12-16', end_date: '2026-12-17', clients: { name: 'Stanbic' }, agencies: { name: 'Nexpulse' } } },
      'campaign_locations.select': { data: [{ id: 'l1', name: 'Two Rivers' }] },
      'shifts.select': { data: [{ id: 's1', location_id: 'l1', headcount_target: 10 }] },
      'footfall_counts.select': { data: [{ location_id: 'l1', count: 120, counted_at: '2026-12-16T07:10:00Z' }, { location_id: 'l1', count: 80, counted_at: '2026-12-16T08:05:00Z' }] },
      'leads.select': { data: [{ otp_verified: true, phone_number: '254712345678', created_at: '2026-12-16T07:30:00Z' }, { otp_verified: false, phone_number: '254799999999', created_at: '2026-12-16T07:31:00Z' }] },
      'event_photos.select': { data: [{ file_path: 'c1/a.jpg', captured_at: 'x' }] },
      'shift_assignments.select': { data: [{ status: 'checked_in', shift_id: 's1' }, { status: 'checked_in', shift_id: 's1' }, { status: 'checked_out', shift_id: 's1' }] },
    });
    const v = await portalView('c1');
    expect(v.kpis).toEqual({ present: 2, target: 10, completed: 1, verifiedLeads: 1, footfall: 200, conversion: 0.5 });
    expect(v.byLocation).toEqual([{ name: 'Two Rivers', target: 10, present: 2, footfall: 200 }]);
    expect(v.hourlyFootfall).toEqual([{ label: '10:00', value: 120 }, { label: '11:00', value: 80 }]);
    expect(v.recentLeads).toEqual([{ phone: '25471***678', at: '2026-12-16T07:30:00Z' }]);
    expect(v.photos).toEqual(['https://signed.test/c1/a.jpg']);
    const json = JSON.stringify(v); expect(json).not.toContain('254712345678'); expect(json).not.toContain('254799999999');
  });
  it('only reads approved photos', async () => {
    m.db = createMockDb({ 'campaigns.select': { data: {} } }); await portalView('c1');
    expect(m.db.find('event_photos', 'select')!.chain).toContain('eq');
  });
});

