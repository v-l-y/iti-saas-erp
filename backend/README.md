# Backend

Node.js 22 + TypeScript, Fastify 5, Kysely on MySQL 8. The database schema in
`../database/schema.sql` is the single source of truth; `src/db/types.ts` is generated from it.

## Run locally

```bash
cp .env.example .env              # set DATABASE_URL
npm install
npm run db:setup                  # creates the database from schema.sql + seeds (refuses a non-empty DB)
                                  # seeds: roles, states, Bihar districts and reservation, TRIAL plan
PLATFORM_ADMIN_PASSWORD='...' npm run create-platform-admin -- --email you@example.in
npm run dev                       # http://localhost:3000
```

On a server with MySQL 8, set `DATABASE_SOCKET=/var/run/mysqld/mysqld.sock` (see docs/DEPLOYMENT.md).

Operator commands (see docs/RUNBOOK.md): `npm run ops -- reset-password | revoke-sessions | unlock-login | set-org-status`.

After an API change: `npm run docs:openapi:check` regenerates and validates `docs/openapi.json`.

After a schema change: load it into a dev database, then `DATABASE_URL=... npm run db:types`.

## Tests

```bash
TEST_DATABASE_URL=mysql://user:pass@127.0.0.1:3306 npm test
```

The tests create a fresh `iti_erp_test` database from the real schema and seeds, then drive
the API end to end: login and lockout, onboarding, invitations, role scopes, plan limits,
tenant isolation, revocation, SIDH/affiliation rules on trade units, audit trail, reference seeds.

## Design

- **Auth**: opaque bearer tokens (32 random bytes); only their SHA-256 is stored in
  `auth_sessions`. Passwords hashed with Argon2id. 5 failed logins in 15 minutes lock the login.
- **Tenancy**: every route under `/orgs/:orgId/...` calls `authorize()`, which loads the caller's
  ACTIVE memberships in that organization. Organization-wide memberships apply everywhere;
  institute memberships only to their institute. DENY overrides beat grants. Suspended or
  cancelled organizations are read-only.
- **Rules**: the database refuses invalid data (CHECK, unique and tenant foreign keys); the
  error handler turns that into `422 RULE_VIOLATION` with the constraint name, `409 DUPLICATE`
  or `422 INVALID_REFERENCE`. Rules needing other rows or settings live in the route code.
- **Audit**: every change writes `audit_logs` in the same transaction.
- **Money and dates**: DECIMAL values stay strings; DATE columns are `YYYY-MM-DD` strings;
  DATETIME/TIMESTAMP are UTC.

## API (Phase 1)

| Method | Path | Permission |
|---|---|---|
| GET | `/health` | — |
| POST | `/auth/login` | — |
| POST | `/auth/logout` | signed in |
| GET | `/auth/me` | signed in |
| POST | `/auth/invitations/accept` | invitation token |
| POST / GET | `/platform/organizations` | platform admin |
| GET / PATCH | `/orgs/:orgId` | `org.view` / `org.manage` |
| GET / POST | `/orgs/:orgId/institutes` | `institute.view` (own institutes) / `institute.manage` + plan limit |
| GET / PATCH | `/orgs/:orgId/institutes/:instId` | `institute.view` / `institute.manage` |
| GET | `/orgs/:orgId/members` | `members.view` |
| POST | `/orgs/:orgId/invitations` | `members.manage` at the role's scope |
| POST | `/orgs/:orgId/members/:membershipId/revoke` | `members.manage` |
| GET / POST | `/orgs/:orgId/institutes/:instId/shifts` | `setup.view` / `setup.manage` |
| GET / POST | `/orgs/:orgId/institutes/:instId/trade-units` | `setup.view` / `setup.manage` |
| PATCH | `/orgs/:orgId/institutes/:instId/trade-units/:unitId` | `setup.manage` |
| GET | `/masters/states`, `/districts`, `/trades`, `/academic-sessions`, `/intakes`, `/reservation-categories`, `/normative-fees` | signed in |

Built-in roles (`database/seeds/001_permissions_roles.sql`): ORG_ADMIN, ORG_VIEWER (organization-wide);
PRINCIPAL, ACCOUNTANT, CLERK, INSTRUCTOR (per institute).
