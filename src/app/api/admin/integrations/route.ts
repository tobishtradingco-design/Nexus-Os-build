import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import {
  clearRuntimeIntegrationValue,
  generateServerSecretForKey,
  getIntegrationStatuses,
  setRuntimeIntegrationValues,
} from '@/lib/runtime-config';
import { isDemoMode } from '@/lib/mock-supabase';
import { warmSecretsCache } from '@/modules/secrets/desk';

const updateSchema = z.object({
  values: z.record(z.string().max(4096)).optional(),
  generateKey: z.string().max(64).optional(),
});

export async function GET() {
  const g = await guard('users.manage');
  if (g.error) return g.error;

  await warmSecretsCache(g.user.agencyId);
  const fields = getIntegrationStatuses();
  return NextResponse.json({
    demoMode: isDemoMode(),
    fields,
  });
}

export async function POST(req: NextRequest) {
  const g = await guard('users.manage');
  if (g.error) return g.error;

  const body = await req.json().catch(() => null);
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });

  const changed: string[] = [];
  if (parsed.data.generateKey) {
    if (!generateServerSecretForKey(parsed.data.generateKey)) {
      return NextResponse.json({ error: 'Key cannot be auto-generated' }, { status: 400 });
    }
    changed.push(parsed.data.generateKey);
  }
  if (parsed.data.values) {
    changed.push(...setRuntimeIntegrationValues(parsed.data.values));
  }

  if (changed.length > 0) {
    await createServiceClient().from('audit_log').insert({
      agency_id: g.user.agencyId,
      actor_id: g.user.id,
      action: 'integrations.updated',
      entity_type: 'agency',
      entity_id: g.user.agencyId,
      metadata: { keys: changed },
    });
  }

  return NextResponse.json({
    ok: true,
    updated: changed,
    demoMode: isDemoMode(),
    fields: getIntegrationStatuses(),
  });
}

export async function DELETE(req: NextRequest) {
  const g = await guard('users.manage');
  if (g.error) return g.error;

  const key = req.nextUrl.searchParams.get('key') ?? '';
  const cleared = clearRuntimeIntegrationValue(key);
  if (!cleared) {
    return NextResponse.json({ error: 'Only runtime-configured keys can be cleared here' }, { status: 400 });
  }

  await createServiceClient().from('audit_log').insert({
    agency_id: g.user.agencyId,
    actor_id: g.user.id,
    action: 'integrations.cleared',
    entity_type: 'agency',
    entity_id: g.user.agencyId,
    metadata: { key },
  });

  return NextResponse.json({
    ok: true,
    demoMode: isDemoMode(),
    fields: getIntegrationStatuses(),
  });
}
