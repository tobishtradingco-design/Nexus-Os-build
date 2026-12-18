import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { NextRequest, NextResponse } from 'next/server';
import { createMockSupabaseClient, DEMO_USERS } from '@/lib/mock-supabase';
import { can, type Permission, type Role } from '@/lib/rbac';
import {
  clearSetupSecret,
  generateAndSaveRootKey,
  getSetupKeyStatuses,
  isAllowedSetupKey,
  readSetupKeyValuesForCli,
  redactCliOutput,
  saveSetupSecrets,
  SUPABASE_SETUP_KEYS,
} from '@/lib/supabase/setup-env';

const state = vi.hoisted(() => ({
  session: null as { id: string; agencyId: string; role: Role; fullName: string } | null,
  tmpDir: '',
  envPath: '',
}));

vi.mock('server-only', () => ({}));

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

import { GET, POST, DELETE } from '@/app/api/supabase/setup/route';

const ORIGINAL_ENV: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of SUPABASE_SETUP_KEYS) {
    ORIGINAL_ENV[key] = process.env[key];
    delete process.env[key];
  }
  state.tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nexpulse-setup-test-'));
  state.envPath = path.join(state.tmpDir, '.env.local');
  fs.writeFileSync(
    state.envPath,
    'NEXT_PUBLIC_SUPABASE_URL=https://lsqijnmotaojauddjkrz.supabase.co\nNEXT_PUBLIC_SUPABASE_AUTH_ACTIVE=false\n',
    'utf8',
  );
  state.session = {
    id: DEMO_USERS.owner.id,
    agencyId: DEMO_USERS.owner.agencyId,
    role: 'owner',
    fullName: DEMO_USERS.owner.fullName,
  };
});

afterEach(() => {
  for (const key of SUPABASE_SETUP_KEYS) {
    if (ORIGINAL_ENV[key] === undefined) delete process.env[key];
    else process.env[key] = ORIGINAL_ENV[key];
  }
  if (state.tmpDir && fs.existsSync(state.tmpDir)) {
    fs.rmSync(state.tmpDir, { recursive: true, force: true });
  }
});

describe('Supabase 4-key setup-env helpers', () => {
  it('writes only allowlisted setup keys, strips CR/LF injection, and preserves existing env vars', () => {
    expect(isAllowedSetupKey('SUPABASE_ACCESS_TOKEN')).toBe(true);
    expect(isAllowedSetupKey('ARBITRARY_KEY')).toBe(false);

    const res = saveSetupSecrets(
      {
        SUPABASE_ACCESS_TOKEN: 'sbp_test_token_12345\r\nFAKE_INJECT=evil',
        SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_test_key_999',
        SUPABASE_DB_PASSWORD: 'pass with $pecial & chars',
        // @ts-expect-error testing runtime allowlist rejection
        UNRELATED_KEY: 'should_not_be_written',
      },
      state.envPath,
    );

    expect(res.updatedKeys).toEqual([
      'SUPABASE_ACCESS_TOKEN',
      'SUPABASE_SERVICE_ROLE_KEY',
      'SUPABASE_DB_PASSWORD',
    ]);

    const raw = fs.readFileSync(state.envPath, 'utf8');
    expect(raw).toContain('NEXT_PUBLIC_SUPABASE_URL=https://lsqijnmotaojauddjkrz.supabase.co');
    expect(raw).toContain('SUPABASE_ACCESS_TOKEN=sbp_test_token_12345FAKE_INJECT=evil');
    expect(raw).toContain('SUPABASE_SERVICE_ROLE_KEY=sb_secret_test_key_999');
    expect(raw).toContain('SUPABASE_DB_PASSWORD="pass with $pecial & chars"');
    expect(raw).not.toContain('UNRELATED_KEY');
    expect(raw).not.toMatch(/^FAKE_INJECT=/m);

    const statuses = getSetupKeyStatuses(state.envPath);
    expect(statuses.map(s => [s.key, s.configured])).toEqual([
      ['SUPABASE_ACCESS_TOKEN', true],
      ['SUPABASE_SERVICE_ROLE_KEY', true],
      ['SUPABASE_DB_PASSWORD', true],
      ['NEXPULSE_ROOT_KEY', false],
    ]);

    // Rejects short NEXPULSE_ROOT_KEY
    expect(() => saveSetupSecrets({ NEXPULSE_ROOT_KEY: 'too-short' }, state.envPath)).toThrow(/16 characters/);

    // Generates 256-bit (64 hex chars) NEXPULSE_ROOT_KEY on server
    generateAndSaveRootKey(state.envPath);
    const cliVals = readSetupKeyValuesForCli(state.envPath);
    expect(cliVals.NEXPULSE_ROOT_KEY).toMatch(/^[a-f0-9]{64}$/);

    // Clears a key without wiping unrelated lines
    expect(clearSetupSecret('SUPABASE_DB_PASSWORD', state.envPath)).toBe(true);
    expect(getSetupKeyStatuses(state.envPath).find(s => s.key === 'SUPABASE_DB_PASSWORD')?.configured).toBe(false);
    expect(fs.readFileSync(state.envPath, 'utf8')).toContain('NEXT_PUBLIC_SUPABASE_AUTH_ACTIVE=false');
  });

  it('redacts secret values completely from CLI output', () => {
    const out = redactCliOutput('Failed pushing with token sbp_secret_987654 and db pw mySuperSecretPw!', [
      'sbp_secret_987654',
      'mySuperSecretPw!',
    ]);
    expect(out).not.toContain('sbp_secret_987654');
    expect(out).not.toContain('mySuperSecretPw!');
    expect(out).toContain('[REDACTED]');
  });
});

describe('/api/supabase/setup route security and write-only contract', () => {
  it('enforces 401 when unauthenticated and 403 for non-owner roles', async () => {
    state.session = null;
    const unauth = await GET();
    expect(unauth.status).toBe(401);

    for (const role of ['manager', 'supervisor', 'admin', 'security_admin'] as Role[]) {
      state.session = { id: 'u-1', agencyId: DEMO_USERS.owner.agencyId, role, fullName: 'Non Owner' };
      const deniedGet = await GET();
      expect(deniedGet.status).toBe(403);
      const deniedPost = await POST(
        new NextRequest('http://localhost/api/supabase/setup', {
          method: 'POST',
          body: JSON.stringify({ mode: 'dry_run' }),
        }),
      );
      expect(deniedPost.status).toBe(403);
    }
  });

  it('returns write-only boolean status on GET with zero secret values exposed', async () => {
    process.env.SUPABASE_ACCESS_TOKEN = 'sbp_live_secret_value_never_return';
    const res = await GET();
    expect(res.status).toBe(200);
    const bodyText = await res.text();
    expect(bodyText).not.toContain('sbp_live_secret_value_never_return');
    const json = JSON.parse(bodyText);
    expect(json.projectRef).toBe('lsqijnmotaojauddjkrz');
    expect(json.fields).toHaveLength(4);
    expect(json.fields.find((f: any) => f.key === 'SUPABASE_ACCESS_TOKEN')?.configured).toBe(true);
  });

  it('validates empty save payloads, unknown DELETE keys, and push confirmation phrase', async () => {
    const emptySave = await POST(
      new NextRequest('http://localhost/api/supabase/setup', {
        method: 'POST',
        body: JSON.stringify({ mode: 'save', values: {} }),
      }),
    );
    expect(emptySave.status).toBe(400);

    const badPush = await POST(
      new NextRequest('http://localhost/api/supabase/setup', {
        method: 'POST',
        body: JSON.stringify({ mode: 'push', confirmPhrase: 'wrong phrase' }),
      }),
    );
    expect(badPush.status).toBe(400);

    const missingCredsPush = await POST(
      new NextRequest('http://localhost/api/supabase/setup', {
        method: 'POST',
        body: JSON.stringify({ mode: 'push', confirmPhrase: 'PUSH NEXUS-OS-BUILD' }),
      }),
    );
    expect(missingCredsPush.status).toBe(400);

    const badDel = await DELETE(new NextRequest('http://localhost/api/supabase/setup?key=UNKNOWN_KEY', { method: 'DELETE' }));
    expect(badDel.status).toBe(400);
  });
});
