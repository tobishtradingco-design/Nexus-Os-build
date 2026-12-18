import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { allow } from '@/lib/ratelimit';
import {
  createOrGenerateSecret,
  issueServiceIdentity,
  listSecretInventory,
} from '@/modules/secrets/service';

const createSecretSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('secret'),
    name: z.string().trim().min(3).max(80),
    purpose: z.string().trim().min(3).max(160),
    provider: z.string().trim().min(2).max(40),
    environment: z.enum(['development', 'staging', 'production']),
    scope: z.string().trim().min(2).max(80),
    mode: z.enum(['generate', 'manual']),
    formatPreset: z.enum(['hex-64', 'token-32', 'webhook-secret', 'service-bearer']).optional(),
    rawValue: z.string().optional(),
    expiresInDays: z.number().int().min(1).max(1095).optional(),
    runtimeEnvKey: z.string().optional(),
  }),
  z.object({
    kind: z.literal('service_identity'),
    serviceName: z.string().trim().min(3).max(80),
    permissions: z.array(z.string().min(2)).min(1).max(12),
    scope: z.string().trim().min(2).max(80),
    expiresInDays: z.number().int().min(1).max(365).optional(),
  }),
]);

export async function GET() {
  const g = await guard('secrets.read_metadata');
  if (g.error) return g.error;
  const inventory = await listSecretInventory(g.user.agencyId);
  return NextResponse.json(inventory);
}

export async function POST(req: NextRequest) {
  const g = await guard('secrets.create');
  if (g.error) return g.error;
  if (!(await allow(`admin-secrets-create:${g.user.id}`, 30, 300))) {
    return NextResponse.json({ error: 'Rate limit exceeded for credential creation' }, { status: 429 });
  }

  const parsed = createSecretSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid secret payload' }, { status: 400 });
  }

  try {
    if (parsed.data.kind === 'service_identity') {
      const result = await issueServiceIdentity({
        agencyId: g.user.agencyId,
        actorId: g.user.id,
        serviceName: parsed.data.serviceName,
        permissions: parsed.data.permissions,
        scope: parsed.data.scope,
        expiresInDays: parsed.data.expiresInDays,
      });
      return NextResponse.json({ ok: true, ...result }, { status: 201 });
    }

    const result = await createOrGenerateSecret({
      agencyId: g.user.agencyId,
      actorId: g.user.id,
      name: parsed.data.name,
      purpose: parsed.data.purpose,
      provider: parsed.data.provider,
      environment: parsed.data.environment,
      scope: parsed.data.scope,
      mode: parsed.data.mode,
      formatPreset: parsed.data.formatPreset,
      rawValue: parsed.data.rawValue,
      expiresInDays: parsed.data.expiresInDays,
      runtimeEnvKey: parsed.data.runtimeEnvKey,
    });
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Could not store secret' },
      { status: 400 },
    );
  }
}
