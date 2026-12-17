import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createMockDb } from '../helpers/mock-db';
import { sessionUsers } from '../helpers/session';

const m = vi.hoisted(() => ({ db: null as any, allow: vi.fn() }));
vi.mock('@/lib/db.server', () => ({ createServiceClient: () => m.db.client }));
vi.mock('@/lib/ratelimit', () => ({ allow: m.allow }));
vi.mock('@/lib/supabase/server', () => ({ createSessionClient: async () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) } }) }));

import * as integrations from '@/app/api/admin/integrations/route';
import * as test from '@/app/api/admin/integrations/test/route';
import { resetRuntimeOverrides } from '@/lib/runtime-config';

const post = (body: unknown) => integrations.POST(new NextRequest('http://localhost/api/admin/integrations', { method: 'POST', body: JSON.stringify(body) }));
const del = (key: string) => integrations.DELETE(new NextRequest(`http://localhost/api/admin/integrations?key=${key}`, { method: 'DELETE' }));
const probe = (target: string) => test.POST(new NextRequest('http://localhost/api/admin/integrations/test', { method: 'POST', body: JSON.stringify({ target }) }));
const db = (role: string) => { m.db = createMockDb({ 'users.select': sessionUsers({ role }) }); };

beforeEach(() => { db('owner'); m.allow.mockResolvedValue(true); vi.stubEnv('CRON_SECRET', 'super-secret-cron-value'); });
afterEach(() => { resetRuntimeOverrides(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('/api/admin/integrations', () => {
  it('is owner-only', async () => {
    db('admin');
    expect((await integrations.GET()).status).toBe(403);
    expect((await post({ values: { CRON_SECRET: 'x' } })).status).toBe(403);
    expect((await probe('security')).status).toBe(403);
  });
  it('reports configured state without echoing secret values', async () => {
    const res = await integrations.GET();
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain('super-secret-cron-value');
    const cron = JSON.parse(text).fields.find((f: any) => f.key === 'CRON_SECRET');
    expect(cron).toMatchObject({ configured: true, source: 'env', editable: false });
  });
  it('refuses runtime writes unless explicitly enabled outside production', async () => {
    expect((await post({ values: { WHATSAPP_TOKEN: 'abc' } })).status).toBe(403);
    expect((await del('WHATSAPP_TOKEN')).status).toBe(403);
    vi.stubEnv('RUNTIME_INTEGRATION_CONFIG', '1'); vi.stubEnv('NODE_ENV', 'production');
    expect((await post({ values: { WHATSAPP_TOKEN: 'abc' } })).status).toBe(403);
    expect(process.env.WHATSAPP_TOKEN).not.toBe('abc');
    expect(m.db.find('audit_log', 'insert')).toBeUndefined();
  });
  it('never lets database or NEXT_PUBLIC keys be changed at runtime', async () => {
    vi.stubEnv('RUNTIME_INTEGRATION_CONFIG', '1'); vi.stubEnv('NODE_ENV', 'development');
    expect((await post({ values: { NEXT_PUBLIC_SUPABASE_URL: 'https://evil.test', SUPABASE_SERVICE_ROLE_KEY: 'x', NEXT_PUBLIC_APP_URL: 'https://evil.test' } })).status).toBe(400);
    expect(process.env.NEXT_PUBLIC_SUPABASE_URL).not.toBe('https://evil.test');
  });
  it('sets, generates and clears runtime keys when enabled, logging key names only', async () => {
    vi.stubEnv('RUNTIME_INTEGRATION_CONFIG', '1'); vi.stubEnv('NODE_ENV', 'development');
    const res = await post({ values: { WHATSAPP_TOKEN: 'token-value-123' }, generateKey: 'APP_SIGNING_SECRET' });
    expect(res.status).toBe(200);
    expect((await res.json()).updated).toEqual(['APP_SIGNING_SECRET', 'WHATSAPP_TOKEN']);
    expect(process.env.APP_SIGNING_SECRET).toMatch(/^[0-9a-f]{64}$/);
    const audit = m.db.find('audit_log', 'insert')!.args[0] as any;
    expect(audit).toMatchObject({ action: 'integrations.updated', agency_id: 'ag1', metadata: { keys: ['APP_SIGNING_SECRET', 'WHATSAPP_TOKEN'] } });
    expect(JSON.stringify(audit)).not.toContain('token-value-123');
    expect((await del('WHATSAPP_TOKEN')).status).toBe(200);
    expect(process.env.WHATSAPP_TOKEN).toBeUndefined();
  });
});

describe('POST /api/admin/integrations/test', () => {
  it('rate limits tests', async () => { m.allow.mockResolvedValue(false); expect((await probe('security')).status).toBe(429); });
  it('rejects an unknown target', async () => { expect((await probe('ssh')).status).toBe(400); });
  it('names missing WhatsApp settings without calling Meta', async () => {
    const fetchSpy = vi.fn(); vi.stubGlobal('fetch', fetchSpy);
    vi.stubEnv('WHATSAPP_TOKEN', '');
    const body = await (await probe('whatsapp')).json();
    expect(body).toMatchObject({ ok: false, status: 'incomplete' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('refuses to probe a non-HTTPS or internal Supabase URL', async () => {
    const fetchSpy = vi.fn(); vi.stubGlobal('fetch', fetchSpy);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://169.254.169.254'); vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
    expect((await probe('database')).status).toBe(400);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('reports security secrets ready when all are set', async () => {
    vi.stubEnv('APP_SIGNING_SECRET', 'a'); vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://os.test');
    expect(await (await probe('security')).json()).toMatchObject({ ok: true, status: 'ready' });
  });
});
