# Roadmap

## Phase 0 — Foundation (this commit)
- [x] Multi-tenant SaaS schema (95 tables), checked against DGT, SIDH, NIMS, Affiliation Norms 2025, Bihar rules
- [x] Database rule tests (`database/tests/run.sh`) and CI on MySQL 8.0 and MariaDB 10.11
- [x] Regulatory compliance map, DB vs API rules, ER diagrams, open questions
- [x] Application stack: TypeScript end to end (Fastify + Kysely, Vue 3), MySQL 8, VPS hosting
- [ ] Resolve `OPEN_QUESTIONS.md` item 3 with BCECEB (item 1 has a working decision)

## Phase 1 — MVP for one ITI
1. [x] Auth, organizations, institutes, roles and permissions, invitations, audit log (API)
   - [x] Platform admin screens: customer list and onboarding (organization, subscription, first administrator invitation)
2. [x] Masters read API; shifts and trade units (ITSU); seat matrix (SIDH seats and approved instructors per trade unit and session)
   - [x] Platform masters screens: plans, trades and subjects, sessions and intakes, exam cycles
   - [x] Platform masters editing (create and change trades, subjects, sessions, exam cycles)
   - [x] Change intakes (keeps a source-order date history) and plans
   - [x] Message worker for `notification_outbox` (email/SMS), so invitations reach people in production
   - [x] Phase 1B: Vue frontend for login, organization/institute setup, staff, shifts, trade units
3. [x] Admission and enrollment, document upload, SIDH trainee verification and PRN
   - [x] Earlier examinations of a trainee, with a check against the marksheet; photo and signature shown
   - [x] Seats by reservation category, limits on transfers, no second admission in a trade with an NTC
4. [x] Fee: heads, structures (category-wise, normative cap), accounts, payments, receipts,
   cash drawer, waivers, refunds, reversals, ledger reports
   - [x] Refund path for fully paid fees: caution money, and trainees who withdraw (their account closes at once)

### Before the pilot
- [x] Refund rule decided (`docs/modules/FEE.md`); a rule of Bihar DET would replace it
- [x] Decided: fee dues do not block exams or NTC (`docs/modules/FEE.md`)
- [ ] Message delivery: connect the outbox worker to a real email/SMS provider
- [x] Backup and restore-check scripts (`npm run backup`, `npm run backup:check`)
- [ ] Set up the server and HTTPS, schedule the daily backup, and practise one restore (`docs/DEPLOYMENT.md`)
- [ ] Load the ITI's real trade units, seat matrix and fee structure, and check them with its Principal

## Phase 2 — Training and examination
5. [x] Working days, attendance (daily and monthly), makeup
6. [x] Formative assessment, exam cycles, exam fee, hall-ticket eligibility (figures are typed into SIDH; no
   direct upload, because SIDH publishes no import format or API)
7. [x] Exam results, supplementary attempts, corrections by order, marksheets, NTC and other certificates

## Phase 3 — Compliance and SaaS
8. [x] Instructors and NIMS mapping, DST MoUs, affiliation events, compliance records, grading
9. [x] SaaS billing: plans, subscriptions, GST invoices with payments, usage limits, module switches (online payment
   needs a payment gateway account)
10. [x] Fee and compliance reminders (SMS/WhatsApp/email, off until switched on), organization-wide dashboard
11. [x] Every State and Union Territory: districts, seat categories and quotas, admission rules per State (Platform masters > States)
    - [ ] Enter the 2026 rules of the States without an official source (`OPEN_QUESTIONS.md` item 17), each before its first ITI starts

## Phase 4 — Pilot
- [x] Automated end-to-end cases: admission → NTC, transfer between ITIs, Year 2 fee, waiver,
  cheque bounce, makeup eligibility, PRN cut-off ([list](testing/E2E_TEST_SUITE.md#automated-journeys))
- [x] Whole flow tried by hand in a browser with the demo ITI, role by role, against the DGT and SIDH rules (24.12.2026)
- [x] Second review of all code, tables and screens for unfinished, broken, repeated and unused parts (24.12.2026)
- [x] Every action of every role tested in the browser with dummy data, and all 36 States and UTs up to the PRN (24.12.2026)
- [x] Installation, update, restart, backup and full restore rehearsed on a fresh Ubuntu 24.04 (24.12.2026; HTTPS needs the real domain)
- [ ] Pilot at one ITI for 1–2 months, then roll out to the remaining ITIs
