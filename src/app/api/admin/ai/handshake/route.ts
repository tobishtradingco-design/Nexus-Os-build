import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guard } from '@/lib/auth';
import { allow } from '@/lib/ratelimit';
import {
  getAiProviderReadiness,
  runProviderHandshake,
  type AIProviderId,
} from '@/modules/ai/router';
import { SECRET_ENVIRONMENTS, type SecretEnvironment } from '@/modules/secrets/desk';
import { recordAdminEvent } from '@/modules/secrets/service';

const providerEnum = z.enum(['openrouter', 'gemini', 'openai_compatible', 'ollama_local', 'mock']);
const envEnum = z.enum(SECRET_ENVIRONMENTS);

const postSchema = z.object({
  provider: providerEnum,
  model: z.string().trim().min(1).max(120).optional(),
  environment: envEnum.optional(),
  timeoutMs: z.number().int().min(500).max(30_000).optional(),
  maxRetries: z.number().int().min(0).max(3).optional(),
});

export async function GET() {
  const g = await guard('secrets.read_metadata');
  if (g.error) return g.error;

  const providers = await getAiProviderReadiness(g.user.agencyId);
  return NextResponse.json(
    { ok: true, providers },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST(req: NextRequest) {
  const g = await guard('secrets.create');
  if (g.error) return g.error;

  if (!(await allow(`ai_handshake:${g.user.id}`, 30, 60))) {
    return NextResponse.json(
      { error: 'Too many AI handshake requests; wait a minute.' },
      { status: 429 },
    );
  }

  const rawText = await req.text().catch(() => '');
  if (rawText.length > 16_384) {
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
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid handshake parameters' },
      { status: 400 },
    );
  }

  const provider: AIProviderId = parsed.data.provider;
  const environment: SecretEnvironment | undefined = parsed.data.environment;

  const result = await runProviderHandshake({
    provider,
    model: parsed.data.model,
    environment,
    agencyId: g.user.agencyId,
    timeoutMs: parsed.data.timeoutMs,
    maxRetries: parsed.data.maxRetries,
    signal: req.signal,
  });

  try {
    await recordAdminEvent({
      agencyId: g.user.agencyId,
      actorId: g.user.id,
      action: 'ai.handshake_tested',
      targetType: 'ai_provider',
      targetId: provider,
      scope: environment ?? 'active',
      metadata: {
        provider: result.provider,
        model: result.model,
        authMode: result.authMode,
        ok: result.ok,
        errorCode: result.errorCode,
        httpStatus: result.httpStatus,
        attempts: result.attempts,
        latencyMs: result.latencyMs,
      },
    });
  } catch {
    // Allow isolated tests without audit table side effects failing response
  }

  const status = result.errorCode === 'RATE_LIMITED' ? 429 : 200;
  return NextResponse.json(
    { ok: result.ok, result },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}
