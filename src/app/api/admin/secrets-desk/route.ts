import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { allow } from '@/lib/ratelimit';
import { maskSecretFingerprint } from '@/modules/secrets/crypto';
import {
  clearMockSecrets,
  deleteDeskSecret,
  getSecret,
  listDeskSecrets,
  SECRET_ENVIRONMENTS,
  SECRET_KEY_REGEX,
  seedMockSecrets,
  upsertDeskSecret,
  validateSecretKey,
  type SecretEnvironment,
} from '@/modules/secrets/desk';

const envEnum = z.enum(SECRET_ENVIRONMENTS);

const postSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('upsert'),
    key: z.string().trim().regex(SECRET_KEY_REGEX, 'Key must be UPPERCASE_SNAKE_CASE (e.g. STRIPE_API_KEY)'),
    value: z.string().trim().min(1, 'Secret value is required').max(8192),
    environment: envEnum,
    isMock: z.boolean().optional().default(false),
    description: z.string().max(400).nullable().optional(),
  }),
  z.object({
    action: z.literal('seed_mocks'),
  }),
  z.object({
    action: z.literal('clear_mocks'),
  }),
  z.object({
    action: z.literal('test_resolve'),
    key: z.string().trim().min(2).max(64),
    environment: envEnum.optional(),
    allowMock: z.boolean().optional(),
  }),
]);

export async function GET(req: NextRequest) {
  const g = await guard('secrets.read_metadata');
  if (g.error) return g.error;

  const envParam = req.nextUrl.searchParams.get('environment');
  const includeMocksParam = req.nextUrl.searchParams.get('includeMocks');
  const environment = envParam && (SECRET_ENVIRONMENTS as readonly string[]).includes(envParam)
    ? (envParam as SecretEnvironment)
    : undefined;
  const includeMocks = includeMocksParam === 'false' ? false : true;

  const data = await listDeskSecrets({
    agencyId: g.user.agencyId,
    environment,
    includeMocks,
  });

  return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  const g = await guard('secrets.create');
  if (g.error) return g.error;

  if (!(await allow(`secrets_desk:write:${g.user.id}`, 60, 60))) {
    return NextResponse.json({ error: 'Too many secrets requests; slow down.' }, { status: 429 });
  }

  const rawText = await req.text().catch(() => '');
  if (rawText.length > 65_536) {
    return NextResponse.json({ error: 'Request payload too large' }, { status: 413 });
  }
  let rawBody: unknown = null;
  try {
    rawBody = rawText ? JSON.parse(rawText) : null;
  } catch {
    return NextResponse.json({ error: 'Malformed JSON body' }, { status: 400 });
  }

  const parsed = postSchema.safeParse(rawBody);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json(
      { error: issue?.message ?? 'Invalid Secrets Desk payload' },
      { status: 400 },
    );
  }

  const body = parsed.data;

  if (body.action === 'upsert') {
    const targetEnv: SecretEnvironment = body.environment;
    try {
      const secret = await upsertDeskSecret({
        agencyId: g.user.agencyId,
        actorId: g.user.id,
        key: body.key,
        value: body.value,
        environment: targetEnv,
        isMock: body.isMock,
        description: body.description ?? null,
      });
      return NextResponse.json({ ok: true, secret }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
    } catch (err: any) {
      return NextResponse.json({ error: err?.message ?? 'Failed to store secret' }, { status: 400 });
    }
  }

  if (body.action === 'seed_mocks') {
    try {
      const res = await seedMockSecrets({ agencyId: g.user.agencyId, actorId: g.user.id });
      return NextResponse.json({
        ok: true,
        seededCount: res.seeded.length,
        seeded: res.seeded,
        skippedExistingReal: res.skippedExistingReal,
      }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (err: any) {
      return NextResponse.json({ error: err?.message ?? 'Seed blocked' }, { status: 403 });
    }
  }

  if (body.action === 'clear_mocks') {
    const res = await clearMockSecrets({ agencyId: g.user.agencyId, actorId: g.user.id });
    return NextResponse.json({ ok: true, ...res }, { headers: { 'Cache-Control': 'no-store' } });
  }

  // test_resolve (never returns raw secret value)
  const keyCheck = validateSecretKey(body.key);
  if (!keyCheck.ok) {
    return NextResponse.json({ error: keyCheck.error }, { status: 400 });
  }
  const targetEnv: SecretEnvironment | undefined = body.environment;
  const resolved = await getSecret(keyCheck.key, {
    agencyId: g.user.agencyId,
    environment: targetEnv,
    allowMock: body.allowMock,
  });

  return NextResponse.json({
    ok: true,
    resolution: {
      key: resolved.key,
      found: resolved.found,
      source: resolved.source,
      environment: resolved.environment,
      isMock: resolved.isMock,
      secretId: resolved.secretId,
      maskedPreview: resolved.found && resolved.value ? maskSecretFingerprint(resolved.value) : null,
    },
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function DELETE(req: NextRequest) {
  const g = await guard('secrets.revoke');
  if (g.error) return g.error;

  if (!(await allow(`secrets_desk:delete:${g.user.id}`, 60, 60))) {
    return NextResponse.json({ error: 'Too many delete requests; slow down.' }, { status: 429 });
  }

  const sp = req.nextUrl.searchParams;
  let id = sp.get('id') ?? undefined;
  let key = sp.get('key') ?? undefined;
  let env = sp.get('environment') ?? undefined;

  if (!id && !key) {
    const body = await req.json().catch(() => null);
    if (body && typeof body === 'object') {
      id = typeof body.id === 'string' ? body.id : undefined;
      key = typeof body.key === 'string' ? body.key : undefined;
      env = typeof body.environment === 'string' ? body.environment : undefined;
    }
  }

  if (!id && (!key || !env)) {
    return NextResponse.json({ error: 'Provide either id or (key + environment) to delete.' }, { status: 400 });
  }

  if (env && !(SECRET_ENVIRONMENTS as readonly string[]).includes(env)) {
    return NextResponse.json({ error: 'Invalid environment.' }, { status: 400 });
  }

  const deleted = await deleteDeskSecret({
    agencyId: g.user.agencyId,
    actorId: g.user.id,
    id,
    key,
    environment: env as SecretEnvironment | undefined,
  });

  if (!deleted) {
    return NextResponse.json({ error: 'Secret not found.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true, deleted });
}
