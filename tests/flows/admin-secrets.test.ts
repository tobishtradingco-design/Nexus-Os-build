import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createMockDb } from '../helpers/mock-db';

const m = vi.hoisted(() => ({ db: null as any, session: null as any, allow: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/ratelimit', () => ({ allow: m.allow }));
vi.mock('@/lib/auth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/rbac')>('@/lib/rbac');
  return {
    guard: async (perm: any) => {
      if (!m.session) return { error: new Response(JSON.stringify({ error: 'Unauthenticated' }), { status: 401 }) };
      if (!actual.can(m.session.role, perm)) {
        return { error: new Response(JSON.stringify({ error: 'Forbidden' }), { status: 403 }) };
      }
      return { user: m.session };
    },
  };
});

import { GET as listSecrets, POST as createSecret } from '@/app/api/admin/secrets/route';
import { POST as approvePayroll } from '@/app/api/payroll/runs/[id]/approve/route';
import { POST as decideApproval } from '@/app/api/admin/approvals/route';

const RUN = '70000000-0000-0000-0000-000000000001';

beforeEach(() => {
  process.env.NEXPULSE_ROOT_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  m.allow.mockResolvedValue(true);
  m.session = { id: 'sec-admin-1', agencyId: 'ag-1', role: 'security_admin', fullName: 'Nadia' };
  m.db = createMockDb();
});

describe('Admin console RBAC, Secrets Vault & Dual-Control (Spec 16-20)', () => {
  it('blocks security_admin from approving payroll (separation of duties)', async () => {
    const res = await approvePayroll(new NextRequest('http://localhost/x', { method: 'POST' }), {
      params: Promise.resolve({ id: RUN }),
    });
    expect(res.status).toBe(403);
  });

  it('blocks manager and supervisor from viewing or creating secrets', async () => {
    m.session = { id: 'mgr-1', agencyId: 'ag-1', role: 'manager', fullName: 'Brian' };
    expect((await listSecrets()).status).toBe(403);

    const postRes = await createSecret(
      new NextRequest('http://localhost/api/admin/secrets', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'secret',
          name: 'test_webhook',
          purpose: 'Webhook verification',
          provider: 'whatsapp',
          environment: 'staging',
          scope: 'agency',
          mode: 'generate',
        }),
      }),
    );
    expect(postRes.status).toBe(403);
  });

  it('generates secret with one-time reveal and stores only encrypted envelope + masked metadata', async () => {
    m.db = createMockDb({
      'key_metadata.select': { data: { key_id: 'kek-v1-test' } },
      'secret_records.insert': {
        data: {
          id: 'sec-rec-1',
          name: 'wa_verify_test',
          purpose: 'Webhook verify',
          provider: 'whatsapp',
          environment: 'staging',
          scope: 'agency',
          key_version: 1,
          masked_fingerprint: '••••1234 (fp:abcd1234)',
          status: 'active',
          expires_at: null,
          created_at: new Date().toISOString(),
        },
      },
    });

    const res = await createSecret(
      new NextRequest('http://localhost/api/admin/secrets', {
        method: 'POST',
        body: JSON.stringify({
          kind: 'secret',
          name: 'wa_verify_test',
          purpose: 'Webhook verify',
          provider: 'whatsapp',
          environment: 'staging',
          scope: 'agency',
          mode: 'generate',
          formatPreset: 'webhook-secret',
        }),
      }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.oneTimeSecret).toMatch(/^nxwh_[0-9a-f]{48}$/);

    // Persisted DB row uses envelope encryption and does NOT contain plaintext secret
    const insertedRow = m.db.find('secret_records', 'insert')?.args[0];
    expect(insertedRow.encrypted_payload).not.toContain(body.oneTimeSecret);
    expect(insertedRow.encrypted_payload).toContain('aes-256-gcm');

    // Audit log does NOT contain the raw secret either
    const eventRow = m.db.find('admin_action_events', 'insert')?.args[0];
    expect(JSON.stringify(eventRow)).not.toContain(body.oneTimeSecret);

    // Subsequent GET /api/admin/secrets returns masked inventory only
    m.db = createMockDb({
      'secret_records.select': { data: [body.secret] },
      'secret_versions.select': { data: [] },
      'key_metadata.select': { data: [] },
      'service_identities.select': { data: [] },
    });
    const getRes = await listSecrets();
    expect(getRes.status).toBe(200);
    const listJson = await getRes.json();
    expect(JSON.stringify(listJson)).not.toContain(body.oneTimeSecret);
    expect(listJson.secrets[0].masked_fingerprint).toContain('fp:');
  });

  it('rejects self-approval and expired requests on dual-control approvals', async () => {
    m.session = { id: 'super-1', agencyId: 'ag-1', role: 'super_admin', fullName: 'Tariq' };
    m.db = createMockDb({
      'admin_approvals.select': {
        data: {
          id: 'apr-1',
          agency_id: 'ag-1',
          action: 'key.recovery_drill',
          target: 'kek-v1',
          requested_by: 'super-1',
          status: 'pending',
          expires_at: new Date(Date.now() + 3600_000).toISOString(),
        },
      },
    });
    const selfRes = await decideApproval(
      new NextRequest('http://localhost/api/admin/approvals', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'decide',
          approvalId: 'apr-1',
          decision: 'approved',
          decisionReason: 'Self-approve test',
        }),
      }),
    );
    expect(selfRes.status).toBe(403);

    // Expired request check even by a different admin
    m.db = createMockDb({
      'admin_approvals.select': {
        data: {
          id: 'apr-2',
          agency_id: 'ag-1',
          action: 'key.recovery_drill',
          target: 'kek-v1',
          requested_by: 'other-admin',
          status: 'pending',
          expires_at: new Date(Date.now() - 60_000).toISOString(),
        },
      },
    });
    const expRes = await decideApproval(
      new NextRequest('http://localhost/api/admin/approvals', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'decide',
          approvalId: 'apr-2',
          decision: 'approved',
          decisionReason: 'Expired approval attempt',
        }),
      }),
    );
    expect(expRes.status).toBe(409);
  });
});
