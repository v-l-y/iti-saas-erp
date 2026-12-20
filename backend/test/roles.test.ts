import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeWorld, uniq } from './helpers.js';

let w: Awaited<ReturnType<typeof makeWorld>>;
beforeAll(async () => { w = await makeWorld(); });
afterAll(async () => w?.app.close());

describe('custom roles and permission overrides', () => {
  it('returns each membership with its effective permissions in /auth/me', async () => {
    const { orgId, token } = await w.onboard();
    const inst = await w.addInstitute(orgId, token);
    const clerk = await w.inviteAndAccept(orgId, token, 'CLERK', inst);
    const me = (await w.inject('GET', '/auth/me', clerk.token)).json();
    expect(me.memberships[0].permissions).toContain('admission.manage');
    expect(me.memberships[0].permissions).not.toContain('fees.collect');
  });

  it('creates, uses, edits and deletes a custom role', async () => {
    const { orgId, token } = await w.onboard();
    const inst = await w.addInstitute(orgId, token);
    const code = `CASHIER_${uniq().toUpperCase()}`.slice(0, 40);
    const created = await w.inject('POST', `/orgs/${orgId}/roles`, token, { code, name: 'Cashier', scope: 'INSTITUTE', permissions: ['institute.view', 'fees.view', 'fees.collect'] });
    expect(created.statusCode, created.body).toBe(201);
    const roleId = created.json().roleId;

    const list = (await w.inject('GET', `/orgs/${orgId}/roles`, token)).json();
    expect(list.roles.find((r: { code: string }) => r.code === code)).toMatchObject({ custom: true, permissions: ['fees.collect', 'fees.view', 'institute.view'] });
    expect(list.permissions.length).toBeGreaterThan(20);

    const cashier = await w.inviteAndAccept(orgId, token, code, inst);
    const me = (await w.inject('GET', '/auth/me', cashier.token)).json();
    expect(me.memberships[0].role.code).toBe(code);
    expect(me.memberships[0].permissions).toEqual(['fees.collect', 'fees.view', 'institute.view']);

    const edit = await w.inject('PATCH', `/orgs/${orgId}/roles/${roleId}`, token, { permissions: ['institute.view', 'fees.view'] });
    expect(edit.statusCode, edit.body).toBe(200);
    const me2 = (await w.inject('GET', '/auth/me', cashier.token)).json();
    expect(me2.memberships[0].permissions).not.toContain('fees.collect');

    const inUse = await w.inject('DELETE', `/orgs/${orgId}/roles/${roleId}`, token);
    expect(inUse.json().error.code).toBe('ROLE_IN_USE');
  });

  it('refuses built-in codes and editing built-in roles', async () => {
    const { orgId, token } = await w.onboard();
    const res = await w.inject('POST', `/orgs/${orgId}/roles`, token, { code: 'ORG_ADMIN', name: 'Fake admin', scope: 'ORGANIZATION', permissions: [] });
    expect(res.json().error.code).toBe('VALIDATION');
    const roles = (await w.inject('GET', `/orgs/${orgId}/roles`, token)).json().roles;
    const principal = roles.find((r: { code: string }) => r.code === 'PRINCIPAL');
    const edit = await w.inject('PATCH', `/orgs/${orgId}/roles/${principal.id}`, token, { name: 'Boss' });
    expect(edit.statusCode).toBe(404);
  });

  it('never lets someone grant permissions they do not hold', async () => {
    const { orgId, token } = await w.onboard();
    const inst = await w.addInstitute(orgId, token);
    // A custom org-wide role that can manage staff but not fees.
    const code = `HR_${uniq().toUpperCase()}`.slice(0, 40);
    const hrRole = await w.inject('POST', `/orgs/${orgId}/roles`, token, { code, name: 'HR', scope: 'ORGANIZATION', permissions: ['org.view', 'institute.view', 'members.view', 'members.manage'] });
    expect(hrRole.statusCode, hrRole.body).toBe(201);
    const hr = await w.inviteAndAccept(orgId, token, code, null);

    // HR cannot make a role with fee powers ...
    const escalate = await w.inject('POST', `/orgs/${orgId}/roles`, hr.token, { code: `X_${uniq().toUpperCase()}`.slice(0, 40), name: 'Role X', scope: 'ORGANIZATION', permissions: ['fees.approve'] });
    expect(escalate.json().error.code, escalate.body).toBe('CANNOT_GRANT');
    // ... cannot copy ORG_ADMIN through base_role_code ...
    const viaBase = await w.inject('POST', `/orgs/${orgId}/roles`, hr.token, { code: `Y_${uniq().toUpperCase()}`.slice(0, 40), name: 'Role Y', scope: 'ORGANIZATION', base_role_code: 'ORG_ADMIN' });
    expect(viaBase.json().error.code).toBe('CANNOT_GRANT');
    // ... cannot invite an accountant (fee permissions) ...
    const inv = await w.inject('POST', `/orgs/${orgId}/invitations`, hr.token, { email: `acc-${uniq()}@example.in`, role_code: 'ACCOUNTANT', institute_id: inst });
    expect(inv.json().error.code).toBe('CANNOT_GRANT');
    // ... and cannot grant itself anything.
    const me = (await w.inject('GET', '/auth/me', hr.token)).json();
    const self = await w.inject('PUT', `/orgs/${orgId}/members/${me.memberships[0].membershipId}/permissions`, hr.token, { overrides: [{ permission_code: 'fees.approve', effect: 'GRANT' }] });
    expect(self.statusCode).toBe(403);
  });

  it('applies overrides: DENY removes, GRANT adds, admins are protected', async () => {
    const { orgId, token, adminEmail } = await w.onboard();
    const inst = await w.addInstitute(orgId, token);
    const clerk = await w.inviteAndAccept(orgId, token, 'CLERK', inst);
    const meBefore = (await w.inject('GET', '/auth/me', clerk.token)).json();
    const membershipId = meBefore.memberships[0].membershipId;

    const put = await w.inject('PUT', `/orgs/${orgId}/members/${membershipId}/permissions`, token, {
      overrides: [{ permission_code: 'admission.manage', effect: 'DENY' }, { permission_code: 'fees.collect', effect: 'GRANT' }],
    });
    expect(put.statusCode, put.body).toBe(200);
    const perms = (await w.inject('GET', '/auth/me', clerk.token)).json().memberships[0].permissions;
    expect(perms).toContain('fees.collect');
    expect(perms).not.toContain('admission.manage');
    const read = (await w.inject('GET', `/orgs/${orgId}/members/${membershipId}/permissions`, token)).json();
    expect(read.overrides).toHaveLength(2);

    // A second administrator cannot be given DENY overrides.
    const admin2 = await w.inviteAndAccept(orgId, token, 'ORG_ADMIN', null);
    const a2 = (await w.inject('GET', '/auth/me', admin2.token)).json().memberships[0].membershipId;
    const deny = await w.inject('PUT', `/orgs/${orgId}/members/${a2}/permissions`, token, { overrides: [{ permission_code: 'members.manage', effect: 'DENY' }] });
    expect(deny.json().error.code).toBe('ADMIN_OVERRIDE');
    expect(adminEmail).toContain('@');
  });

  it('keeps custom roles inside their organization', async () => {
    const a = await w.onboard();
    const b = await w.onboard();
    const code = `ONLY_A_${uniq().toUpperCase()}`.slice(0, 40);
    const created = await w.inject('POST', `/orgs/${a.orgId}/roles`, a.token, { code, name: 'Only A', scope: 'ORGANIZATION', permissions: ['org.view'] });
    const roleId = created.json().roleId;
    expect((await w.inject('PATCH', `/orgs/${b.orgId}/roles/${roleId}`, b.token, { name: 'Stolen' })).statusCode).toBe(404);
    expect((await w.inject('DELETE', `/orgs/${a.orgId}/roles/${roleId}`, b.token)).statusCode).toBe(403);
    const inv = await w.inject('POST', `/orgs/${b.orgId}/invitations`, b.token, { email: `x-${uniq()}@example.in`, role_code: code });
    expect(inv.json().error.code).toBe('UNKNOWN_ROLE');
    expect((await w.inject('DELETE', `/orgs/${a.orgId}/roles/${roleId}`, a.token)).statusCode).toBe(204);
  });
});
