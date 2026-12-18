import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import {
  applyConfigChange,
  listConfigAndFlags,
  previewConfigChange,
  rollbackConfigChange,
} from '@/modules/admin/service';

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('preview'),
    configKey: z.string().min(3),
    value: z.union([z.number(), z.boolean(), z.string()]),
  }),
  z.object({
    action: z.literal('apply'),
    configKey: z.string().min(3),
    value: z.union([z.number(), z.boolean(), z.string()]),
    environment: z.enum(['development', 'staging', 'production']).default('staging'),
    expectedVersion: z.number().int().min(0).optional(),
    reason: z.string().trim().min(5).max(200),
  }),
  z.object({
    action: z.literal('rollback'),
    configKey: z.string().min(3),
    reason: z.string().trim().min(5).max(200),
  }),
]);

export async function GET() {
  const g = await guard('admin.console');
  if (g.error) return g.error;
  const data = await listConfigAndFlags(g.user.agencyId);
  return NextResponse.json(data);
}

export async function POST(req: NextRequest) {
  const g = await guard('config.publish');
  if (g.error) return g.error;

  const parsed = actionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid configuration request' }, { status: 400 });
  }

  if (parsed.data.action === 'preview') {
    const res = await previewConfigChange(g.user.agencyId, parsed.data.configKey, parsed.data.value);
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
    return NextResponse.json(res);
  }

  if (parsed.data.action === 'rollback') {
    const res = await rollbackConfigChange({
      agencyId: g.user.agencyId,
      actorId: g.user.id,
      configKey: parsed.data.configKey,
      reason: parsed.data.reason,
    });
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
    return NextResponse.json(res);
  }

  const res = await applyConfigChange({
    agencyId: g.user.agencyId,
    actorId: g.user.id,
    configKey: parsed.data.configKey,
    value: parsed.data.value,
    environment: parsed.data.environment,
    expectedVersion: parsed.data.expectedVersion,
    reason: parsed.data.reason,
  });
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json(res);
}
