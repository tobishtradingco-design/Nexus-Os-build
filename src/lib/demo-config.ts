export const DEMO_COOKIE_NAME = 'nexpulse_demo_user';

/** True when public Nexus-Os-build URL + publishable/anon key are populated in env. */
export function hasSupabaseEndpoint(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

/** True when Supabase Auth & Postgres should actively handle user sessions & queries. */
export function isSupabaseConfigured(): boolean {
  return hasSupabaseEndpoint() && process.env.NEXT_PUBLIC_SUPABASE_AUTH_ACTIVE !== 'false';
}

export function isDemoMode(): boolean {
  return !process.env.VITEST && !isSupabaseConfigured();
}
