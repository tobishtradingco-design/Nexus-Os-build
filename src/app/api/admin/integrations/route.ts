import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import {
  clearRuntimeIntegrationValue,
  generateServerSecretForKey,
  getIntegrationStatuses,
  INTEGRATION_CATALOG,
  setRuntimeIntegrationValues,
} from '@/lib/runtime-config';
import { isDemoMode } from '@/lib/mock-supabase';
import { can } from '@/lib/rbac';
import {
  deleteDeskSecret,
  resolveActiveEnvironment,
  SECRET_ENVIRONMENTS,
  upsertDeskSecret,
  warmSecretsCache,
  type SecretEnvironment,
} from '@/modules/secrets/desk';

const updateSchema = z.object({
  values: z.record(z.string().max(4096)).optional(),
  generateKey: z.string().max(64).optional(),
  persistToVault: z.boolean().optional().default(true),
  environment: z.enum(SECRET_ENVIRONMENTS).optional(),
});

const FIELD_BY_KEY = new Map(INTEGRATION_CATALOG.map(f => [f.key, f]));

export async function GET() {
  const g = await guard('integrations.manage');
  if (g.error) return g.error;

  await warmSecretsCache(g.user.agencyId);
  const fields = getIntegrationStatuses();
  return NextResponse.json({
    demoMode: isDemoMode(),
    activeEnvironment: resolveActiveEnvironment(),
    fields,
  });
}

export async function POST(req: NextRequest) {
  const g = await guard('integrations.manage');
  if (g.error) return g.error;

  const body = await req.json().catch(() => null);
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });

  await warmSecretsCache(g.user.agencyId);

  const changed: string[] = [];
  const toPersist: Array<{ key: string; value: string; description: string | null }> = [];

  if (parsed.data.generateKey) {
    if (!generateServerSecretForKey(parsed.data.generateKey)) {
      return NextResponse.json({ error: 'Key cannot be auto-generated' }, { status: 400 });
    }
    changed.push(parsed.data.generateKey);
    const generatedVal = process.env[parsed.data.generateKey]?.trim();
    if (generatedVal) {
      toPersist.push({
        key: parsed.data.generateKey,
        value: generatedVal,
        description: FIELD_BY_KEY.get(parsed.data.generateKey)?.hint ?? 'Server-generated secret',
      });
    }
  }

  if (parsed.data.values) {
    const updatedKeys = setRuntimeIntegrationValues(parsed.data.values);
    changed.push(...updatedKeys);
    for (const k of updatedKeys) {
      const val = parsed.data.values[k]?.trim();
      if (val) {
        toPersist.push({
          key: k,
          value: val,
          description: FIELD_BY_KEY.get(k)?.hint ?? null,
        });
      }
    }
  }

  const persistedKeys: string[] = [];
  let vaultWarning: string | null = null;
  const targetEnv: SecretEnvironment = parsed.data.environment ?? resolveActiveEnvironment();

  if (parsed.data.persistToVault && can(g.user.role, 'secrets.create') && toPersist.length > 0) {
    for (const entry of toPersist) {
      try {
        await upsertDeskSecret({
          agencyId: g.user.agencyId,
          actorId: g.user.id,
          key: entry.key,
          value: entry.value,
          environment: targetEnv,
          isMock: false,
          description: entry.description,
        });
        persistedKeys.push(entry.key);
      } catch (err: any) {
        vaultWarning = err?.message ?? 'Stored in runtime memory only; Secrets Desk encryption unavailable.';
      }
    }
  }

  if (changed.length > 0) {
    await createServiceClient().from('audit_log').insert({
      agency_id: g.user.agencyId,
      actor_id: g.user.id,
      action: 'integrations.updated',
      entity_type: 'agency',
      entity_id: g.user.agencyId,
      metadata: {
        keys: changed,
        persistedToVault: persistedKeys,
        environment: targetEnv,
      },
    });
  }

  return NextResponse.json({
    ok: true,
    updated: changed,
    persistedToVault: persistedKeys,
    vaultWarning,
    demoMode: isDemoMode(),
    activeEnvironment: resolveActiveEnvironment(),
    fields: getIntegrationStatuses(),
  });
}

export async function DELETE(req: NextRequest) {
  const g = await guard('integrations.manage');
  if (g.error) return g.error;

  const key = req.nextUrl.searchParams.get('key') ?? '';
  const clearVault = req.nextUrl.searchParams.get('clearVault') === 'true';
  const envParam = req.nextUrl.searchParams.get('environment');
  const targetEnv: SecretEnvironment =
    envParam && (SECRET_ENVIRONMENTS as readonly string[]).includes(envParam)
      ? (envParam as SecretEnvironment)
      : resolveActiveEnvironment();

  await warmSecretsCache(g.user.agencyId);
  const clearedRuntime = clearRuntimeIntegrationValue(key);
  let clearedVault = false;

  if (clearVault && can(g.user.role, 'secrets.revoke')) {
    const deleted = await deleteDeskSecret({
      agencyId: g.user.agencyId,
      actorId: g.user.id,
      key,
      environment: targetEnv,
    }).catch(() => null);
    clearedVault = Boolean(deleted);
  }

  if (!clearedRuntime && !clearedVault) {
    return NextResponse.json({ error: 'Only runtime or Secrets Desk configured keys can be cleared here' }, { status: 400 });
  }

  await createServiceClient().from('audit_log').insert({
    agency_id: g.user.agencyId,
    actor_id: g.user.id,
    action: 'integrations.cleared',
    entity_type: 'agency',
    entity_id: g.user.agencyId,
    metadata: { key, clearedRuntime, clearedVault, environment: targetEnv },
  });

  return NextResponse.json({
    ok: true,
    demoMode: isDemoMode(),
    activeEnvironment: resolveActiveEnvironment(),
    fields: getIntegrationStatuses(),
  });
}
