import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { can } from '@/lib/rbac';
import { createServiceClient } from '@/lib/db.server';
import { getIntegrationStatuses, runtimeConfigEnabled } from '@/lib/runtime-config';
import SettingsClient from '@/components/SettingsClient';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const user = await requireUser();
  if (!can(user.role, 'users.manage')) redirect('/');

  const { data } = await createServiceClient()
    .from('users')
    .select('id, full_name, email, phone, role, active, created_at')
    .eq('agency_id', user.agencyId)
    .neq('role', 'talent')
    .neq('role', 'client')
    .order('created_at', { ascending: true });

  return (
    <SettingsClient
      initialFields={getIntegrationStatuses()}
      initialUsers={(data ?? []) as Array<{ id: string; full_name: string; email: string | null; phone: string | null; role: string; active: boolean }>}
      initialRuntimeEditable={runtimeConfigEnabled()}
      currentUserId={user.id}
    />
  );
}
