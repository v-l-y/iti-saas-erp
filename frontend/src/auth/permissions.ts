/**
 * Built-in role permission matrix from docs/ROLES_AND_PERMISSIONS.md (seed 001_permissions_roles.sql).
 * Used only to show or hide UI actions; the API always performs the real permission check.
 * Custom organization roles are not returned with their permission list by /auth/me, so the UI is
 * conservative for them (no management actions are shown) while the API remains authoritative.
 */
export const ALL_PERMISSIONS = [
  'org.view',
  'org.manage',
  'institute.view',
  'institute.manage',
  'members.view',
  'members.manage',
  'setup.view',
  'setup.manage',
  'admission.view',
  'admission.manage',
  'admission.approve',
  'fees.view',
  'fees.collect',
  'fees.manage',
  'fees.approve',
  'training.view',
  'training.manage',
  'exam.view',
  'exam.manage',
  'compliance.view',
  'compliance.manage',
  'reports.view',
  'audit.view',
] as const;

export type Permission = (typeof ALL_PERMISSIONS)[number];

const viewPermissions = ALL_PERMISSIONS.filter((p) => p.endsWith('.view'));

export const ROLE_PERMISSIONS: Record<string, ReadonlySet<Permission>> = {
  ORG_ADMIN: new Set(ALL_PERMISSIONS),
  ORG_VIEWER: new Set(viewPermissions),
  PRINCIPAL: new Set(ALL_PERMISSIONS.filter((p) => p !== 'org.manage' && p !== 'institute.manage')),
  ACCOUNTANT: new Set<Permission>([
    'institute.view',
    'setup.view',
    'admission.view',
    'fees.view',
    'fees.collect',
    'fees.manage',
    'reports.view',
  ]),
  CLERK: new Set<Permission>([
    'institute.view',
    'setup.view',
    'admission.view',
    'admission.manage',
    'fees.view',
    'training.view',
    'exam.view',
  ]),
  INSTRUCTOR: new Set<Permission>([
    'institute.view',
    'setup.view',
    'admission.view',
    'training.view',
    'training.manage',
    'exam.view',
  ]),
};

export function roleHasPermission(roleCode: string, permission: Permission): boolean {
  return ROLE_PERMISSIONS[roleCode]?.has(permission) ?? false;
}

export interface RoleOption {
  code: 'ORG_ADMIN' | 'ORG_VIEWER' | 'PRINCIPAL' | 'ACCOUNTANT' | 'CLERK' | 'INSTRUCTOR';
  name: string;
  scope: 'ORGANIZATION' | 'INSTITUTE';
}

/** Built-in roles offered on the invite form. */
export const BUILT_IN_ROLES: RoleOption[] = [
  { code: 'ORG_ADMIN', name: 'Organization administrator', scope: 'ORGANIZATION' },
  { code: 'ORG_VIEWER', name: 'Organization viewer (read-only)', scope: 'ORGANIZATION' },
  { code: 'PRINCIPAL', name: 'Principal', scope: 'INSTITUTE' },
  { code: 'ACCOUNTANT', name: 'Accountant', scope: 'INSTITUTE' },
  { code: 'CLERK', name: 'Office clerk', scope: 'INSTITUTE' },
  { code: 'INSTRUCTOR', name: 'Instructor', scope: 'INSTITUTE' },
];
