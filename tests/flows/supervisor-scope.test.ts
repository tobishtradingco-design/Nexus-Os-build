import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, guard: vi.fn(), allow: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/auth', () => ({ guard: m.guard }));
vi.mock('@/lib/ratelimit', () => ({ allow: m.allow }));

import { GET as resolveAttendance } from '@/app/api/attendance/resolve/route';
import { POST as qrAttendance } from '@/app/api/attendance/qr/route';
import { POST as grooming } from '@/app/api/attendance/grooming/route';
import { POST as footfall } from '@/app/api/footfall/route';
import { POST as routePing } from '@/app/api/route/ping/route';

const CAMP = '20000000-0000-0000-0000-000000000002';
const LOC = '30000000-0000-0000-0000-000000000001';
const ASSIGN = '60000000-0000-0000-0000-000000000001';
const CODE = '1'.repeat(32);

beforeEach(() => {
  m.guard.mockResolvedValue({ user: { id: 'sup-1', agencyId: 'ag-1', role: 'supervisor' } });
  m.allow.mockResolvedValue(true);
});

describe('F3 supervisor campaign-assignment scoping', () => {
  it('returns 404 from /api/attendance/resolve for unassigned supervisor without leaking record details', async () => {
    m.db = createMockDb({
      'assignment_qr_tokens.select': {
        data: {
          assignment_id: ASSIGN,
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
          shift_assignments: {
            id: ASSIGN,
            status: 'confirmed',
            talent: { full_name: 'Amina Wanjiku' },
            shifts: { title: 'VIP Shift', campaign_id: CAMP, campaigns: { name: 'Other Campaign', agency_id: 'ag-1' } },
          },
        },
      },
      'campaign_supervisors.select': { data: null },
    });
    const res = await resolveAttendance(new NextRequest(`http://localhost/api/attendance/resolve?code=${CODE}`));
    expect(res.status).toBe(404);
  });

  it('returns 404 from /api/attendance/qr when supervisor is not assigned to campaign', async () => {
    m.db = createMockDb({
      'assignment_qr_tokens.select': {
        data: {
          assignment_id: ASSIGN,
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
          shift_assignments: { shifts: { campaign_id: CAMP } },
        },
      },
      'campaigns.select': { data: { id: CAMP } },
      'campaign_supervisors.select': { data: null },
    });
    const res = await qrAttendance(
      new NextRequest('http://localhost/api/attendance/qr', {
        method: 'POST',
        body: JSON.stringify({ code: CODE, latitude: -1.22, longitude: 36.8, direction: 'check_in' }),
      }),
    );
    expect(res.status).toBe(404);
  });

  it('returns 404 from /api/attendance/grooming, /api/footfall, and /api/route/ping for unassigned campaign', async () => {
    m.db = createMockDb({
      'shift_assignments.select': { data: { id: ASSIGN, shifts: { campaign_id: CAMP } } },
      'campaigns.select': { data: { id: CAMP } },
      'campaign_supervisors.select': { data: null },
    });

    const gRes = await grooming(
      new NextRequest('http://localhost/api/attendance/grooming', {
        method: 'POST',
        body: JSON.stringify({ assignmentId: ASSIGN, approved: true }),
      }),
    );
    expect(gRes.status).toBe(404);

    const fRes = await footfall(
      new NextRequest('http://localhost/api/footfall', {
        method: 'POST',
        body: JSON.stringify({ campaignId: CAMP, locationId: LOC, count: 40 }),
      }),
    );
    expect(fRes.status).toBe(404);

    const rRes = await routePing(
      new NextRequest('http://localhost/api/route/ping', {
        method: 'POST',
        body: JSON.stringify({ campaignId: CAMP, latitude: -1.22, longitude: 36.8 }),
      }),
    );
    expect(rRes.status).toBe(404);
  });

  it('permits /api/footfall and /api/route/ping when supervisor IS assigned to campaign', async () => {
    m.db = createMockDb({
      'campaigns.select': { data: { id: CAMP } },
      'campaign_supervisors.select': { data: { id: 'cs1' } },
      'campaign_locations.select': { data: { id: LOC } },
    });

    const fRes = await footfall(
      new NextRequest('http://localhost/api/footfall', {
        method: 'POST',
        body: JSON.stringify({ campaignId: CAMP, locationId: LOC, count: 40 }),
      }),
    );
    expect(fRes.status).toBe(200);

    const rRes = await routePing(
      new NextRequest('http://localhost/api/route/ping', {
        method: 'POST',
        body: JSON.stringify({ campaignId: CAMP, latitude: -1.22, longitude: 36.8 }),
      }),
    );
    expect(rRes.status).toBe(200);
  });
});
