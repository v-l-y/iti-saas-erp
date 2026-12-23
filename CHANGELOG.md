# Changelog

## 2026-12-24 (every action tested by role)

No migration. On a server that is already set up, copy the new lines of `deploy/nginx.conf` into `/etc/nginx/sites-available/iti`.

### Added
- Browser tests of every action of every role, of ITIs in three States, and an API test that takes a student to the PRN in all 36 States and UTs.
- A test of every route with every built-in role, another organization and no sign-in.
- A day can be taken out of the attendance calendar while nobody is marked on it.
- Earlier corrections of a result are shown when marks are corrected by order.
- Reference number of UPI, bank and cheque payments in the day book and its CSV.

### Changed
- A payment above the dues has to be confirmed as an advance, so a typing mistake is not taken as money received.
- Server: the API listens only on the server itself (`HOST`), the web app is sent compressed, and an office with many users is no longer slowed down.

### Fixed
- A new or renamed institute appeared in the list at the top only after the page was loaded again.
- The reason of a failed SIDH verification was saved but shown nowhere.
- The message for a role that cannot be deleted did not say why; a payment error was shown twice.
- `deploy/install.sh` stopped when Nginx was not running yet, and MySQL ignored the settings file under an open umask.
- Runbook: the database made for a full restore gets the same collation as the original.

## 2026-12-24 (second review)

No migration. Update the packages (`npm ci`) in `backend/` and `frontend/`.

### Added
- Earlier examinations of a trainee (class 8, 10, 12, ITI, diploma …), checked against the marksheet.
- Photo of the trainee on the student page; APAAR ID, name in Hindi and guardian in the form.
- Logo of the institute, printed on the fee receipt.
- CBT and practical exam centre with the results, and the instructor who assessed each formative mark.

### Changed
- An inactive institute takes no new batches or admissions, and neither does a trade unit that is not active.
- A correct sign-in starts the count of wrong passwords from that address again.
- The API no longer accepts file ids for the photo and signature; they come from the uploaded documents.

### Fixed
- Editing a student showed an empty State, district and reservation category, so they had to be chosen again.
- The document to be linked could not be chosen in admissions and enrollments: the list had no file id.
- Editing an admission showed no student when the student was not among the first in the list.
- The student page kept the old values after an edit, and parts of the form were not in Hindi.

### Removed
- Functions, exports and translations nothing used, and repeated copies of the same query and blank form.

## 2026-12-24 (ready for a pilot)

Existing databases: `npm run backup`, then `npm run db:migrate` (migration `0020`) in `backend/`.

### Added
- Audit log page, with filters and the values before and after.
- SIDH list of the trainees of a batch (Annexure-IV fields), with what is still wrong, as CSV or JSON.
- Calendar of DGT and State dates: entered by the platform team, shown on the dashboard; holidays leave the working days.
- Fee receipt to print, with the amount in words; a second print is marked as a duplicate.
- One due date for a whole batch, so the list of defaulters and the fee reminder have something to work with.
- Search in admissions, enrollments and payments, pages in long lists, and CSV of every fee report.

### Changed
- Fee reports need `reports.view`: the office clerk no longer sees them, as the role matrix always said.
- A supplementary exam no longer offers trainees who have passed the year already.
- The status of a batch follows its trainees and training dates.

### Fixed
- The fee collection page broke while a cash drawer was open, so the drawer could not be closed.
- An opening balance typed before the page had finished loading was replaced by 0.
- Fee reports: an organization administrator was refused with an institute chosen, and an institute role could see the
  totals of all institutes of the organization.

## 2026-12-23 (all India)

Existing databases: `npm run backup`, then `npm run db:migrate` (migration `0012`) and `npm run db:masters` in `backend/`.

### Added
- ITIs of every State and Union Territory: 791 districts with LGD codes, and seat categories for each State.
- Platform masters > States: how a State admits, its seat categories, quotas, districts and entry rules of trades.
- Official rules of Delhi (2026) and part of Goa's. A State without an official source has no rule, and nothing is refused.
- Counselling rounds 1 to 6, seats for the State and for other States, and the quota in the admission form.

### Changed
- Residence, medical fitness, DST age and caution money follow the State of the ITI. Bihar works as before.
- ITICAT can be chosen only for an ITI in Bihar.
- The Reservation screen no longer opens with Bihar; choose the State first.
- A quota can be used in an admission even if the State has not published its percentage.

## 2026-12-23 (official masters, trial data, review)

Existing databases: `npm run backup`, then `npm run db:migrate` (migration `0011`) and `npm run db:masters` in `backend/`.

### Added
- Official DGT masters: 165 trades, their exam subjects, sessions 2025-26 and 2026-27, intakes and two exam cycles
  (`npm run db:masters`; part of `db:setup`).
- `npm run demo`: one made-up ITI for a trial, never on a production server.
- The grade of OJT or project work next to the result.

### Changed
- OJT or project marks no longer count in the total and percentage of a result; DGT shows them only as a grade.
  Results declared before keep their old total until a mark is corrected.
- NSQF levels can be halves (2.5, 3.5, 4.5).
- The web app has its own font, background and a marked menu entry for the open page.

### Fixed
- The database session always works in UTC. On a computer whose MySQL runs in Indian time, "created" times were 5½ hours off,
  and an invitation could outlive the removal of a member.
- One failing background job no longer holds back the others, such as password-reset messages.
- The copy of a trainee's data can also be taken while the organization is suspended or unpaid.
- An affiliation order about a single unit no longer changes the validity of the whole ITI.
- The time of a refused sign-in no longer tells whether the login exists.

## 2026-12-23 (orders of December 2026)

Existing databases: `npm run backup`, then `npm run db:migrate` in `backend/` (migration `0010`).

### Changed
- The fee limit of a private ITI grows by 5% of the base fee a year from 2024. The limit of this and the next year is on
  the Fee setup screen.
- A practical exam fee of 0 can be recorded where the State takes none.
- "Promoted with back" instead of "Fail" for the first year of a 2-year trade, from admission year 2025 (DGT, 29.04.2026).
- PRN cut-off of session 2026-27 is 08.01.2027, and the dates of the Supplementary 2026 are in the docs. Enter them in Masters.

### Fixed
- The reservation form no longer wipes what was typed while the percentages of the chosen year are still loading.

## 2026-12-23 (security)

Existing databases: `npm run backup`, then `npm run db:migrate` in `backend/` (migration `0009`).

### Added
- Two-step sign-in with an authenticator app, under **My account**. Set `MFA_SECRET_KEY` on the server first.
- The password is asked again for approvals, refunds, reversals, settlement, roles and permissions, a customer's status,
  and a person's data, when it was entered more than 15 minutes ago (`STEP_UP_MINUTES`).
- Limits on requests per address (`RATE_LIMIT_PER_MINUTE`), and an optional virus scan of uploads (`CLAMAV_ADDRESS`).
- A copy of everything stored about a person, and erasure of a person who was never enrolled.
- `ops disable-mfa` for a lost phone.

### Changed
- The worker deletes sign-in records, ended sessions and sent messages after 400 days (`LOG_RETENTION_DAYS`).

## 2026-12-23 (admission rules)

Existing databases: `npm run backup`, then `npm run db:migrate` in `backend/` (migration `0008`).

### Added
- Reservation percentages of each state and year in Masters, and seats by category on the seat-matrix screen (a guide).

### Changed
- A transfer needs all dues paid, and is refused after the 25th week (`TRANSFER_LAST_WEEK`) or for an admission of an
  extended period, unless the number of an order is given.
- The receiving ITI of a transfer can date its admission after the closing date, and the trainee keeps the PRN.
- A person who holds the NTC of a trade in this organization cannot be admitted to that trade again.

## 2026-12-23 (messages and dashboard)

Existing databases: `npm run backup`, then `npm run db:migrate` in `backend/` (migration `0007`).

### Added
- Dashboard for all institutes of an organization.
- Fee reminders to trainees and compliance reminders to the Principal, by SMS, WhatsApp or email, in Hindi or English.
  Every institute switches them on itself. They need a provider (`SMTP_URL`, `SMS_WEBHOOK_URL`) on the server.
- The SMS gateway also receives `channel` and `variables`.

## 2026-12-23 (billing)

Existing databases: `npm run backup`, then `npm run db:migrate` in `backend/` (migration `0006`).

### Added
- Subscription invoices with GST, part payments, cancelled payments and invoices, and a page to print. The payment that
  completes an invoice starts the paid period. New settings `PLATFORM_LEGAL_NAME`, `PLATFORM_ADDRESS`,
  `PLATFORM_GSTIN`, `PLATFORM_SAC_CODE`, `INVOICE_DUE_DAYS` and `BILLING_AUTO_INVOICE` (off).
- Suspending, reactivating and closing an organization on screen.
- Usage against the limits of the plan, with one figure a day.

### Changed
- `max_users` of a plan is enforced, and a module can be switched off in a plan. It then stays readable.

## 2026-12-23 (institute compliance)

### Added
- Compliance screen: what is due, instructors with NIMS and IPRN, DST MoUs, affiliation applications and orders, DGT
  grading, and inspection records with files.
- Hindi for every message of the server. A test fails when one is missing.

### Changed
- A DST unit admits only while an approved MoU is running. Private candidates need a government ITI graded 2.0 or more.
- Suspending or de-affiliating a trade unit needs an order reference.

## 2026-12-23 (exam results and certificates)

Existing databases: `npm run backup`, then `npm run db:migrate` in `backend/` (migration `0005`).

### Added
- Exam results per batch and exam: draft, declare, withhold and release, supplementary attempts, corrections by order.
- Marksheets, NTC and the institute's own certificates: awaited, received, handed over, cancelled, with the scan.
- Completing the training of a batch (Principal).
- `AITT_REGISTRATION_MONTHS` for the time limit after training. It is off until a DGT order confirms it.

### Changed
- Finalised eligibility cannot be reopened once marks exist for that exam.
- The number of a cancelled certificate can be used again for its duplicate.

## 2026-12-23 (second review)

Existing databases: `npm run backup`, then `npm run db:migrate` in `backend/` **before** starting the new version
(migrations `0003` and `0004`).

### Added: admission rules of DGT and Bihar
Sources are in `docs/REGULATORY_COMPLIANCE.md`.
- Class 10 with Science and Mathematics (or a vocational subject) for the trades that need it. The trade master holds
  the rule and the student holds the subjects. The old "science required" setting wrongly asked for class 12.
- Admission only to units in the seat matrix of the session. Before, a missing matrix meant the size of the batch.
- The seat of a trainee with a PRN is not given to someone else.
- ITICAT seats in Bihar only for permanent residents.
- A document checklist on every admission. The Principal can approve with documents pending only with a reason.
- `npm run db:migrate` applies missing migrations.

### Added
- Renew a subscription from the customer list. Before this, a customer stayed read-only after the trial.
- Forgot password: a single-use link by email or SMS.
- Pages with totals in the lists of students and fee accounts, which silently stopped at 200 rows.

### Fixed
- Reversing a cash payment after part of it was refunded paid the refunded part a second time.
- The person who requested a waiver, adjustment, refund or reversal could approve it alone.
- Confirming Year 1 again charged Year 1 fees to trainees who had joined in Year 2.
- A trainee deactivated at the PRN cut-off kept the seat for ever; they can now be withdrawn.
- A cancelled or rejected admission blocked its ITICAT roll number and state registration number.
- Documents with a Hindi file name could not be opened.
- Birth date and qualification could be changed after approval to values that are not eligible.
- Miscellaneous charges and debit adjustments could go above the normative fee of a private ITI.
- The 7 grace days after a paid period had no effect, and the plan's trainee limit was not checked.

### Security
- Staff of one ITI could read a trainee of another ITI of the same society through a draft admission.
- Every route except sign-in, invitation, password reset, health and signed files answers 401 without a session.

## 2026-12-23 (formative assessment, exam eligibility)

### Added
- Formative marks by component, with equal weight for the industry partner in DST.
- Exam fee records (CBT and practical) for many trainees at once, with proof for NIMI deposits.
- Hall-ticket eligibility per exam cycle with every missing condition, the Principal's declaration after
  makeup, finalising, upload to SIDH with locked marks, hall ticket numbers, reopening, and a CSV list.
- `deploy/`: one command to install an Ubuntu 24.04 server and one to update it, with a daily backup, a weekly
  restore test and an encrypted second copy.

## 2026-12-23 (review fixes, attendance, backups)

### Added
- Attendance: working-day calendar, daily marks, monthly totals from a paper register, percentage
  against an exam cycle, and makeup classes approved by the Principal (API, screen, tests).
- `npm run backup` (database and uploaded documents) and `npm run backup:check` (test restore).
- Cancel an approved admission of an applicant who never joined, so its seat is free again.

### Fixed
- Only the first 50 trainees could be chosen for an admission, and the first 200 accounts for a payment.
  These lists can now be searched.
- Files above about 750 KB could not be uploaded, although 5 MB is allowed.
- A trainee who had left could not pay the remaining dues.
- After a bounced payment, other unspent money of the trainee was not used for the open charges.
- Trainees stayed in Year 1 after Year 2 of their batch was confirmed.
- After a transfer, the receiving ITI could not open the trainee's record and documents.
- The day book listed all refunds when filtered by card or demand draft.
- A payment could be dated in the future.
- Between midnight and 05:30 the previous day's date was used: in admissions, receipts, the day book,
  date filters, and dates on the screens. All of them now follow Indian time.
- Training dates of a batch year can no longer be changed so that recorded attendance falls outside them.

### Security
- Uploads accept only PDF, JPEG, PNG and WEBP, checked by content, so a web page cannot be stored as a document.
- In production the API refuses to start with the public default `FILE_SIGNING_SECRET`.

## 2026-12-23 (admission and fees)

### Added
- Admission, enrollment, SIDH verification, documents, batches and fee APIs with their web screens;
  background workers for messages, subscriptions and the PRN cut-off.
- Integration tests for admission and fees (`backend/test/admission-fees.test.ts`), and API
  documentation for all these routes.

- Refund when a trainee leaves or completes: `GET/POST .../fee-accounts/:accountId/settlement` and
  "Settle and refund" on the fee account. The rule is in `docs/modules/FEE.md`.

### Changed
- A refund of credit can be requested on a closed fee account.

### Fixed
- The accountant did not see "Mark paid" (refunds) and "Execute" (bounced payments) under Fee approvals.
- Simultaneous submissions could fill more seats than a batch has.
- Simultaneous payments could be allocated twice to the same charge. Transactions now use READ COMMITTED.
- Creating a trainee without `is_pwd` failed with a server error.
- A transfer put a Year 2 trainee back into Year 1.
- Money paid in advance was not used for Year 2 charges, so charge-wise dues were too high.
- A private ITI could pass the normative fee by using an organization fee template.
- An invitation sent in the same second as a revocation was refused.

## 2026-12-20 (roles, Hindi, platform screens, E2E)

### Added
- Custom roles (Roles page; `GET/POST/PATCH/DELETE /orgs/:orgId/roles`) and per-person permission
  overrides (`GET/PUT /orgs/:orgId/members/:membershipId/permissions`, Permissions page).
- `/auth/me` returns each membership's effective permissions; the web app uses them.
- Full Hindi interface: a language switch on every page (choice remembered on the device). All labels,
  hints, rule warnings and error messages have Hindi text; names and other data stay as entered.
  A test fails if any UI string lacks Hindi.

### Security
- Nobody can give a permission they do not hold (invites, custom roles, overrides): `CANNOT_GRANT`.
- Built-in role codes are reserved; no overrides on yourself or on ORG_ADMIN.
- Invitation token is removed from the address bar after reading; `no-referrer`.
- Post-login redirect accepts only in-app paths.
- Deployment guide adds CSP and other security headers and the web app build step.

## 2026-12-20 (Phase 1B frontend)

### Added
- `frontend/`: Vue 3 + Vite + TypeScript web app with Vue Router and Pinia for sign-in, accepting
  staff invitations, organization profile, institutes list/create/edit, staff list/invite/revoke,
  shifts, and trade units (ITSU) with SIDH shift rules shown in the form.
- API types generated from `docs/openapi.json` with openapi-typescript (`npm run gen:api`).
- Typed API client with plain-language error messages mapped from error codes, database
  constraints (for example `chk_tu_third_shift_dst`) and unique keys, showing the technical
  code/constraint below the message.
- Role-based UI visibility from the built-in role matrix, org-wide vs institute scope, and a
  read-only banner for suspended/cancelled organizations. The API still enforces permissions.
- Token kept in memory and sessionStorage only; any 401 clears the session and returns to sign-in.
- Mobile-friendly responsive layout.
- Vitest unit/component tests and a Playwright end-to-end test (login then create institute),
  run by `npm run test:e2e` against a fresh e2e database, real backend and built frontend.

### Changed
- README, ARCHITECTURE.md, ROADMAP.md and docs/README.md updated for Phase 1B.

## 2026-12-20 (external review fixes)

An independent review (OpenAI) reported 18 security findings, 11 backend findings, 11 regulatory-doc
findings and test gaps. Each was checked against the code and sources; fixes below.

### Security and correctness
- An unused invitation could undo a later revocation: revoking now expires that person's pending
  invitations, and an invitation issued before a revocation is refused (`INVITATION_SUPERSEDED`);
  reactivation is audited as `MEMBERSHIP_REACTIVATED`.
- Invitation acceptance allowed unlimited password guesses for existing accounts: now throttled and
  recorded like sign-in.
- Lockout counted per login only (easy lock-out of others): now 5 per login + address, 20 per login overall.
- `trustProxy: true` let clients forge IPs in audit/lock records: now `TRUST_PROXY` (default loopback).
- Acceptance ignored suspended organizations and disabled accounts: both refused.
- The last active ORG_ADMIN could be revoked: refused (`LAST_ADMIN`).
- Trade-unit PATCH skipped the create rules (shift 6/7/8 on 2-year trades, third shift, reviving a
  de-affiliated unit): shared validation for create and edit.
- Third shift: API now treats SIDH shift 3 and 8 as third shifts (8 by assumption, configurable).
- Impossible dates (2026-02-30) and out-of-range values gave 500: now 422. Unknown PATCH fields
  (e.g. `mis_code`) are refused instead of silently dropped. Query `institute_id` validated.
- Refused permissions are audited (`PERMISSION_DENIED`). `last_seen_at` written at most every 5 minutes.
- Institute list for institute-level staff now requires `institute.view` in that institute.
- Misleading transaction-isolation comment corrected; clearer message for district/state mismatches.

### Schema (migration 0002)
- Foreign key on `trade_subjects.effective_from_session_id`; 1–60 seats per trade unit; one
  reservation percentage per state, year and category.
- A fresh install records the migrations it already contains in `schema_migrations`.
- Normative fee rows moved from `schema.sql` to `seeds/004_normative_fee.sql`.

### Documentation
- REGULATORY_COMPLIANCE.md rewritten: a Status column (DB / API / Data / Planned) instead of claiming
  enforcement that is not built, and a Sources table with links for every rule.
- API.md, openapi.json, SECURITY.md, DEPLOYMENT.md, RUNBOOK.md, OPEN_QUESTIONS.md updated.
- `check_docs.py` read files in the system encoding (cp1252 on Windows, garbling ✓): now UTF-8.

### Tests
- Backend 24 tests (was 17), database rule tests: 58 at that time (was 50).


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
- Multi-institute SaaS schema (95 tables) for MySQL 8, checked against DGT AITT 2026 guidelines,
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
