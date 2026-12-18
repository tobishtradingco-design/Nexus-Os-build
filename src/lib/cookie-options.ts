import type { NextRequest } from 'next/server';

export interface CookieRequestLike {
  headers: Headers;
  nextUrl?: { protocol?: string };
}

/**
 * True when the incoming request arrived over HTTPS (including reverse proxies like Cloud Run / AI Studio).
 */
export function isHttpsRequest(req: CookieRequestLike): boolean {
  const fwdProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (fwdProto) return fwdProto === 'https';
  if (req.nextUrl?.protocol === 'https:') return true;
  const origin = req.headers.get('origin') ?? req.headers.get('referer') ?? '';
  return origin.toLowerCase().startsWith('https://');
}

/**
 * Produces session cookie attributes that work both in cross-site HTTPS iframes
 * (SameSite=None; Secure; Partitioned) and in plain local HTTP tests (SameSite=Lax).
 */
export function sessionCookieOptions(req: CookieRequestLike | NextRequest, maxAgeSeconds: number) {
  const secure = isHttpsRequest(req);
  return {
    httpOnly: true,
    sameSite: (secure ? 'none' : 'lax') as 'none' | 'lax',
    secure,
    ...(secure ? { partitioned: true } : {}),
    path: '/',
    maxAge: maxAgeSeconds,
  };
}
