import 'server-only';
import crypto from 'crypto';
import { redactSensitiveFields } from '@/modules/secrets/crypto';

export type LogLevel = 'info' | 'warn' | 'error';

export function newCorrelationId(): string {
  return crypto.randomUUID();
}

export function sanitizeErrorMessage(err: unknown): string {
  if (!err) return 'Unknown error';
  const raw = err instanceof Error ? err.message : String(err);
  // Strip any bearer tokens or query secrets from error strings
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/(key|token|secret|password)=([^&\s]+)/gi, '$1=[REDACTED]')
    .slice(0, 400);
}

export function logEvent(
  level: LogLevel,
  event: string,
  meta: Record<string, unknown> = {},
): string {
  const correlationId = typeof meta.correlationId === 'string' && meta.correlationId
    ? meta.correlationId
    : newCorrelationId();

  const payload = redactSensitiveFields({
    ts: new Date().toISOString(),
    level,
    event,
    correlationId,
    ...meta,
  });

  const line = JSON.stringify(payload);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);

  return correlationId;
}
