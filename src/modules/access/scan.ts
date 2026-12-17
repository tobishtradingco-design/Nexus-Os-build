export const SCAN_ROLES = ['supervisor', 'manager', 'admin', 'owner'] as const;

export interface ScanAccess { role: string; assignedToCampaign: boolean; campaignHasSupervisors: boolean }

/** Supervisors see only campaigns they are assigned to. Managers and above see all. Before a campaign has any supervisor
 *  assigned, every supervisor may scan for it, so a new campaign is usable without a setup step. */
export function canScanCampaign(a: ScanAccess): boolean {
  if (!SCAN_ROLES.includes(a.role as any)) return false;
  if (a.role !== 'supervisor') return true;
  return a.assignedToCampaign || !a.campaignHasSupervisors;
}

export function canManageCampaign(role: string): boolean {
  return ['manager', 'admin', 'owner'].includes(role);
}

