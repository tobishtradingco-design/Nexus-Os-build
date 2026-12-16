import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { createServiceClient } from '@/lib/db.server';
import { getIntegrationStatuses } from '@/lib/runtime-config';
import { isDemoMode } from '@/lib/mock-supabase';
import SettingsClient from '@/components/SettingsClient';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const user = await requireUser();
  if (!can(user.role, 'users.manage')) redirect('/');

  const { data } = await createServiceClient()
    .from('users')
    .select('id, full_name, email, phone, role, active, created_at')
    .eq('agency_id', user.agencyId)
    .order('created_at', { ascending: true });

  return (
    <SettingsClient
      initialFields={getIntegrationStatuses()}
      initialUsers={(data ?? []) as any[]}
      initialDemoMode={isDemoMode()}
      currentUserId={user.id}
    />
  );
}
