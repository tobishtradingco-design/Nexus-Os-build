import type { Handler, MockResult } from './mock-db';

/**
 * Lets the real guard() run against the mock db: the session client reports the signed-in user, and the users.select
 * made by getSessionUser (columns 'agency_id, role, full_name, active') answers with the caller's profile. Any other
 * users.select falls through to `rest`, numbered from 1.
 */
export function sessionUsers(profile: { role: string; agency_id?: string; full_name?: string; active?: boolean } | null, rest?: Handler): Handler {
  let n = 0;
  return ({ args }) => {
    if (args[0] === 'agency_id, role, full_name, active') return { data: profile ? { agency_id: 'ag1', full_name: 'Caller', active: true, ...profile } : null };
    n += 1;
    const r: MockResult | undefined = typeof rest === 'function' ? rest({ n, args }) : rest;
    return r ?? { data: null };
  };
}
