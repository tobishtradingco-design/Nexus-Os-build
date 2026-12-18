import { createBrowserClient } from '@supabase/ssr';
import { isSupabaseConfigured } from './demo-config';

export function createClient(forceDemo = false) {
  if (forceDemo || !isSupabaseConfigured()) {
    return {
      auth: {
        async signInWithPassword({ email, password }: { email: string; password: string }) {
          const res = await fetch('/api/demo-auth', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email, password }),
          });
          const data = await res.json().catch(() => ({}));
          return res.ok
            ? { data: { user: data.user ?? data, redirectTo: data.redirectTo }, error: null }
            : { data: { user: null }, error: { message: data?.error || 'Invalid email or password.' } };
        },
        async signOut() {
          await fetch('/api/auth/logout', { method: 'POST' });
          return { error: null };
        },
      },
    } as any;
  }
  const isHttpsBrowser = typeof window !== 'undefined' && window.location.protocol === 'https:';
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    isHttpsBrowser ? { cookieOptions: { sameSite: 'none', secure: true } } : undefined,
  );
}
