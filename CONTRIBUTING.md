# Contributing

## Setup

```bash
# MySQL 8 (or MariaDB 10.11+) running locally
cd backend && cp .env.example .env && npm install
npm run db:setup
npm run dev
```

## Before every commit

```bash
cd backend && npm run typecheck && TEST_DATABASE_URL=mysql://user:pass@127.0.0.1:3306 npm test
cd .. && DB_CLIENT="mysql -uuser -ppass" database/tests/run.sh
python3 scripts/check_docs.py          # docs still match code and schema
```
Both must pass on MySQL 8.0.

## Changing the schema

The schema is the contract for every module, so changes follow this order:

1. Edit `database/schema.sql` (keep the section structure and comments; every new rule gets a
   named `CONSTRAINT`).
2. Add a migration script for existing databases under `database/migrations/NNNN_description.sql`
   (forward only; never edit an applied migration).
3. Add or update cases in `database/tests/run.sh` (a `reject` case for each new rule, an `accept`
   case for the valid path) and fixtures if needed.
4. Regenerate types: load the schema into a dev database, then `cd backend && npm run db:types`.
5. Regenerate diagrams: `python3 scripts/gen_er.py` (CI fails if `docs/ER_DIAGRAM.md` is stale).
6. If the change comes from a circular or order, update `docs/REGULATORY_COMPLIANCE.md` with the
   source, and `docs/OPEN_QUESTIONS.md` if it resolves or raises a question.

## Adding an API endpoint

- Validate input with Zod; never trust ids from the body without checking they belong to the
  organization in the URL.
- Call `authorize(request, orgId, instituteId, '<permission>')` first.
- Do the change and `audit()` inside one `inTransaction()`.
- Let database refusals surface (the error handler maps them); add API checks only for rules the
  database cannot express.
- Add integration tests for the allowed path, the permission refusal and the cross-organization case.
- Document it in `docs/API.md`, export its body schema and add it to `scripts/gen-openapi.ts`, then
  run `npm run docs:openapi:check` (CI fails if `docs/openapi.json` is stale).

## Commits

Short imperative subject (e.g. "Add admission approval API"), body explaining why. One logical change per commit.

## Regulatory changes

DGT, SIDH and State rules change every session. When a new circular arrives: read it, list what it
changes, update the affected values or settings (prefer data over schema changes), cite the circular
in `docs/REGULATORY_COMPLIANCE.md`.
