import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { createMockSupabaseClient, DEMO_USERS } from '@/lib/mock-supabase';
import { can, type Permission, type Role } from '@/lib/rbac';

const state = vi.hoisted(() => ({
  session: null as { id: string; agencyId: string; role: Role; fullName: string } | null,
}));

vi.mock('@/lib/db.server', () => ({
  createServiceClient: () => createMockSupabaseClient(),
}));

vi.mock('@/lib/auth', () => ({
  getSessionUser: async () => state.session,
  guard: async (permission: Permission) => {
    if (!state.session) return { error: NextResponse.json({ error: 'Unauthenticated' }, { status: 401 }) };
    if (!can(state.session.role, permission)) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
    return { user: state.session };
  },
}));

import { GET as getIncidents, POST as postIncident, PATCH as patchIncident } from '@/app/api/incidents/route';
import { POST as syncOffline } from '@/app/api/attendance/sync-offline/route';
import { GET as getBriefs, POST as postBrief } from '@/app/api/campaigns/[id]/brief/route';
import { GET as exportLeads } from '@/app/api/campaigns/[id]/leads/export/route';
import { GET as getPayslipPdf } from '@/app/api/payroll/runs/[id]/payslip/[lineId]/route';
import { GET as checkSupabase } from '@/app/api/supabase/check/route';

const CAMP1 = '20000000-0000-0000-0000-000000000001';
const CAMP2 = '20000000-0000-0000-0000-000000000002';
const RUN1 = '70000000-0000-0000-0000-000000000001';
const LINE1 = '71000000-0000-0000-0000-000000000001';

beforeEach(() => {
  const g = globalThis as any;
  delete g.__nexpulseMockDb;
  state.session = {
    id: DEMO_USERS.supervisor.id,
    agencyId: DEMO_USERS.supervisor.agencyId,
    role: 'supervisor',
    fullName: DEMO_USERS.supervisor.fullName,
  };
});

describe('Ops Features & Supabase Connection Flows', () => {
  it('enforces supervisor campaign scope on /api/incidents and manager resolution with audit trail', async () => {
    // Supervisor CAN report on assigned CAMP1
    const okRes = await postIncident(
      new NextRequest('http://localhost/api/incidents', {
        method: 'POST',
        body: JSON.stringify({
          campaignId: CAMP1,
          severity: 'high',
          category: 'safety',
          title: 'Stage barrier loose at Gate A',
          notes: 'West perimeter crowd barrier requires immediate fastening.',
        }),
      }),
    );
    expect(okRes.status).toBe(201);
    const created = (await okRes.json()).incident;

    // Supervisor CANNOT report on unassigned CAMP2 (404 convention)
    const deniedRes = await postIncident(
      new NextRequest('http://localhost/api/incidents', {
        method: 'POST',
        body: JSON.stringify({
          campaignId: CAMP2,
          severity: 'low',
          category: 'other',
          title: 'Unassigned camp attempt',
          notes: 'Should be rejected for unassigned supervisor.',
        }),
      }),
    );
    expect(deniedRes.status).toBe(404);

    // Supervisor CANNOT resolve incident (403)
    const supPatch = await patchIncident(
      new NextRequest('http://localhost/api/incidents', {
        method: 'PATCH',
        body: JSON.stringify({ incidentId: created.id, status: 'resolved' }),
      }),
    );
    expect(supPatch.status).toBe(403);

    // List filters to assigned campaigns
    const listRes = await getIncidents(new NextRequest('http://localhost/api/incidents'));
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()).incidents;
    expect(listed.some((i: any) => i.id === created.id)).toBe(true);

    // Manager CAN resolve incident
    state.session = {
      id: DEMO_USERS.manager.id,
      agencyId: DEMO_USERS.manager.agencyId,
      role: 'manager',
      fullName: DEMO_USERS.manager.fullName,
    };
    const mgrPatch = await patchIncident(
      new NextRequest('http://localhost/api/incidents', {
        method: 'PATCH',
        body: JSON.stringify({
          incidentId: created.id,
          status: 'resolved',
          resolutionNotes: 'Secured with steel clamps.',
        }),
      }),
    );
    expect(mgrPatch.status).toBe(200);
    const mgrJson = await mgrPatch.json();
    expect(mgrJson.incident.status).toBe('resolved');
  });

  it('reconciles offline attendance queue idempotently and refuses unknown/unassigned QR codes', async () => {
    const reqBody = {
      items: [
        {
          clientEventId: 'evt-offline-checkout-1',
          code: '1'.repeat(32), // assigned to camp1 (a1 is checked_in on loc1/s1)
          eventType: 'check_out',
          capturedAt: new Date().toISOString(),
          latitude: -1.2228,
          longitude: 36.8035,
        },
        {
          clientEventId: 'evt-offline-unknown-2',
          code: 'f'.repeat(32),
          eventType: 'check_in',
          capturedAt: new Date().toISOString(),
          latitude: -1.2228,
          longitude: 36.8035,
        },
      ],
    };

    const first = await syncOffline(
      new NextRequest('http://localhost/api/attendance/sync-offline', {
        method: 'POST',
        body: JSON.stringify(reqBody),
      }),
    );
    expect(first.status).toBe(200);
    const firstJson = await first.json();
    expect(firstJson.results[0].status).toBe('synced');
    expect(firstJson.results[1].status).toBe('refused');

    // Re-send same clientEventId -> idempotent already_synced
    const replay = await syncOffline(
      new NextRequest('http://localhost/api/attendance/sync-offline', {
        method: 'POST',
        body: JSON.stringify({ items: [reqBody.items[0]] }),
      }),
    );
    expect(replay.status).toBe(200);
    const replayJson = await replay.json();
    expect(replayJson.results[0].status).toBe('already_synced');
  });

  it('distributes campaign briefs to crew queue and exports formula-safe Lead CSV', async () => {
    // Supervisor forbidden from posting brief (403)
    const supPost = await postBrief(
      new NextRequest(`http://localhost/api/campaigns/${CAMP1}/brief`, {
        method: 'POST',
        body: JSON.stringify({
          title: 'Morning Brief',
          dressCode: 'Gold badge',
          callTime: '08:00 EAT',
          briefingNotes: 'Brief notes here.',
        }),
      }),
      { params: Promise.resolve({ id: CAMP1 }) },
    );
    expect(supPost.status).toBe(403);

    // Manager distributes brief -> queues notifications
    state.session = {
      id: DEMO_USERS.manager.id,
      agencyId: DEMO_USERS.manager.agencyId,
      role: 'manager',
      fullName: DEMO_USERS.manager.fullName,
    };
    const mgrPost = await postBrief(
      new NextRequest(`http://localhost/api/campaigns/${CAMP1}/brief`, {
        method: 'POST',
        body: JSON.stringify({
          title: 'Day 2 Launch Brief',
          dressCode: 'Nexpulse Gold & Black Blazer',
          callTime: '07:30 EAT',
          briefingNotes: 'Verify booth power and sample chiller before doors open.',
        }),
      }),
      { params: Promise.resolve({ id: CAMP1 }) },
    );
    expect(mgrPost.status).toBe(201);
    const postJson = await mgrPost.json();
    expect(postJson.distributedCount).toBe(3);

    const listRes = await getBriefs(
      new NextRequest(`http://localhost/api/campaigns/${CAMP1}/brief`),
      { params: Promise.resolve({ id: CAMP1 }) },
    );
    expect(listRes.status).toBe(200);
    expect((await listRes.json()).briefs.length).toBeGreaterThanOrEqual(2);

    // Formula injection neutralization on Leads CSV export
    const db = createMockSupabaseClient();
    await db.from('leads').insert({
      campaign_id: CAMP1,
      full_name: '=CMD("calc")',
      phone_number: '254799999999',
      otp_verified: true,
      status: 'redeemed',
      consent_given: true,
      consent_version: 'v1',
      qr_code_id: 'qr1',
    });

    const csvRes = await exportLeads(
      new NextRequest(`http://localhost/api/campaigns/${CAMP1}/leads/export`),
      { params: Promise.resolve({ id: CAMP1 }) },
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get('content-type')).toContain('text/csv');
    const csvText = await csvRes.text();
    expect(csvText).toContain('Lead ID,Customer Name,Phone Number');
    expect(csvText).toContain("'=CMD(\"\"calc\"\")");
  });

  it('generates valid KES PDF payslip for authorized roles and blocks unauthorized callers', async () => {
    // Supervisor denied (403)
    const supRes = await getPayslipPdf(
      new NextRequest(`http://localhost/api/payroll/runs/${RUN1}/payslip/${LINE1}`),
      { params: Promise.resolve({ id: RUN1, lineId: LINE1 }) },
    );
    expect(supRes.status).toBe(403);

    // Auditor allowed -> valid PDF bytes
    state.session = {
      id: DEMO_USERS.auditor.id,
      agencyId: DEMO_USERS.auditor.agencyId,
      role: 'auditor',
      fullName: DEMO_USERS.auditor.fullName,
    };
    const pdfRes = await getPayslipPdf(
      new NextRequest(`http://localhost/api/payroll/runs/${RUN1}/payslip/${LINE1}`),
      { params: Promise.resolve({ id: RUN1, lineId: LINE1 }) },
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get('content-type')).toBe('application/pdf');
    const bytes = new Uint8Array(await pdfRes.arrayBuffer());
    const header = Buffer.from(bytes.slice(0, 5)).toString('ascii');
    expect(header).toBe('%PDF-');
  });

  it('probes Supabase Nexus-Os-build readiness safely without exposing secrets', async () => {
    state.session = {
      id: DEMO_USERS.owner.id,
      agencyId: DEMO_USERS.owner.agencyId,
      role: 'owner',
      fullName: DEMO_USERS.owner.fullName,
    };

    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const prevFetch = globalThis.fetch;

    try {
      process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://lsqijnmotaojauddjkrz.supabase.co';
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'sb_publishable_test_only';

      globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('jwks.json')) {
          return new Response(JSON.stringify({ keys: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ code: 'PGRST205', message: 'Could not find table' }), { status: 404 });
      }) as any;

      const res = await checkSupabase();
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.reachable).toBe(true);
      expect(body.jwksOk).toBe(true);
      expect(body.needsMigration).toBe(true);
      expect(body.schemaReady).toBe(false);
      expect(JSON.stringify(body)).not.toContain('sb_secret');
    } finally {
      globalThis.fetch = prevFetch;
      if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
      if (prevAnon === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevAnon;
    }
  });
});
