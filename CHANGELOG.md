# Changelog

## 2026-12-20 (OpenAPI and runbook)

### Added
- `docs/openapi.json` (OpenAPI 3.1, 22 paths) generated from the Zod request schemas by
  `npm run docs:openapi`; validated with swagger-parser; CI fails when stale; the docs checker
  confirms it lists exactly the registered routes.
- `docs/RUNBOOK.md`: health checks, outages, database problems, sign-in issues, invitations,
  mistaken changes, roll back, restore, suspend/reactivate, security incidents, certificates,
  routine checks. All 12 SQL statements run on MySQL 8.
- Operator commands `npm run ops -- reset-password | revoke-sessions | unlock-login | set-org-status`,
  each audited; tested end to end against a live server.


## 2026-12-20 (documentation verification)

### Added
- `scripts/check_docs.py`: checks that every table, column and constraint named in the docs exists,
  that API paths and error codes match the code both ways, that the permission matrix matches the
  seed, and that stated counts are right. Runs in CI (`docs` workflow).

### Fixed
- An institute (and organization, student, DST industry) could name a district of another state.
  The district must now belong to the row's state (composite foreign keys; migration `0001`;
  rule test and API test added). Found by running the API.md example verbatim.
- Backup command printed an access-denied error each night (needs `--no-tablespaces`).
- A sequence diagram in ARCHITECTURE.md did not render (semicolons in a message).
- API.md examples now use matching Bihar state and district ids.

### Verified
- Schema rule tests 50/50 and backend tests 17/17 on MySQL 8.0.46; all 20 Mermaid diagrams parse;
  deployment steps (socket connection, db-setup with seeds, platform admin, production build,
  onboarding), backup and restore, and migration 0001 run as documented.


## 2026-12-20 (documentation review)

### Fixed
- Deployment on MySQL 8 failed: a new user's first TCP login is refused by `caching_sha2_password`
  without TLS. Added `DATABASE_SOCKET` (API, CLI, db-setup) and documented socket connection and
  backup credentials.
- A fresh install could not onboard an organization (no plans, no states). Added seeds: states/UTs
  with GST codes, Bihar's 38 districts, Bihar 2026 seat split and quotas, a TRIAL plan.
- Bihar RCG (3%) was described as a horizontal quota; it is a slab of the 100% seat split.
- Architecture now marks web app, workers, object storage and document numbering as planned.
- Documented how the first administrator gets the invitation link until the message worker exists,
  and which masters are still entered by SQL.


## 2026-12-20

### Added
- Multi-institute SaaS schema (93 tables) for MySQL 8, checked against DGT AITT 2026 guidelines,
  SIDH trainee upload rules, NIMS orders, Affiliation Norms 2025, DGT normative fee order
  (06.04.2022) and Bihar ITICAT/DET rules.
- Database rule tests (49) with sample data; CI workflows for MySQL 8.0 and MariaDB 10.11.
- Backend Phase 1A (Node.js 22, TypeScript, Fastify, Kysely): login with lockout, sessions,
  membership-based tenancy and permissions, built-in roles, platform onboarding with subscription,
  institutes with plan limit, staff invitations and revocation, masters, shifts, trade units, audit
  trail. 15 integration tests.
- Documentation: architecture, API reference, roles and permissions, deployment, security, module
  workflows, regulatory compliance map, DB vs API rules, ER diagrams, glossary, roadmap, open
  questions, contributing guide.

### Verified
- Schema tests 49/49 and backend tests 15/15 on MySQL 8.0.46 and MariaDB 10.11.14.
