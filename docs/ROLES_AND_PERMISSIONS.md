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

\* PRINCIPAL holds `org.view`, but organization-level checks count only organization-wide
memberships, so it has no effect for an institute principal.

## Scope rules

- An organization-wide role can be granted only by someone with `members.manage` organization-wide.
- An institute role can be granted by someone with `members.manage` in that institute (a principal
  can invite a clerk for their ITI, not an ORG_ADMIN).
- Nobody can revoke their own membership.
- Suspended or cancelled organizations keep `*.view` permissions only.
- Separation of duties: `fees.approve` (approve waivers, refunds, reversals) is not given to
  ACCOUNTANT, who collects money.
