export type Role =
  | 'owner'
  | 'super_admin'
  | 'security_admin'
  | 'finance_admin'
  | 'admin'
  | 'manager'
  | 'auditor'
  | 'supervisor'
  | 'client'
  | 'talent';

const rank: Record<Role, number> = {
  owner: 60,
  super_admin: 55,
  security_admin: 45,
  finance_admin: 45,
  admin: 40,
  manager: 30,
  auditor: 25,
  supervisor: 20,
  client: 10,
  talent: 10,
};

export const atLeast = (role: Role, min: Role) => (rank[role] ?? 0) >= (rank[min] ?? 0);

export const permissions = {
  'casting.invite': 'manager',
  'campaign.manage': 'manager',
  'attendance.scan': 'supervisor',
  'expense.approve': 'admin',
  'payroll.build': 'admin',
  'payroll.disburse': 'admin',
  'users.manage': 'owner',
  // Extended Super Admin & Secrets permissions
  'admin.console': 'auditor',
  'audit.read': 'auditor',
  'secrets.read_metadata': 'auditor',
  'secrets.create': 'security_admin',
  'secrets.rotate': 'security_admin',
  'secrets.revoke': 'security_admin',
  'integrations.manage': 'security_admin',
  'roles.manage': 'super_admin',
  'config.publish': 'security_admin',
  'flags.manage': 'super_admin',
  'finance.approve': 'admin',
  'system.restore': 'super_admin',
  'ops.override': 'manager',
} as const satisfies Record<string, Role>;

export type Permission = keyof typeof permissions;

const EXPLICIT_ALLOW: Record<Role, ReadonlySet<Permission>> = {
  owner: new Set(Object.keys(permissions) as Permission[]),
  super_admin: new Set([
    'casting.invite',
    'campaign.manage',
    'attendance.scan',
    'expense.approve',
    'payroll.build',
    'payroll.disburse',
    'users.manage',
    'admin.console',
    'audit.read',
    'secrets.read_metadata',
    'secrets.create',
    'secrets.rotate',
    'secrets.revoke',
    'integrations.manage',
    'roles.manage',
    'config.publish',
    'flags.manage',
    'finance.approve',
    'system.restore',
    'ops.override',
  ]),
  security_admin: new Set([
    // Spec 17.3: Secrets lifecycle, key rotation, security policy; NO automatic right to approve payroll.
    'admin.console',
    'audit.read',
    'secrets.read_metadata',
    'secrets.create',
    'secrets.rotate',
    'secrets.revoke',
    'integrations.manage',
    'config.publish',
  ]),
  finance_admin: new Set([
    'admin.console',
    'audit.read',
    'expense.approve',
    'payroll.build',
    'payroll.disburse',
    'finance.approve',
  ]),
  admin: new Set([
    'casting.invite',
    'campaign.manage',
    'attendance.scan',
    'expense.approve',
    'payroll.build',
    'payroll.disburse',
    'finance.approve',
    'admin.console',
    'audit.read',
    'ops.override',
  ]),
  manager: new Set([
    'casting.invite',
    'campaign.manage',
    'attendance.scan',
    'ops.override',
  ]),
  auditor: new Set([
    'admin.console',
    'audit.read',
    'secrets.read_metadata',
  ]),
  supervisor: new Set(['attendance.scan']),
  client: new Set(),
  talent: new Set(),
};

export const can = (role: Role, p: Permission): boolean => EXPLICIT_ALLOW[role]?.has(p) ?? false;

export function rolePermissions(role: Role): Permission[] {
  return Array.from(EXPLICIT_ALLOW[role] ?? []);
}

export const ALL_ROLES: Role[] = [
  'owner',
  'super_admin',
  'security_admin',
  'finance_admin',
  'admin',
  'manager',
  'auditor',
  'supervisor',
  'client',
  'talent',
];
