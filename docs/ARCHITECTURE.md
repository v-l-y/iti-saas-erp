# Architecture

## Overview

```mermaid
flowchart LR
  subgraph Clients
    W[Web app - Vue 3]:::c
    M[Mobile browser]:::c
  end
  subgraph VPS
    N[Nginx - HTTPS, static files]
    A[API - Node.js 22, Fastify]
    J[Workers - outbox, reminders, subscriptions]
    D[(MySQL 8)]
    F[(Object storage - files)]
  end
  S[SIDH / NIMS portals]
  G[SMS / WhatsApp / Email]
  W --> N --> A --> D
  M --> N
  A --> F
  J --> D
  J --> G
  M -. typed in or list file, by staff .-> S
  classDef c fill:#eef,stroke:#88a
```

| Part | Status | Responsibility |
|---|---|---|
| API | Built | Authentication, tenancy, permissions, business rules, transactions, audit |
| MySQL 8 | Built | Single shared database for all customers, isolated by `organization_id` |
| Web app | Built | Screens for sign-in, invitation acceptance, organization/institute setup, staff, roles and permission overrides, shifts, trade units, seat matrix, customer onboarding, platform masters, students, admission, enrollment, fees, attendance, marks, exam eligibility, results and certificates, compliance, messages, dashboard, audit log |
| Workers | Built | `npm run worker` sends queued messages (`notification_outbox`), queues fee and compliance reminders, keeps subscriptions up to date and applies the PRN cut-off. SIDH has no public API, so nothing is synchronised: figures are typed in |
| Object storage | Built (server disk; S3-compatible later) | Uploaded documents and photos; the database stores only `files.storage_key` |

## Multi-tenancy

One database, shared tables. Isolation works in three layers:

1. **Schema.** Every customer table has `organization_id`; institute tables also have
   `institute_id`. Foreign keys are composite, for example
   `FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id)`,
   so a row can never reference another organization's data even if the API has a bug.
2. **API.** Every route under `/orgs/:orgId/...` resolves the caller's ACTIVE memberships and
   effective permissions (`loadAccess()` / `authorize()`), then checks the permission at the
   organization or institute scope. Queries filter by the organization (and institute) from the URL.
3. **Tests.** `backend/test/phase1.test.ts` and `database/tests/run.sh` include cross-organization
   attempts that must fail.

```mermaid
erDiagram
  organizations ||--o{ institutes : runs
  organizations ||--o{ memberships : grants
  users ||--o{ memberships : holds
  roles ||--o{ memberships : "as role"
  institutes ||--o{ memberships : "scoped to (optional)"
  roles ||--o{ role_permissions : has
  permissions ||--o{ role_permissions : in
```

A membership with `institute_id = NULL` covers every institute of the organization; one with an
institute covers only that institute. Permissions are the union of the applicable memberships'
roles, plus GRANT overrides, minus DENY overrides.

## Request lifecycle

```mermaid
sequenceDiagram
  participant C as Client
  participant A as API
  participant D as MySQL
  C->>A: Request + Bearer token
  A->>D: Look up session by SHA-256(token)
  A->>A: Validate input (Zod)
  A->>D: Load memberships, roles, overrides (authorize)
  A->>D: Transaction: change rows + write audit_logs, then commit
  D-->>A: CHECK / unique / FK refusal (if any)
  A-->>C: JSON, or error {code, message, details}
```

## Where rules live

| Kind of rule | Layer | Example |
|---|---|---|
| Value sets and single-row conditions | Database CHECK | SIDH gender values, third shift only in DST |
| Uniqueness and one-live-row rules | Database unique keys (incl. generated columns) | one live enrollment per student |
| Tenant boundaries | Database composite foreign keys | fee payment of ITI 2 against an account of ITI 1 |
| Rules needing other rows, sums or settings | API, in a transaction | plan limits, normative fee cap, attendance % |
| Who may do what | API (`authorize`) | principal cannot create institutes |

Full list: [DB_VS_API_RULES.md](DB_VS_API_RULES.md). Regulatory sources: [REGULATORY_COMPLIANCE.md](REGULATORY_COMPLIANCE.md).

## Code layout (backend)

```
backend/src/
  app.ts                 build the Fastify app, register routes
  server.ts              start listening
  config.ts              environment validation
  errors.ts              AppError, database-error mapping, error handler
  audit.ts               audit_logs writer
  db/index.ts            Kysely + mysql2 pool, transactions
  db/types.ts            generated from the schema (do not edit)
  auth/crypto.ts         Argon2id, tokens, password policy
  auth/context.ts        session lookup, loadAccess, authorize
  auth/routes.ts         login, logout, me, accept invitation
  routes/*.ts            one file per area: setup and masters, admissions, fees, attendance, assessment, exams, results,
                         certificates, compliance, billing, notifications, dashboard, audit log, privacy
  services/*.ts          rules shared by several routes (admission rules, fees, eligibility, results, billing ...)
  workers/               message worker, reminders, subscriptions, PRN cut-off
  cli/                   bootstrap and operator commands (platform admin, password/sessions, org status)
backend/scripts/db-setup.mjs   create the database from schema.sql + seeds
backend/test/                  integration tests against a real database
```

## Code layout (frontend)

```
frontend/src/
  main.ts                create app, install Pinia, router and PrimeVue, register the 401 handler
  App.vue                root view
  router/index.ts        routes and sign-in guard
  stores/auth.ts         session, memberships, active organization/institute, effective UI permissions
  auth/token.ts          in-memory + sessionStorage token (never localStorage)
  auth/permissions.ts    permission codes and built-in role metadata for forms
  auth/redirect.ts       safe in-app post-login redirect
  i18n.ts, locales/hi.ts English/Hindi interface strings
  api/client.ts          fetch wrapper, bearer token, 401 auto sign-out
  api/errors.ts          plain-language messages for error codes, constraints and keys
  api/types.ts           request bodies from OpenAPI + response DTOs
  api/schema.d.ts        generated from docs/openapi.json (do not edit)
  api/index.ts           typed endpoint functions
  views/*.vue            login, invitation, organization, institutes, staff, roles/permissions,
                         shifts, trade units, seat matrix, admission to certificates, fees, compliance,
                         dashboard, audit log, platform administration and masters
  components/            layout, language switch, alerts and shared forms
frontend/tests/          Vitest unit and component tests
frontend/e2e/            Playwright spec and runner
```

The web app keeps the bearer token in memory and `sessionStorage` only. UI visibility follows the
effective permissions returned by `/auth/me` for each membership (role grants plus GRANT overrides,
minus DENY overrides); the API remains the authority for every permission check and tenancy rule.

## Data conventions

- Primary keys `BIGINT UNSIGNED`; money `DECIMAL(12,2)` handled as strings; dates `DATE` as
  `YYYY-MM-DD`; timestamps UTC.
- Posted financial rows are never edited or deleted: corrections are adjustments or reversals.
- Every change writes `audit_logs` in the same transaction.
- Numbers shown to people (receipt, payment, waiver ...) come from `document_sequences`,
  gap-free per institute and period.
