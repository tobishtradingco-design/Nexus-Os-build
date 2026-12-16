import { createBrowserClient } from '@supabase/ssr';

export function createClient() {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    return {
      auth: {
        async signInWithPassword({ email, password }: { email: string; password: string }) {
          const res = await fetch('/api/demo-auth', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email, password }),
          });
          return res.ok ? { data: { user: await res.json() }, error: null } : { data: { user: null }, error: { message: 'Invalid credentials' } };
        },
        async signOut() {
          await fetch('/api/auth/logout', { method: 'POST' });
          return { error: null };
        },
      },
    } as any;
  }
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
}
