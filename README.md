# ITI SaaS ERP

Multi-institute ERP for Industrial Training Institutes, offered as SaaS to societies and trusts
that run one or more ITIs. Built around DGT / NCVET rules, the Skill India Digital Hub (SIDH),
NIMS and the admission rules of each State (Bihar and Delhi loaded, others entered from their prospectus).

## Documentation

Everything is indexed in [docs/README.md](docs/README.md). Most used:

| Document | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System overview, multi-tenancy, request flow, where rules live |
| [docs/API.md](docs/API.md) | Endpoints with examples and error codes |
| [docs/REGULATORY_COMPLIANCE.md](docs/REGULATORY_COMPLIANCE.md) | Every regulatory rule, its official source, where it is enforced |
| [docs/ROLES_AND_PERMISSIONS.md](docs/ROLES_AND_PERMISSIONS.md) | Built-in roles and permission matrix |
| [docs/modules/](docs/modules/) | Admission, fee, training & exam, compliance, SaaS workflows |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | VPS deployment, backups, updates |
| [docs/SECURITY.md](docs/SECURITY.md) | Security and data-protection controls |
| [docs/RUNBOOK.md](docs/RUNBOOK.md) | Operations: outages, sign-in problems, restores, incidents |
| [docs/openapi.json](docs/openapi.json) | OpenAPI 3.1 spec for Swagger UI / Postman |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Development workflow and schema-change process |

## Repository layout

| Path | Contents |
|---|---|
| `backend/` | API server: Node.js 22, TypeScript, Fastify, Kysely |
| `frontend/` | Web app: Vue 3 + Vite + TypeScript, Vue Router, Pinia (login, setup, staff, shifts, trade units) |
| `database/schema.sql` | Full MySQL 8 schema: 95 tables, one balance view, verified reference data |
| `database/seeds/` | Roles and permissions, states and Bihar districts, Bihar 2026 reservation, a TRIAL plan, DGT normative fee |
| `database/masters/` | Official DGT masters: 165 CTS trades and exam subjects, sessions, intakes, exam cycles |
| `database/tests/` | Sample data and 73 rule tests the database must pass |
| `docs/` | All documentation |
| `scripts/gen_er.py` | Regenerates the ER diagrams from the schema |

## Schema at a glance

- **SaaS**: plans, organizations (society/trust), subscriptions, GST invoices, usage
- **Global masters**: states, CTS trades and subjects, DGT sessions and intakes, AITT exam cycles,
  reservation categories and quotas, normative fee caps
- **Access**: one user identity, memberships per organization or institute, roles and permissions
- **Institute**: ITIs, shifts, trade units (ITSU), seat matrix, instructors (NIMS/IPRN), DST MoUs,
  affiliation events, compliance records, grading
- **Trainee**: students (organization-wide, so transfers keep one record), admissions, enrollments,
  SIDH verification and PRN, attendance and makeup, formative assessment, eligibility
- **Examination**: attempts (1 main + 3 supplementary), subject results, corrections, certificates
- **Fee**: versioned category-wise structures, accounts, charges, ledger, payments, receipts,
  waivers, refunds, reversals, cash drawers

Tenant isolation: every customer table carries `organization_id`; institute tables reference
`institutes(organization_id, id)` and child rows use composite keys, so no row can point across
organizations.

## Run the database tests

```bash
# MySQL 8 or MariaDB 10.11+ running locally
DB_CLIENT="mysql -uroot -p<password>" database/tests/run.sh
```

GitHub Actions runs the same tests on MySQL 8.0 and MariaDB 10.11 for every change under `database/`.

Last verified by hand (20 Dec 2026): schema rule tests and backend tests on
MySQL 8.0.46 and MariaDB 10.11.14 (see CHANGELOG for the latest counts).

## Run the web app

Start the backend first (see [backend/README.md](backend/README.md)), then:

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173, proxies /api to http://localhost:3000
```

Checks: `npm run typecheck`, `npm test` (Vitest), `npm run build`, and `npm run test:e2e`
(Playwright with locally installed Chrome; needs a MySQL URL in `E2E_DATABASE_URL` or
`TEST_DATABASE_URL`). See [frontend/README.md](frontend/README.md) for details.

To see every screen with content, fill a trial database with a made-up ITI: `npm run demo` in `backend/`
(see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), "Trial with dummy data").

## Technology

| Layer | Choice |
|---|---|
| Database | MySQL 8 (schema-first; types generated with kysely-codegen) |
| Backend | Node.js 22, TypeScript, Fastify 5, Kysely, Zod, Argon2id |
| Frontend | Vue 3 + Vite + TypeScript, Vue Router, Pinia, Vitest, Playwright |
| Hosting | A VPS (API + background workers + MySQL), behind Nginx with HTTPS |

## Status

Phase 0 (foundation), Phase 1A (auth, organizations, institutes, built-in and custom roles,
permission overrides, invitations, masters, shifts, trade units, seat matrix and platform master
editing API) and Phase 1B (Vue frontend for login, organization/institute setup, staff, shifts,
trade units, seat matrix, platform administration and masters) are done, and so are admission,
enrollment and fees. Training and examination modules come next. See `docs/ROADMAP.md`.
