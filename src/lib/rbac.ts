export type Role = 'owner' | 'admin' | 'manager' | 'supervisor' | 'client' | 'talent';

const rank: Record<Role, number> = { owner: 50, admin: 40, manager: 30, supervisor: 20, talent: 10, client: 10 };

export const atLeast = (role: Role, min: Role) => rank[role] >= rank[min];

export const permissions = {
  'casting.invite': 'manager',
  'campaign.manage': 'manager',
  'attendance.scan': 'supervisor',
  'expense.approve': 'admin',
  'payroll.build': 'admin',
  'payroll.disburse': 'admin',
  'users.manage': 'owner',
  'system.manage': 'admin',
} as const satisfies Record<string, Role>;

export type Permission = keyof typeof permissions;
export const can = (role: Role, p: Permission) => atLeast(role, permissions[p]);

