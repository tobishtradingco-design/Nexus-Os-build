import 'server-only';
import { logEvent, newCorrelationId, sanitizeErrorMessage } from '@/lib/logger';
import { isValidExternalHttpsUrl } from '@/lib/runtime-config';
import {
  getSecret,
  isProdMockOverrideEnabled,
  resolveActiveEnvironment,
  type SecretEnvironment,
} from '@/modules/secrets/desk';

export type AIProviderId =
  | 'openrouter'
  | 'gemini'
  | 'openai_compatible'
  | 'ollama_local'
  | 'mock';

export type AIAuthMode = 'secrets-desk' | 'mock-demo' | 'env' | 'local-runtime' | 'unset';

export type AIErrorCode =
  | 'OK'
  | 'MISSING_CREDENTIALS'
  | 'MOCK_BLOCKED_IN_PROD'
  | 'INVALID_ENDPOINT'
  | 'LOCAL_AI_BLOCKED_IN_PROD'
  | 'UNAUTHORIZED'
  | 'RATE_LIMITED'
  | 'UPSTREAM_ERROR'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'NETWORK_ERROR';

export interface AIProviderSpec {
  id: AIProviderId;
  label: string;
  description: string;
  defaultModel: string;
  models: readonly string[];
  requiredSecretKeys: readonly string[];
  supportsProd: boolean;
}

export const AI_PROVIDER_CATALOG: readonly AIProviderSpec[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter (Free & Meta Router)',
    description: 'Routes through openrouter/free or curated :free community models with Retry-After and 429 backoff.',
    defaultModel: 'openrouter/free',
    models: [
      'openrouter/free',
      'meta-llama/llama-3.3-70b-instruct:free',
      'google/gemini-2.0-flash-exp:free',
      'deepseek/deepseek-r1:free',
    ],
    requiredSecretKeys: ['OPENROUTER_API_KEY'],
    supportsProd: true,
  },
  {
    id: 'gemini',
    label: 'Google Gemini API',
    description: 'Direct Google AI Studio / Generative Language API handshake using GEMINI_API_KEY.',
    defaultModel: 'gemini-2.5-flash',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    requiredSecretKeys: ['GEMINI_API_KEY'],
    supportsProd: true,
  },
  {
    id: 'openai_compatible',
    label: 'OpenAI-Compatible OSS Endpoint',
    description: 'Custom HTTPS inference gateway (Groq, Together, Fireworks, Mistral, DeepSeek) via AI_BASE_URL + AI_API_KEY.',
    defaultModel: 'llama-3.3-70b-versatile',
    models: [
      'llama-3.3-70b-versatile',
      'mistral-small-latest',
      'deepseek-chat',
    ],
    requiredSecretKeys: ['AI_API_KEY', 'AI_BASE_URL'],
    supportsProd: true,
  },
  {
    id: 'ollama_local',
    label: 'Local Runtime (Ollama)',
    description: 'Zero-key loopback inference against 127.0.0.1:11434 (blocked in prod unless ALLOW_LOCAL_AI_IN_PROD=true).',
    defaultModel: 'llama3.2',
    models: ['llama3.2', 'qwen2.5:7b', 'mistral'],
    requiredSecretKeys: ['OLLAMA_BASE_URL'],
    supportsProd: false,
  },
  {
    id: 'mock',
    label: 'Local Mock AI Simulator',
    description: 'Instant synthetic responder for offline UI/dev demos. Blocked in prod unless ALLOW_PROD_MOCK_SECRETS=true.',
    defaultModel: 'nexpulse-mock-v1',
    models: ['nexpulse-mock-v1'],
    requiredSecretKeys: [],
    supportsProd: false,
  },
] as const;

export function isLoopbackHttpUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return host === '127.0.0.1' || host === 'localhost' || host === '::1';
  } catch {
    return false;
  }
}

export interface HandshakeOptions {
  provider: AIProviderId;
  model?: string;
  environment?: SecretEnvironment;
  agencyId?: string;
  timeoutMs?: number;
  maxRetries?: number;
  signal?: AbortSignal;
  probePrompt?: string;
  fetchImpl?: typeof fetch;
}

export interface HandshakeResult {
  ok: boolean;
  provider: AIProviderId;
  model: string;
  authMode: AIAuthMode;
  latencyMs: number;
  httpStatus: number | null;
  attempts: number;
  errorCode: AIErrorCode;
  message: string;
  correlationId: string;
  previewText?: string;
}

function clampTimeout(ms?: number): number {
  if (!Number.isFinite(ms)) return 8000;
  return Math.max(500, Math.min(30_000, Math.floor(ms!)));
}

function clampRetries(n?: number): number {
  if (!Number.isFinite(n)) return 2;
  return Math.max(0, Math.min(3, Math.floor(n!)));
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  if (/^\d+$/.test(trimmed)) {
    return Math.min(3000, Math.max(100, Number(trimmed) * 1000));
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.min(3000, Math.max(100, dateMs - Date.now()));
  }
  return null;
}

function computeBackoffMs(attempt: number, retryAfterHeader: string | null): number {
  const fromHeader = parseRetryAfterMs(retryAfterHeader);
  if (fromHeader !== null) return fromHeader;
  const jitter = Math.floor(Math.random() * 120);
  return Math.min(1800, 200 * 2 ** attempt + jitter);
}

async function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function buildAttemptSignal(timeoutMs: number, parent?: AbortSignal) {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const onParentAbort = () => controller.abort();
  if (parent) {
    if (parent.aborted) {
      controller.abort();
    } else {
      parent.addEventListener('abort', onParentAbort, { once: true });
    }
  }

  timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      if (timer) clearTimeout(timer);
      parent?.removeEventListener('abort', onParentAbort);
    },
  };
}

export async function runProviderHandshake(opts: HandshakeOptions): Promise<HandshakeResult> {
  const startedAt = Date.now();
  const correlationId = newCorrelationId();
  const targetEnv = opts.environment ?? resolveActiveEnvironment();
  const spec = AI_PROVIDER_CATALOG.find(p => p.id === opts.provider) ?? AI_PROVIDER_CATALOG[0];
  const model = (opts.model?.trim() || spec.defaultModel).slice(0, 120);
  const timeoutMs = clampTimeout(opts.timeoutMs);
  const maxRetries = clampRetries(opts.maxRetries);
  const fetchFn = opts.fetchImpl ?? fetch;
  const promptText = (opts.probePrompt?.trim() || 'Respond with exactly: OK').slice(0, 300);

  const finish = (res: Omit<HandshakeResult, 'provider' | 'model' | 'latencyMs' | 'correlationId'>): HandshakeResult => {
    const out: HandshakeResult = {
      provider: opts.provider,
      model,
      latencyMs: Math.max(0, Date.now() - startedAt),
      correlationId,
      ...res,
    };
    logEvent(out.ok ? 'info' : 'warn', 'ai.handshake', {
      correlationId,
      provider: out.provider,
      model: out.model,
      authMode: out.authMode,
      ok: out.ok,
      errorCode: out.errorCode,
      httpStatus: out.httpStatus,
      attempts: out.attempts,
      latencyMs: out.latencyMs,
      environment: targetEnv,
    });
    return out;
  };

  // 1. Mock mode guard
  if (opts.provider === 'mock') {
    if (targetEnv === 'prod' && !isProdMockOverrideEnabled()) {
      return finish({
        ok: false,
        authMode: 'unset',
        httpStatus: 403,
        attempts: 1,
        errorCode: 'MOCK_BLOCKED_IN_PROD',
        message: 'Mock AI provider is blocked in production unless ALLOW_PROD_MOCK_SECRETS=true.',
      });
    }
    return finish({
      ok: true,
      authMode: 'mock-demo',
      httpStatus: 200,
      attempts: 1,
      errorCode: 'OK',
      message: 'Synthetic mock AI handshake succeeded in non-production runtime.',
      previewText: 'OK (mock-runtime)',
    });
  }

  // 2. Resolve URL & credentials via central Secrets Desk resolver
  let endpointUrl = '';
  let headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let bodyJson: Record<string, unknown> = {};
  let authMode: AIAuthMode = 'unset';

  if (opts.provider === 'openrouter') {
    const cred = await getSecret('OPENROUTER_API_KEY', { environment: targetEnv, agencyId: opts.agencyId });
    if (!cred.found || !cred.value) {
      return finish({
        ok: false,
        authMode: 'unset',
        httpStatus: null,
        attempts: 0,
        errorCode: 'MISSING_CREDENTIALS',
        message: 'OPENROUTER_API_KEY is not configured in Secrets Desk or environment.',
      });
    }
    if (targetEnv === 'prod' && cred.isMock && !isProdMockOverrideEnabled()) {
      return finish({
        ok: false,
        authMode: 'mock-demo',
        httpStatus: 403,
        attempts: 0,
        errorCode: 'MOCK_BLOCKED_IN_PROD',
        message: 'Mock OpenRouter credentials are blocked in prod.',
      });
    }
    authMode = cred.source;
    endpointUrl = 'https://openrouter.ai/api/v1/chat/completions';
    headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cred.value}`,
      'X-Title': 'Nexpulse Agency OS',
    };
    bodyJson = {
      model,
      messages: [{ role: 'user', content: promptText }],
      max_tokens: 16,
      temperature: 0,
    };
  } else if (opts.provider === 'gemini') {
    const cred = await getSecret('GEMINI_API_KEY', { environment: targetEnv, agencyId: opts.agencyId });
    if (!cred.found || !cred.value) {
      return finish({
        ok: false,
        authMode: 'unset',
        httpStatus: null,
        attempts: 0,
        errorCode: 'MISSING_CREDENTIALS',
        message: 'GEMINI_API_KEY is not configured in Secrets Desk or environment.',
      });
    }
    if (targetEnv === 'prod' && cred.isMock && !isProdMockOverrideEnabled()) {
      return finish({
        ok: false,
        authMode: 'mock-demo',
        httpStatus: 403,
        attempts: 0,
        errorCode: 'MOCK_BLOCKED_IN_PROD',
        message: 'Mock Gemini credentials are blocked in prod.',
      });
    }
    authMode = cred.source;
    const safeModel = encodeURIComponent(model);
    endpointUrl = `https://generativelanguage.googleapis.com/v1beta/models/${safeModel}:generateContent`;
    headers = {
      'Content-Type': 'application/json',
      'x-goog-api-key': cred.value,
    };
    bodyJson = {
      contents: [{ parts: [{ text: promptText }] }],
      generationConfig: { maxOutputTokens: 16, temperature: 0 },
    };
  } else if (opts.provider === 'openai_compatible') {
    const [keyRes, baseRes] = await Promise.all([
      getSecret('AI_API_KEY', { environment: targetEnv, agencyId: opts.agencyId }),
      getSecret('AI_BASE_URL', { environment: targetEnv, agencyId: opts.agencyId }),
    ]);
    if (!keyRes.found || !keyRes.value || !baseRes.found || !baseRes.value) {
      return finish({
        ok: false,
        authMode: 'unset',
        httpStatus: null,
        attempts: 0,
        errorCode: 'MISSING_CREDENTIALS',
        message: 'AI_API_KEY and AI_BASE_URL must both be configured.',
      });
    }
    if (!isValidExternalHttpsUrl(baseRes.value)) {
      return finish({
        ok: false,
        authMode: keyRes.source,
        httpStatus: null,
        attempts: 0,
        errorCode: 'INVALID_ENDPOINT',
        message: 'AI_BASE_URL rejected: must be an external HTTPS endpoint (private/loopback hosts blocked).',
      });
    }
    authMode = keyRes.source;
    endpointUrl = `${baseRes.value.replace(/\/$/, '')}/chat/completions`;
    headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${keyRes.value}`,
    };
    bodyJson = {
      model,
      messages: [{ role: 'user', content: promptText }],
      max_tokens: 16,
      temperature: 0,
    };
  } else if (opts.provider === 'ollama_local') {
    if (targetEnv === 'prod' && process.env.ALLOW_LOCAL_AI_IN_PROD !== 'true') {
      return finish({
        ok: false,
        authMode: 'local-runtime',
        httpStatus: 403,
        attempts: 0,
        errorCode: 'LOCAL_AI_BLOCKED_IN_PROD',
        message: 'Local Ollama runtime is disabled in production unless ALLOW_LOCAL_AI_IN_PROD=true.',
      });
    }
    const baseRes = await getSecret('OLLAMA_BASE_URL', { environment: targetEnv, agencyId: opts.agencyId });
    const rawBase = baseRes.value?.trim() || 'http://127.0.0.1:11434';
    if (!isLoopbackHttpUrl(rawBase)) {
      return finish({
        ok: false,
        authMode: 'local-runtime',
        httpStatus: null,
        attempts: 0,
        errorCode: 'INVALID_ENDPOINT',
        message: 'OLLAMA_BASE_URL must target localhost or 127.0.0.1.',
      });
    }
    authMode = 'local-runtime';
    endpointUrl = `${rawBase.replace(/\/$/, '')}/v1/chat/completions`;
    bodyJson = {
      model,
      messages: [{ role: 'user', content: promptText }],
      max_tokens: 16,
      stream: false,
    };
  }

  // 3. Execute with bounded retries + timeout + abort safety
  let lastHttpStatus: number | null = null;
  let lastErrorCode: AIErrorCode = 'NETWORK_ERROR';
  let lastMessage = 'Handshake failed.';
  let attempts = 0;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (opts.signal?.aborted) {
      return finish({
        ok: false,
        authMode,
        httpStatus: lastHttpStatus,
        attempts: attempts || 1,
        errorCode: 'ABORTED',
        message: 'Handshake request was aborted by caller.',
      });
    }

    attempts = attempt + 1;
    const guardSignal = buildAttemptSignal(timeoutMs, opts.signal);

    try {
      const response = await fetchFn(endpointUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(bodyJson),
        signal: guardSignal.signal,
      });

      lastHttpStatus = response.status;
      const json = await response.json().catch(() => null) as Record<string, any> | null;

      if (response.ok) {
        const preview =
          json?.choices?.[0]?.message?.content ??
          json?.candidates?.[0]?.content?.parts?.[0]?.text ??
          'OK';
        return finish({
          ok: true,
          authMode,
          httpStatus: response.status,
          attempts,
          errorCode: 'OK',
          message: `Handshake verified (${spec.label} · ${model}) in ${attempts} attempt(s).`,
          previewText: String(preview).trim().slice(0, 120),
        });
      }

      const rawErrMsg =
        json?.error?.message ??
        json?.message ??
        `Provider returned HTTP ${response.status}`;

      if (response.status === 401 || response.status === 403 || response.status === 400 || response.status === 404) {
        return finish({
          ok: false,
          authMode,
          httpStatus: response.status,
          attempts,
          errorCode: response.status === 401 || response.status === 403 ? 'UNAUTHORIZED' : 'UPSTREAM_ERROR',
          message: sanitizeErrorMessage(rawErrMsg),
        });
      }

      const retryable = response.status === 429 || response.status >= 500;
      lastErrorCode = response.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_ERROR';
      lastMessage = response.status === 429
        ? `Rate limited (HTTP 429) by ${spec.label}. ${sanitizeErrorMessage(rawErrMsg)}`
        : sanitizeErrorMessage(rawErrMsg);

      if (retryable && attempt < maxRetries) {
        const backoffMs = computeBackoffMs(attempt, response.headers.get('retry-after'));
        await sleepWithAbort(backoffMs, opts.signal);
        continue;
      }

      return finish({
        ok: false,
        authMode,
        httpStatus: response.status,
        attempts,
        errorCode: lastErrorCode,
        message: lastMessage,
      });
    } catch (err: any) {
      if (opts.signal?.aborted) {
        return finish({
          ok: false,
          authMode,
          httpStatus: lastHttpStatus,
          attempts,
          errorCode: 'ABORTED',
          message: 'Handshake request was aborted by caller.',
        });
      }

      const isTimeout = guardSignal.didTimeout() || err?.name === 'TimeoutError';
      lastErrorCode = isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR';
      lastMessage = isTimeout
        ? `Provider timed out after ${timeoutMs}ms (${spec.label}).`
        : `Network failure reaching ${spec.label}: ${sanitizeErrorMessage(err)}`;

      if (attempt < maxRetries) {
        const backoffMs = computeBackoffMs(attempt, null);
        await sleepWithAbort(backoffMs, opts.signal);
        continue;
      }
    } finally {
      guardSignal.cleanup();
    }
  }

  return finish({
    ok: false,
    authMode,
    httpStatus: lastHttpStatus,
    attempts,
    errorCode: lastErrorCode,
    message: lastMessage,
  });
}

export async function getAiProviderReadiness(agencyId?: string) {
  const activeEnv = resolveActiveEnvironment();
  const [orKey, gemKey, aiKey, aiBase, ollamaBase] = await Promise.all([
    getSecret('OPENROUTER_API_KEY', { environment: activeEnv, agencyId }),
    getSecret('GEMINI_API_KEY', { environment: activeEnv, agencyId }),
    getSecret('AI_API_KEY', { environment: activeEnv, agencyId }),
    getSecret('AI_BASE_URL', { environment: activeEnv, agencyId }),
    getSecret('OLLAMA_BASE_URL', { environment: activeEnv, agencyId }),
  ]);

  const statusMap: Record<AIProviderId, { configured: boolean; authMode: AIAuthMode; isMock: boolean }> = {
    openrouter: { configured: orKey.found, authMode: orKey.source, isMock: orKey.isMock },
    gemini: { configured: gemKey.found, authMode: gemKey.source, isMock: gemKey.isMock },
    openai_compatible: {
      configured: aiKey.found && aiBase.found,
      authMode: aiKey.source,
      isMock: aiKey.isMock || aiBase.isMock,
    },
    ollama_local: {
      configured: activeEnv !== 'prod' || process.env.ALLOW_LOCAL_AI_IN_PROD === 'true',
      authMode: ollamaBase.found ? 'local-runtime' : 'local-runtime',
      isMock: false,
    },
    mock: {
      configured: activeEnv !== 'prod' || isProdMockOverrideEnabled(),
      authMode: 'mock-demo',
      isMock: true,
    },
  };

  return AI_PROVIDER_CATALOG.map(spec => ({
    ...spec,
    ...statusMap[spec.id],
  }));
}
