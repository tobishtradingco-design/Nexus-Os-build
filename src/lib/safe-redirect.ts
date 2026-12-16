/** Returns a same-site path, or "/" for anything that could leave the site. */
export function safeNext(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || /[\\\u0000-\u001f]/.test(raw)) return '/';
  try {
    const u = new URL(raw, 'http://internal.invalid');
    return u.host === 'internal.invalid' ? `${u.pathname}${u.search}` : '/';
  } catch { return '/'; }
}

