import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { formatDateTimeEAT, formatKES, formatTimeEAT } from '@/lib/utils';
import { createMockSupabaseClient, DEMO_USERS } from '@/lib/mock-supabase';
import { getSecret, resetSecretsDeskCache } from '@/modules/secrets/desk';
import { getIntegrationStatuses } from '@/lib/runtime-config';

let currentMockRole: keyof typeof DEMO_USERS = 'owner';

vi.mock('@/lib/db.server', () => ({
  createServiceClient: () => createMockSupabaseClient(),
}));

vi.mock('@/lib/auth', async () => {
  const rbac = await import('@/lib/rbac');
  return {
    guard: async (perm: any) => {
      const demo = DEMO_USERS[currentMockRole];
      const user = {
        id: demo.id,
        agencyId: demo.agencyId,
        role: demo.role,
        fullName: demo.fullName,
        email: demo.email,
      };
      if (!rbac.can(user.role, perm)) {
        const { NextResponse } = await import('next/server');
        return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }), user: null };
      }
      return { error: null, user };
    },
  };
});

import {
  DELETE as integrationsDelete,
  GET as integrationsGet,
  POST as integrationsPost,
} from '@/app/api/admin/integrations/route';
import {
  GET as deskGet,
  POST as deskPost,
} from '@/app/api/admin/secrets-desk/route';

beforeEach(() => {
  const g = globalThis as any;
  delete g.__nexpulseMockDb;
  delete g.__nexpulseRuntimeEnv;
  resetSecretsDeskCache();
  currentMockRole = 'owner';
});

afterEach(() => {
  delete process.env.WHATSAPP_TOKEN;
  delete process.env.MPESA_CONSUMER_SECRET;
  delete process.env.CRON_SECRET;
  delete process.env.STRIPE_API_KEY;
  resetSecretsDeskCache();
});

describe('Hydration-deterministic formatters & Dev/Admin remaining secrets', () => {
  it('formats KES, EAT date-times, and EAT times deterministically without ICU locale drift', () => {
    expect(formatKES(1500)).toBe('KES 1,500.00');
    expect(formatKES(0)).toBe('KES 0.00');
    expect(formatDateTimeEAT('2026-06-15T09:05:00Z')).toBe('15 Jun 2026, 12:05');
    expect(formatTimeEAT('2026-06-15T09:05:00Z')).toBe('12:05');
    expect(formatDateTimeEAT('')).toBe('—');
  });

  it('enforces integrations.manage RBAC and rejects finance/manager/auditor roles', async () => {
    for (const deniedRole of ['auditor', 'manager', 'supervisor', 'finance_admin', 'admin'] as const) {
      currentMockRole = deniedRole;
      const res = await integrationsGet();
      expect(res.status).toBe(403);
    }

    currentMockRole = 'security_admin';
    const secAdminRes = await integrationsGet();
    expect(secAdminRes.status).toBe(200);
  });

  it('saves integration secrets, encrypts them into Secrets Desk, and never leaks raw values', async () => {
    currentMockRole = 'security_admin';
    const rawWaToken = 'EAAG_TEST_SUPER_SECRET_TOKEN_987654';
    const rawMpesaSecret = 'daraja_secret_xyz_12345';

    const saveRes = await integrationsPost(
      new NextRequest('http://127.0.0.1:3000/api/admin/integrations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          values: {
            WHATSAPP_TOKEN: rawWaToken,
            MPESA_CONSUMER_SECRET: rawMpesaSecret,
          },
          persistToVault: true,
          environment: 'demo',
        }),
      }),
    );

    expect(saveRes.status).toBe(200);
    const saveText = await saveRes.text();
    expect(saveText).not.toContain(rawWaToken);
    expect(saveText).not.toContain(rawMpesaSecret);

    const saveJson = JSON.parse(saveText);
    expect(saveJson.updated).toEqual(expect.arrayContaining(['WHATSAPP_TOKEN', 'MPESA_CONSUMER_SECRET']));
    expect(saveJson.persistedToVault).toEqual(expect.arrayContaining(['WHATSAPP_TOKEN', 'MPESA_CONSUMER_SECRET']));

    // Verify encrypted resolution & catalog reflection
    const resolvedWa = await getSecret('WHATSAPP_TOKEN', { agencyId: DEMO_USERS.owner.agencyId });
    expect(resolvedWa.found).toBe(true);
    expect(resolvedWa.source).toBe('secrets-desk');
    expect(resolvedWa.value).toBe(rawWaToken);

    const catalogWa = getIntegrationStatuses().find(f => f.key === 'WHATSAPP_TOKEN');
    expect(catalogWa?.configured).toBe(true);
    expect(catalogWa?.source).toBe('secrets-desk');
    expect(catalogWa?.preview).toBe('••••••••7654');

    // Generate server secret for CRON_SECRET and store in vault
    const genRes = await integrationsPost(
      new NextRequest('http://127.0.0.1:3000/api/admin/integrations', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          generateKey: 'CRON_SECRET',
          persistToVault: true,
          environment: 'demo',
        }),
      }),
    );
    expect(genRes.status).toBe(200);
    const resolvedCron = await getSecret('CRON_SECRET', { agencyId: DEMO_USERS.owner.agency_id });
    expect(resolvedCron.found).toBe(true);
    expect(resolvedCron.value).toMatch(/^[a-f0-9]{64}$/);

    // Clear with clearVault=true removes both runtime and vault entry
    const delRes = await integrationsDelete(
      new NextRequest('http://127.0.0.1:3000/api/admin/integrations?key=WHATSAPP_TOKEN&clearVault=true&environment=demo', {
        method: 'DELETE',
      }),
    );
    expect(delRes.status).toBe(200);
    const afterClear = await getSecret('WHATSAPP_TOKEN', { agencyId: DEMO_USERS.owner.agency_id });
    expect(afterClear.found).toBe(false);
  });

  it('stores custom remaining asset keys via Secrets Desk for Dev & Admin consoles', async () => {
    currentMockRole = 'owner';
    const postRes = await deskPost(
      new NextRequest('http://127.0.0.1:3000/api/admin/secrets-desk', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'upsert',
          key: 'STRIPE_API_KEY',
          value: 'sk_live_nexpulse_real_9988',
          environment: 'staging',
          isMock: false,
          description: 'Billing gateway key',
        }),
      }),
    );
    expect(postRes.status).toBe(201);

    const listRes = await deskGet(new NextRequest('http://127.0.0.1:3000/api/admin/secrets-desk'));
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    const stripeMeta = listJson.secrets.find((s: any) => s.key === 'STRIPE_API_KEY' && s.environment === 'staging');
    expect(stripeMeta).toBeDefined();
    expect(stripeMeta.fingerprint.startsWith('••••9988')).toBe(true);
  });
});
