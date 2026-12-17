import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { createServiceClient } from '@/lib/db.server';
import {
  clearRuntimeIntegrationValue,
  generateServerSecretForKey,
  getIntegrationStatuses,
  runtimeConfigEnabled,
  setRuntimeIntegrationValues,
} from '@/lib/runtime-config';

const updateSchema = z.object({
  values: z.record(z.string().max(4096)).optional(),
  generateKey: z.string().max(64).optional(),
}).refine(v => v.values || v.generateKey, 'Nothing to update');

const disabled = () => NextResponse.json({ error: 'Runtime configuration is disabled here; set these values in the deployment environment.' }, { status: 403 });

/** Integration status for the Settings page. Secret values are never returned, only whether they are set. */
export async function GET() {
  const g = await guard('users.manage');
  if (g.error) return g.error;
  return NextResponse.json({ runtimeEditable: runtimeConfigEnabled(), fields: getIntegrationStatuses() });
}

export async function POST(req: NextRequest) {
  const g = await guard('users.manage');
  if (g.error) return g.error;
  const parsed = updateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  if (!runtimeConfigEnabled()) return disabled();

  const changed: string[] = [];
  if (parsed.data.generateKey) {
    if (!generateServerSecretForKey(parsed.data.generateKey)) return NextResponse.json({ error: 'Key cannot be auto-generated' }, { status: 400 });
    changed.push(parsed.data.generateKey);
  }
  if (parsed.data.values) changed.push(...setRuntimeIntegrationValues(parsed.data.values));
  if (!changed.length) return NextResponse.json({ error: 'No editable keys supplied' }, { status: 400 });

  // Only key names are logged, never values.
  await createServiceClient().from('audit_log').insert({
    agency_id: g.user.agencyId, actor_id: g.user.id, action: 'integrations.updated', entity_type: 'agency', entity_id: g.user.agencyId, metadata: { keys: changed },
  });
  return NextResponse.json({ ok: true, updated: changed, runtimeEditable: true, fields: getIntegrationStatuses() });
}

export async function DELETE(req: NextRequest) {
  const g = await guard('users.manage');
  if (g.error) return g.error;
  if (!runtimeConfigEnabled()) return disabled();
  const key = req.nextUrl.searchParams.get('key') ?? '';
  if (!clearRuntimeIntegrationValue(key)) return NextResponse.json({ error: 'Only runtime-configured keys can be cleared here' }, { status: 400 });
  await createServiceClient().from('audit_log').insert({
    agency_id: g.user.agencyId, actor_id: g.user.id, action: 'integrations.cleared', entity_type: 'agency', entity_id: g.user.agencyId, metadata: { key },
  });
  return NextResponse.json({ ok: true, runtimeEditable: true, fields: getIntegrationStatuses() });
}
