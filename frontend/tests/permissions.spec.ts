import { beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { roleHasPermission } from '../src/auth/permissions';
import { useAuthStore } from '../src/stores/auth';
import { membership } from './helpers';

describe('built-in role permission matrix', () => {
  it('matches docs/ROLES_AND_PERMISSIONS.md for each built-in role', () => {
    expect(roleHasPermission('ORG_ADMIN', 'org.manage')).toBe(true);
    expect(roleHasPermission('ORG_ADMIN', 'institute.manage')).toBe(true);
    expect(roleHasPermission('ORG_ADMIN', 'fees.approve')).toBe(true);

    expect(roleHasPermission('ORG_VIEWER', 'org.view')).toBe(true);
    expect(roleHasPermission('ORG_VIEWER', 'members.view')).toBe(true);
    expect(roleHasPermission('ORG_VIEWER', 'org.manage')).toBe(false);
    expect(roleHasPermission('ORG_VIEWER', 'setup.manage')).toBe(false);

    expect(roleHasPermission('PRINCIPAL', 'org.view')).toBe(true);
    expect(roleHasPermission('PRINCIPAL', 'institute.manage')).toBe(false);
    expect(roleHasPermission('PRINCIPAL', 'org.manage')).toBe(false);
    expect(roleHasPermission('PRINCIPAL', 'members.manage')).toBe(true);
    expect(roleHasPermission('PRINCIPAL', 'setup.manage')).toBe(true);
    expect(roleHasPermission('PRINCIPAL', 'fees.approve')).toBe(true);

    expect(roleHasPermission('ACCOUNTANT', 'fees.manage')).toBe(true);
    expect(roleHasPermission('ACCOUNTANT', 'fees.collect')).toBe(true);
    expect(roleHasPermission('ACCOUNTANT', 'fees.approve')).toBe(false);
    expect(roleHasPermission('ACCOUNTANT', 'setup.manage')).toBe(false);
    expect(roleHasPermission('ACCOUNTANT', 'members.view')).toBe(false);

    expect(roleHasPermission('CLERK', 'admission.manage')).toBe(true);
    expect(roleHasPermission('CLERK', 'setup.manage')).toBe(false);
    expect(roleHasPermission('CLERK', 'fees.view')).toBe(true);

    expect(roleHasPermission('INSTRUCTOR', 'training.manage')).toBe(true);
    expect(roleHasPermission('INSTRUCTOR', 'admission.manage')).toBe(false);
    expect(roleHasPermission('INSTRUCTOR', 'fees.view')).toBe(false);
  });

});

describe('custom roles', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('uses the permissions /auth/me returns, so custom roles and overrides work', () => {
    const auth = useAuthStore();
    auth.memberships = [
      membership({
        membershipId: 9,
        institute: { id: 5, name: 'Govt ITI Patna' },
        role: { code: 'CASHIER', name: 'Cashier' },
        permissions: ['institute.view', 'fees.view', 'fees.collect'],
      }),
    ];
    auth.activeOrgId = 1;
    expect(auth.canInInstitute('fees.collect', 5)).toBe(true);
    expect(auth.canInInstitute('setup.view', 5)).toBe(false);
  });
});

describe('auth store scope and read-only rules', () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it('limits a principal to their institute and hides org-level actions', () => {
    const auth = useAuthStore();
    auth.memberships = [
      membership({
        membershipId: 1,
        organization: { id: 1, name: 'Shiksha Society', status: 'ACTIVE' },
        institute: { id: 5, name: 'Govt ITI Patna' },
        role: { code: 'PRINCIPAL', name: 'Principal' },
      }),
    ];
    auth.activeOrgId = 1;

    expect(auth.orgWide).toBe(false);
    expect(auth.canOrg('org.view')).toBe(false);
    expect(auth.canOrg('institute.manage')).toBe(false);
    expect(auth.canInInstitute('members.manage', 5)).toBe(true);
    expect(auth.canInInstitute('members.manage', 6)).toBe(false);
    expect(auth.canInInstitute('setup.manage', 5)).toBe(true);
    expect(auth.canAnywhere('setup.manage')).toBe(true);
  });

  it('lets an organization admin act organization-wide and inside any institute', () => {
    const auth = useAuthStore();
    auth.memberships = [
      membership({
        membershipId: 1,
        role: { code: 'ORG_ADMIN', name: 'Organization administrator' },
      }),
    ];
    auth.activeOrgId = 1;

    expect(auth.orgWide).toBe(true);
    expect(auth.canOrg('org.manage')).toBe(true);
    expect(auth.canInInstitute('institute.manage', 5)).toBe(true);
    expect(auth.canInInstitute('setup.manage', 5)).toBe(true);
  });

  it('keeps an organization viewer read-only', () => {
    const auth = useAuthStore();
    auth.memberships = [
      membership({
        membershipId: 1,
        role: { code: 'ORG_VIEWER', name: 'Organization viewer' },
      }),
    ];
    auth.activeOrgId = 1;

    expect(auth.canOrg('org.view')).toBe(true);
    expect(auth.canOrg('org.manage')).toBe(false);
    expect(auth.canInInstitute('setup.view', 5)).toBe(true);
    expect(auth.canInInstitute('setup.manage', 5)).toBe(false);
  });

  it('disables writes for suspended or cancelled organizations but keeps views', () => {
    const auth = useAuthStore();
    auth.memberships = [
      membership({
        membershipId: 1,
        organization: { id: 1, name: 'Shiksha Society', status: 'SUSPENDED' },
        role: { code: 'ORG_ADMIN', name: 'Organization administrator' },
      }),
    ];
    auth.activeOrgId = 1;

    expect(auth.readOnly).toBe(true);
    expect(auth.canOrg('org.view')).toBe(true);
    expect(auth.canOrg('org.manage')).toBe(false);
    expect(auth.canInInstitute('setup.view', 5)).toBe(true);
    expect(auth.canInInstitute('setup.manage', 5)).toBe(false);
  });
});
