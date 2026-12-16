import { redirect } from 'next/navigation';
import { NextResponse } from 'next/server';
import { createSessionClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/db.server';
import { can, type Permission, type Role } from '@/lib/rbac';

export interface SessionUser { id: string; agencyId: string; role: Role; fullName: string }

export async function getSessionUser(): Promise<SessionUser | null> {
  const supabase = await createSessionClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await createServiceClient().from('users').select('agency_id, role, full_name, active').eq('id', user.id).maybeSingle();
  if (!data || data.active === false) return null;
  return { id: user.id, agencyId: data.agency_id, role: data.role as Role, fullName: data.full_name };
}

/** For server components: send signed-out visitors to the login page instead of crashing on a null user. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  return user;
}

type Guard = { user: SessionUser; error?: undefined } | { user?: undefined; error: NextResponse };

export async function guard(permission: Permission): Promise<Guard> {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ error: 'Unauthenticated' }, { status: 401 }) };
  if (!can(user.role, permission)) return { error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  return { user };
}

