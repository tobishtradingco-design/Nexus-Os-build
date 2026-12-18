import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { can, ALL_ROLES, rolePermissions } from '@/lib/rbac';
import { createServiceClient } from '@/lib/db.server';
import { listSecretInventory } from '@/modules/secrets/service';
import {
  getAdminOverview,
  listConfigAndFlags,
  listOperationsOversight,
  listSupervisorAssignments,
} from '@/modules/admin/service';
import { isDemoSeedUser } from '@/lib/mock-supabase';
import { listDeskSecrets } from '@/modules/secrets/desk';
import AdminConsoleClient from '@/components/AdminConsoleClient';

export const dynamic = 'force-dynamic';

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string }>;
}) {
  const user = await requireUser();
  if (!can(user.role, 'admin.console')) redirect('/');

  const { section } = await searchParams;
  const db = createServiceClient();

  const [overview, secrets, configFlags, supData, opsData, { data: users }, desk] = await Promise.all([
    getAdminOverview(user.agencyId),
    can(user.role, 'secrets.read_metadata')
      ? listSecretInventory(user.agencyId)
      : Promise.resolve({ rootKeyStatus: null, secrets: [], versions: [], keys: [], serviceIdentities: [] }),
    listConfigAndFlags(user.agencyId),
    can(user.role, 'campaign.manage')
      ? listSupervisorAssignments(user.agencyId)
      : Promise.resolve({ supervisors: [], campaigns: [], assignments: [] }),
    can(user.role, 'ops.override')
      ? listOperationsOversight(user.agencyId)
      : Promise.resolve({ assignments: [] }),
    db.from('users').select('id, full_name, email, phone, role, active, created_at').eq('agency_id', user.agencyId).order('created_at'),
    can(user.role, 'users.manage')
      ? listDeskSecrets({ agencyId: user.agencyId, includeMocks: true }).catch(() => ({ secrets: [] }))
      : Promise.resolve({ secrets: [] }),
  ]);

  const roleMatrix = ALL_ROLES.map(r => ({
    role: r,
    permissions: rolePermissions(r),
  }));

  const taggedUsers = ((users ?? []) as any[]).map(u => ({
    ...u,
    isDemoSeed: isDemoSeedUser({ id: String(u.id) }),
  }));
  const initialMockSecretsCount = (desk.secrets ?? []).filter((s: any) => s.isMock).length;

  return (
    <AdminConsoleClient
      initialSection={section ?? 'overview'}
      currentUser={{ id: user.id, role: user.role, fullName: user.fullName }}
      userPermissions={rolePermissions(user.role)}
      initialOverview={overview}
      initialSecrets={secrets}
      initialConfig={configFlags}
      initialUsers={taggedUsers}
      initialMockSecretsCount={initialMockSecretsCount}
      initialSupervisors={supData}
      initialOps={opsData}
      roleMatrix={roleMatrix}
    />
  );
}
