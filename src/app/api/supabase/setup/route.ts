import { NextRequest, NextResponse } from 'next/server';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import { isSupabaseConfigured } from '@/lib/demo-config';
import { logEvent, newCorrelationId } from '@/lib/logger';
import {
  clearSetupSecret,
  generateAndSaveRootKey,
  getSetupKeyStatuses,
  isAllowedSetupKey,
  readSetupKeyValuesForCli,
  redactCliOutput,
  saveSetupSecrets,
  setSupabaseLiveAuthFlags,
} from '@/lib/supabase/setup-env';

const execFileAsync = promisify(execFile);
export const dynamic = 'force-dynamic';

const PROJECT_REF = 'lsqijnmotaojauddjkrz';

const postSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('save'),
    generateRootKey: z.boolean().optional(),
    values: z
      .object({
        SUPABASE_ACCESS_TOKEN: z.string().max(512).optional(),
        SUPABASE_SERVICE_ROLE_KEY: z.string().max(1024).optional(),
        SUPABASE_DB_PASSWORD: z.string().max(512).optional(),
        NEXPULSE_ROOT_KEY: z.string().max(512).optional(),
      })
      .optional(),
  }),
  z.object({
    mode: z.literal('dry_run'),
  }),
  z.object({
    mode: z.literal('push'),
    confirmPhrase: z.string().trim(),
    activateLiveAuth: z.boolean().optional(),
  }),
]);

async function runSupabaseCli(args: string[], cliEnv: NodeJS.ProcessEnv, secretsToRedact: string[]) {
  const res = await execFileAsync('npx', ['supabase', ...args], {
    cwd: process.cwd(),
    env: cliEnv,
    timeout: 60_000,
    maxBuffer: 1024 * 1024,
  });
  return redactCliOutput(`${res.stdout ?? ''}\n${res.stderr ?? ''}`.trim(), secretsToRedact);
}

export async function GET() {
  const g = await guard('users.manage');
  if (g.error) return g.error;

  return NextResponse.json(
    {
      projectRef: PROJECT_REF,
      authActive: isSupabaseConfigured(),
      fields: getSetupKeyStatuses(),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST(req: NextRequest) {
  const g = await guard('users.manage');
  if (g.error) return g.error;

  const parsed = postSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid Supabase setup request' }, { status: 400 });
  }

  const correlationId = newCorrelationId();
  const db = createServiceClient();

  if (parsed.data.mode === 'save') {
    try {
      const updatedKeys: string[] = [];
      if (parsed.data.generateRootKey) {
        generateAndSaveRootKey();
        updatedKeys.push('NEXPULSE_ROOT_KEY');
      }
      if (parsed.data.values) {
        const res = saveSetupSecrets(parsed.data.values);
        for (const k of res.updatedKeys) {
          if (!updatedKeys.includes(k)) updatedKeys.push(k);
        }
      }
      if (!updatedKeys.length) {
        return NextResponse.json({ error: 'Enter at least one secret value or generate NEXPULSE_ROOT_KEY.' }, { status: 400 });
      }

      await db.from('audit_log').insert({
        agency_id: g.user.agencyId,
        actor_id: g.user.id,
        action: 'supabase.setup_secrets_updated',
        entity_type: 'agency',
        entity_id: g.user.agencyId,
        metadata: { keys: updatedKeys, correlationId },
      });
      logEvent('info', 'supabase.setup_secrets_updated', { correlationId, keys: updatedKeys });

      return NextResponse.json(
        {
          ok: true,
          updatedKeys,
          authActive: isSupabaseConfigured(),
          fields: getSetupKeyStatuses(),
        },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Failed to save setup secrets' },
        { status: 400 },
      );
    }
  }

  if (parsed.data.mode === 'push' && parsed.data.confirmPhrase !== 'PUSH NEXUS-OS-BUILD') {
    return NextResponse.json(
      { error: 'Type "PUSH NEXUS-OS-BUILD" to confirm remote push.' },
      { status: 400 },
    );
  }

  const vals = readSetupKeyValuesForCli();
  if (!vals.SUPABASE_ACCESS_TOKEN || !vals.SUPABASE_DB_PASSWORD) {
    return NextResponse.json(
      { error: 'Both SUPABASE_ACCESS_TOKEN and SUPABASE_DB_PASSWORD must be saved before running remote sync.' },
      { status: 400 },
    );
  }

  const secretsToRedact = [
    vals.SUPABASE_ACCESS_TOKEN,
    vals.SUPABASE_DB_PASSWORD,
    vals.SUPABASE_SERVICE_ROLE_KEY,
    vals.NEXPULSE_ROOT_KEY,
  ].filter(Boolean);

  const cliEnv: NodeJS.ProcessEnv = {
    ...process.env,
    SUPABASE_ACCESS_TOKEN: vals.SUPABASE_ACCESS_TOKEN,
    SUPABASE_DB_PASSWORD: vals.SUPABASE_DB_PASSWORD,
  };

  try {
    const steps: Array<{ step: string; output: string }> = [];
    const linkOut = await runSupabaseCli(
      ['link', '--project-ref', PROJECT_REF, '--password', vals.SUPABASE_DB_PASSWORD],
      cliEnv,
      secretsToRedact,
    );
    steps.push({ step: 'link', output: linkOut || 'Linked' });

    if (parsed.data.mode === 'dry_run') {
      const dryOut = await runSupabaseCli(
        ['db', 'push', '--yes', '--remote', '--dry-run', '--password', vals.SUPABASE_DB_PASSWORD],
        cliEnv,
        secretsToRedact,
      );
      steps.push({ step: 'db_push_dry_run', output: dryOut || 'Dry-run complete' });
      return NextResponse.json({ ok: true, mode: 'dry_run', steps }, { headers: { 'Cache-Control': 'no-store' } });
    }

    const dbOut = await runSupabaseCli(
      ['db', 'push', '--yes', '--remote', '--password', vals.SUPABASE_DB_PASSWORD],
      cliEnv,
      secretsToRedact,
    );
    steps.push({ step: 'db_push', output: dbOut || 'Migrations applied' });

    const cfgOut = await runSupabaseCli(['config', 'push', '--yes'], cliEnv, secretsToRedact);
    steps.push({ step: 'config_push', output: cfgOut || 'Config pushed' });

    const fnOut = await runSupabaseCli(
      ['functions', 'deploy', 'nexpulse-pulse-sweep', '--no-verify-jwt'],
      cliEnv,
      secretsToRedact,
    );
    steps.push({ step: 'functions_deploy', output: fnOut || 'Edge function deployed' });

    if (parsed.data.activateLiveAuth) {
      setSupabaseLiveAuthFlags(true);
    }

    await db.from('audit_log').insert({
      agency_id: g.user.agencyId,
      actor_id: g.user.id,
      action: 'supabase.remote_pushed',
      entity_type: 'agency',
      entity_id: g.user.agencyId,
      metadata: {
        projectRef: PROJECT_REF,
        activateLiveAuth: Boolean(parsed.data.activateLiveAuth),
        correlationId,
      },
    });
    logEvent('info', 'supabase.remote_pushed', { correlationId, projectRef: PROJECT_REF });

    return NextResponse.json(
      {
        ok: true,
        mode: 'push',
        authActive: isSupabaseConfigured(),
        steps,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err: any) {
    const rawMsg = [err?.message, err?.stdout, err?.stderr].filter(Boolean).join('\n');
    const safeMsg = redactCliOutput(rawMsg || 'Supabase CLI execution failed', secretsToRedact);
    logEvent('warn', 'supabase.remote_sync_failed', { correlationId, mode: parsed.data.mode });
    return NextResponse.json({ error: safeMsg }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const g = await guard('users.manage');
  if (g.error) return g.error;

  const key = req.nextUrl.searchParams.get('key') ?? '';
  if (!isAllowedSetupKey(key)) {
    return NextResponse.json({ error: 'Unknown setup secret key' }, { status: 400 });
  }

  clearSetupSecret(key);
  await createServiceClient().from('audit_log').insert({
    agency_id: g.user.agencyId,
    actor_id: g.user.id,
    action: 'supabase.setup_secret_cleared',
    entity_type: 'agency',
    entity_id: g.user.agencyId,
    metadata: { key },
  });

  return NextResponse.json(
    { ok: true, authActive: isSupabaseConfigured(), fields: getSetupKeyStatuses() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
