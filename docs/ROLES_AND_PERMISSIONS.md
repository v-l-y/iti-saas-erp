# Roles and permissions

Source of truth: `database/seeds/001_permissions_roles.sql`. Update this table when the seed changes.

## Built-in roles

| Role | Scope | For |
|---|---|---|
| ORG_ADMIN | Organization (all ITIs) | Society/trust owner or manager |
| ORG_VIEWER | Organization (all ITIs) | Trustee, auditor — read only |
| PRINCIPAL | One institute | Principal of an ITI |
| ACCOUNTANT | One institute | Fee collection and accounts |
| CLERK | One institute | Admission and office work |
| INSTRUCTOR | One institute | Attendance and assessment |

Organizations can also create their own roles (`roles.organization_id` set) and grant or deny single
permissions to one person (`membership_permission_overrides`; DENY always wins).

## Permission matrix

✓ = granted. Institute roles apply only inside their institute.

| Permission | ORG_ADMIN | ORG_VIEWER | PRINCIPAL | ACCOUNTANT | CLERK | INSTRUCTOR |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| org.view | ✓ | ✓ | ✓* | | | |
| org.manage | ✓ | | | | | |
| institute.view | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| institute.manage | ✓ | | | | | |
| members.view | ✓ | ✓ | ✓ | | | |
| members.manage | ✓ | | ✓ | | | |
| setup.view | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| setup.manage | ✓ | | ✓ | | | |
| admission.view | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| admission.manage | ✓ | | ✓ | | ✓ | |
| admission.approve | ✓ | | ✓ | | | |
| fees.view | ✓ | ✓ | ✓ | ✓ | ✓ | |
| fees.collect | ✓ | | ✓ | ✓ | | |
| fees.manage | ✓ | | ✓ | ✓ | | |
| fees.approve | ✓ | | ✓ | | | |
| training.view | ✓ | ✓ | ✓ | | ✓ | ✓ |
| training.manage | ✓ | | ✓ | | | ✓ |
| exam.view | ✓ | ✓ | ✓ | | ✓ | ✓ |
| exam.manage | ✓ | | ✓ | | | |
| compliance.view | ✓ | ✓ | ✓ | | | |
| compliance.manage | ✓ | | ✓ | | | |
| reports.view | ✓ | ✓ | ✓ | ✓ | | |
| audit.view | ✓ | ✓ | ✓ | | | |

`reports.view` opens the fee reports, `audit.view` the audit log; both show an institute role only its own institute.

\* PRINCIPAL holds `org.view`, but organization-level checks count only organization-wide
memberships, so it has no effect for an institute principal.

## Scope rules

- An organization-wide role can be granted only by someone with `members.manage` organization-wide.
- An institute role can be granted by someone with `members.manage` in that institute (a principal
  can invite a clerk for their ITI, not an ORG_ADMIN).
- Nobody can give a permission they do not hold: an invited role, a custom role and a `GRANT`
  override must all be within the giver's own permissions (`CANNOT_GRANT`).
- Nobody can revoke their own membership or change their own permission overrides.
- Suspended or cancelled organizations keep `*.view` permissions only.
- Separation of duties: `fees.approve` (approve waivers, refunds, reversals) is not given to
  ACCOUNTANT, who collects money. Nobody can approve their own request, whatever their role
  (`SELF_APPROVAL`), so every institute needs at least two people for these.

## Custom roles and per-person overrides

An organization-wide administrator can make its own roles in the web app (**Roles** page, or
`POST /orgs/:orgId/roles`), usually by copying a built-in role and ticking permissions on or off.
A custom role has a scope (one institute or the whole organization) like the built-in ones, and is
offered on the invite form to anyone allowed to give all of its permissions.

For one person, the **Permissions** button on the Staff page sets overrides: *Allow* adds a
permission for that person only; *Block* removes it even if the role has it (a block always wins).
ORG_ADMIN memberships take no overrides; give a narrower role instead. Every change is audited
(`ROLE_CREATED`, `ROLE_UPDATED`, `ROLE_DELETED`, `MEMBERSHIP_PERMISSIONS_UPDATED`).
