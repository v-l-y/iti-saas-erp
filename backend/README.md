# Backend

Node.js 22 + TypeScript, Fastify 5, Kysely on MySQL 8. The database schema in
`../database/schema.sql` is the single source of truth; `src/db/types.ts` is generated from it.

## Run locally

```bash
cp .env.example .env              # set DATABASE_URL
npm install
npm run db:setup                  # creates the database from schema.sql + seeds + DGT masters (refuses a non-empty DB)
                                  # seeds: roles, states, Bihar districts and reservation, TRIAL plan; masters: all other districts and State rules
npm run db:masters                # DGT masters into a database that exists; adds only what is missing
npm run demo                      # trial only: one made-up ITI with trainees, fees, marks and results
PLATFORM_ADMIN_PASSWORD='...' npm run create-platform-admin -- --email you@example.in
npm run dev                       # http://localhost:3000
```

On a server with MySQL 8, set `DATABASE_SOCKET=/var/run/mysqld/mysqld.sock` (see docs/DEPLOYMENT.md).

Operator commands (see docs/RUNBOOK.md): `npm run ops -- reset-password | revoke-sessions | unlock-login | set-org-status`.
Each operator command and `create-platform-admin` writes its change and `audit_logs` row in one transaction.

After an API change: `npm run docs:openapi:check` regenerates and validates `docs/openapi.json`.

After a schema change: load it into a dev database, then `DATABASE_URL=... npm run db:types`.

## Tests

```bash
TEST_DATABASE_URL=mysql://user:pass@127.0.0.1:3306 npm test
```

The tests create a fresh `iti_erp_test` database from the real schema and seeds, then drive
the API and operator CLI end to end: login and lockout, onboarding, invitations, built-in and custom
role scopes, permission overrides, plan limits and subscription expiry, tenant isolation, revocation,
SIDH/affiliation rules on trade units, seat matrix, platform masters, audit trail and reference seeds.

## Design

- **Auth**: opaque bearer tokens (32 random bytes); only their SHA-256 is stored in
  `auth_sessions`. Passwords hashed with Argon2id. 5 failed logins in 15 minutes lock the login.
- **Tenancy**: every route under `/orgs/:orgId/...` resolves the caller's ACTIVE memberships and
  effective permissions with `authorize()` / `loadAccess()`. Organization-wide memberships apply
  everywhere; institute memberships only to their institute. DENY overrides beat grants. Suspended
  or cancelled organizations are read-only. Writes also need a live, unexpired subscription; reads
  remain available when a trial or paid period ends.
- **Rules**: the database refuses invalid data (CHECK, unique and tenant foreign keys); the
  error handler turns that into `422 RULE_VIOLATION` with the constraint name, `409 DUPLICATE`
  or `422 INVALID_REFERENCE`. Rules needing other rows or settings live in the route code.
- **Audit**: every change writes `audit_logs` in the same transaction.
- **Money and dates**: DECIMAL values stay strings; DATE columns are `YYYY-MM-DD` strings;
  DATETIME/TIMESTAMP are UTC.

## API (Phase 1)

Request bodies, responses and permission details are in [docs/API.md](../docs/API.md); the generated
specification is [docs/openapi.json](../docs/openapi.json).

| Area | Method | Path | Permission |
|---|---|---|---|
| Health | GET | `/health` | — |
| Auth | POST | `/auth/login` | — |
| Auth | POST | `/auth/logout` | signed in |
| Auth | GET | `/auth/me` | signed in |
| Auth | POST | `/auth/invitations/accept` | invitation token |
| Platform | POST, GET | `/platform/organizations` | platform admin |
| Platform | GET | `/platform/plans` | platform admin |
| Platform masters | POST | `/platform/trades` | platform admin |
| Platform masters | PATCH | `/platform/trades/:tradeId` | platform admin |
| Platform masters | POST | `/platform/trade-subjects` | platform admin |
| Platform masters | PATCH | `/platform/trade-subjects/:subjectId` | platform admin |
| Platform masters | POST | `/platform/academic-sessions` | platform admin |
| Platform masters | PATCH | `/platform/academic-sessions/:sessionId` | platform admin |
| Platform masters | POST | `/platform/exam-cycles` | platform admin |
| Platform masters | PATCH | `/platform/exam-cycles/:cycleId` | platform admin |
| Organization | GET, PATCH | `/orgs/:orgId` | `org.view` / `org.manage` |
| Institutes | GET, POST | `/orgs/:orgId/institutes` | `institute.view` / `institute.manage` + plan limit |
| Institutes | GET, PATCH | `/orgs/:orgId/institutes/:instId` | `institute.view` / `institute.manage` |
| Staff | GET | `/orgs/:orgId/members` | `members.view` (org-wide or in the caller's institutes) |
| Staff | POST | `/orgs/:orgId/invitations` | `members.manage` at the role's scope |
| Staff | POST | `/orgs/:orgId/members/:membershipId/revoke` | `members.manage` at the membership's scope |
| Roles | GET | `/orgs/:orgId/roles` | `members.view` at organization or requested institute scope |
| Roles | POST | `/orgs/:orgId/roles` | `members.manage` organization-wide |
| Roles | PATCH, DELETE | `/orgs/:orgId/roles/:roleId` | `members.manage` organization-wide |
| Overrides | GET | `/orgs/:orgId/members/:membershipId/permissions` | `members.view` at the membership's scope |
| Overrides | PUT | `/orgs/:orgId/members/:membershipId/permissions` | `members.manage` organization-wide |
| Setup | GET, POST | `/orgs/:orgId/institutes/:instId/shifts` | `setup.view` / `setup.manage` |
| Setup | GET, POST | `/orgs/:orgId/institutes/:instId/trade-units` | `setup.view` / `setup.manage` |
| Setup | PATCH | `/orgs/:orgId/institutes/:instId/trade-units/:unitId` | `setup.manage` |
| Setup | GET, PUT | `/orgs/:orgId/institutes/:instId/seat-matrix` | `setup.view` / `setup.manage` |
| Masters | GET | `/masters/states` | signed in |
| Masters | GET | `/masters/districts` | signed in |
| Masters | GET | `/masters/trades` | signed in |
| Masters | GET | `/masters/trade-subjects` | signed in |
| Masters | GET | `/masters/academic-sessions` | signed in |
| Masters | GET | `/masters/intakes` | signed in |
| Masters | GET | `/masters/exam-cycles` | signed in |
| Masters | GET | `/masters/reservation-categories` | signed in |
| Masters | GET | `/masters/horizontal-quotas` | signed in |
| Masters | GET | `/masters/admission-policy` | signed in |
| Masters | GET | `/masters/normative-fees` | signed in |

Built-in roles (`database/seeds/001_permissions_roles.sql`): ORG_ADMIN, ORG_VIEWER (organization-wide);
PRINCIPAL, ACCOUNTANT, CLERK, INSTRUCTOR (per institute). Organizations can also define custom roles
and per-person GRANT/DENY overrides; see [docs/ROLES_AND_PERMISSIONS.md](../docs/ROLES_AND_PERMISSIONS.md).
