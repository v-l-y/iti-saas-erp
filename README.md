# ITI SaaS ERP

Multi-institute ERP for Industrial Training Institutes, offered as SaaS to societies and trusts
that run one or more ITIs. Built around DGT / NCVET rules, the Skill India Digital Hub (SIDH),
NIMS and State (Bihar) admission rules.

## What is here

| Path | Contents |
|---|---|
| `database/schema.sql` | Full MySQL 8 schema: 93 tables, one balance view, verified reference data |
| `database/tests/` | Sample data and 49 rule tests the database must pass |
| `docs/REGULATORY_COMPLIANCE.md` | Every regulatory rule, its official source, and where it is enforced |
| `docs/DB_VS_API_RULES.md` | Rules the database enforces vs. rules the API must enforce |
| `docs/ER_DIAGRAM.md` | Mermaid ER diagrams per module (generated) |
| `docs/OPEN_QUESTIONS.md` | Points no public document answers yet |
| `docs/ROADMAP.md` | Build order from MVP to pilot |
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

## Status

Phase 0 (foundation) is done. The application stack is not chosen yet; see `docs/ROADMAP.md`.
