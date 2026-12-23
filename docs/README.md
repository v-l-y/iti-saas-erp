# Documentation

## Start here
- [ARCHITECTURE.md](ARCHITECTURE.md) — how the system fits together, tenancy, where rules live
- [ROADMAP.md](ROADMAP.md) — what is built and what comes next
- [GLOSSARY.md](GLOSSARY.md) — ITI, DGT and SIDH terms

## Rules and compliance
- [REGULATORY_COMPLIANCE.md](REGULATORY_COMPLIANCE.md) — every regulatory rule, its source, where it is enforced
- [DB_VS_API_RULES.md](DB_VS_API_RULES.md) — what the database enforces vs. what the API must
- [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md) — points no public document answers yet
- [ROLES_AND_PERMISSIONS.md](ROLES_AND_PERMISSIONS.md) — built-in roles and the permission matrix

## Modules
- [modules/SAAS.md](modules/SAAS.md) — onboarding, subscriptions, limits, invoicing
- [modules/ADMISSION.md](modules/ADMISSION.md) — students, admissions, enrollments, SIDH verification
- [modules/FEE.md](modules/FEE.md) — fee structures, ledger, payments, receipts, waivers, refunds
- [modules/TRAINING_AND_EXAM.md](modules/TRAINING_AND_EXAM.md) — calendar, attendance, assessment, eligibility, results
- [modules/COMPLIANCE.md](modules/COMPLIANCE.md) — affiliation, instructors (NIMS), DST, records, grading

## Testing
- [testing/E2E_TEST_SUITE.md](testing/E2E_TEST_SUITE.md) — official end-to-end scenarios and test cases mapped to DGT, MSDE, NCVT/SCVT and SIDH rules

## Technical
- [API.md](API.md) — endpoints, request/response examples, error codes
- [openapi.json](openapi.json) — OpenAPI 3.1 spec generated from the validation schemas (import into Swagger UI, Postman, Insomnia)
- [ER_DIAGRAM.md](ER_DIAGRAM.md) — generated entity-relationship diagrams
- [DEPLOYMENT.md](DEPLOYMENT.md) — VPS setup, service, Nginx/HTTPS, backups, updates
- [SECURITY.md](SECURITY.md) — controls in place, requests about personal data, what is open
- [RUNBOOK.md](RUNBOOK.md) — what to do when something goes wrong: outages, sign-in problems, mistaken changes, restores, incidents
- [../CONTRIBUTING.md](../CONTRIBUTING.md) — development workflow and schema-change process
- [../backend/README.md](../backend/README.md) — running and testing the API
- [../frontend/README.md](../frontend/README.md) — running and testing the web app
