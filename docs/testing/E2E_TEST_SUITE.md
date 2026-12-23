# End-to-End Test Suite — ITI SaaS ERP (CTS / DGT / SIDH Compliance)

| Item | Detail |
|---|---|
| Document | Official End-to-End (E2E) Test Scenario Suite and Detailed Test Cases |
| System | ITI SaaS ERP — multi-tenant ERP for ITIs (CTS trades, admissions, fees, training, compliance) |
| Version | 1.0 |
| Date | 22 December 2026 |
| Prepared by | QA Lead (Senior QA Lead / Indian Education ERP Specialist) |
| Audience | QA, engineering, product, institute pilots, internal audit |
| Regulatory baseline | DGT (MSDE), NCVT/NCVET and SCVT rules, Skill India Digital Hub (SIDH) trainee/instructor upload rules, Affiliation Norms 2025, DST policy, NIMS, Normative Fee order, state prospectus (Bihar ITICAT-2026) |
| Source of truth for rules | [`../REGULATORY_COMPLIANCE.md`](../REGULATORY_COMPLIANCE.md), [`../ROLES_AND_PERMISSIONS.md`](../ROLES_AND_PERMISSIONS.md), module notes in [`../modules`](../modules), [`../../database/schema.sql`](../../database/schema.sql) |
| Related docs | [`../../frontend/README.md`](../../frontend/README.md) (Playwright e2e), [`../../backend/README.md`](../../backend/README.md) (API tests), [`../RUNBOOK.md`](../RUNBOOK.md) |

> This suite is a QA deliverable. It does not change application code. Each case is tagged with a build status: **Ready** (flow exists in the current build and can be automated/run), **Conditional** (exists but depends on external SIDH/DB/state inputs), or **Planned** (rule is regulatory and schema-ready, but the module API/UI is on the roadmap — see `../ROADMAP.md`). Planned cases are release gates for the phase named in the module note; do not mark them failed in the current build.

## 1. Purpose and objectives

1. Prove that the ERP enforces DGT/MSDE and state (SCVT) trainee, admission, fee, training, examination and affiliation rules.
2. Prove that data sent to SIDH (trainee, instructor, batch, exam) meets SIDH upload formats (Annexure-II value sets, unique mobile, PRN rules).
3. Prove that access control follows the role matrix, institute scope and separation of duties.
4. Prove that money flows (fee collection, waiver, refund, reversal, drawer) are accurate, auditable and gap-free.
5. Prove that tenant data is isolated and every regulated change is audited.

## 2. Scope

### 2.1 In scope (end to end, UI + API + database checks)

| Area | Screens / APIs | Regulation anchor | Status in build |
|---|---|---|---|
| Platform administration: plans, organizations, masters, normative fee caps, intake calendar | Platform admin screens | DGT calendar and normative fee order; SaaS commercial rules | Ready |
| Organization onboarding, institutes, affiliation data, setup (shifts, trade units, seat matrix) | Organization, Institutes, Shifts, Trade units, Seat matrix | Affiliation Norms 2025 (ch. 2–4, 7, 10) | Ready |
| Staff, invitations, built-in and custom roles, per-person overrides | Staff, Roles, Permissions | Role matrix; separation of duties | Ready |
| Students and documents (Aadhaar last-4 only, SIDH fields) | Students | SIDH Revised Trainee Verification Schedule (Annexure-II) | Ready |
| Batches, admissions, approvals | Batches, Admissions | CTS admission rules, ITICAT, Bihar seat rules | Ready |
| Enrollments, SIDH verification, PRN, withdrawal, transfer | Enrollments | PRN/cut-off, Non-Aadhaar nodal ITI, consent-before-KYC | Ready |
| Fee setup, normative caps, accounts, collection, drawers, approvals, reports | Fee setup … Fee reports, printed receipt | Normative fee cap; category-wise structures; refundable caution deposit | Ready (cap check and ledger rules enforced in API/DB) |
| Training, attendance, formative assessment, exam eligibility | `/attendance`, `/assessment`, `/exams` | DGT Mains/Supplementary guidelines, CTS 2.0 curricula | Built |
| AITT results, certificates | Results and certificates | DGT Mains/Supplementary guidelines, CTS 2.0 curricula | Ready |
| Compliance workflow: affiliation events, DST MoU, NIMS/IPRN, compliance records, grading | Compliance | Affiliation Norms 2025, DST policy, NIMS guidelines | Ready |
| Subscription billing and invoicing | Plans and organization subscription fields | GST / commercial (not a DGT rule) | Built; tested in `billing.test.ts` and `platform.spec.ts` |

### 2.2 Out of scope

- Direct SIDH API calls in test (the ERP records verification and batches; SIDH upload itself is a manual/portal step unless a sync job is built).
- Payment gateway integration and GST invoice filing.
- Load/performance of SIDH portals, biometric hardware, and third-party NIMI deposits.
- Live state counselling portals (BCECEB allotment file import is simulated with manual entry).

## 3. Regulatory reference key

Codes used in test cases below. Full citations, links and enforcement status are in [`../REGULATORY_COMPLIANCE.md`](../REGULATORY_COMPLIANCE.md).

| Ref | Rule / document |
|---|---|
| R-AGE | Minimum age 14 years completed on first day of session; age cutoff is intake data (2026: 17-08-2026); Bihar override: 17 years for Mechanic Motor Vehicle and Mechanic Tractor |
| R-SIDH-A2 | SIDH trainee upload Annexure-II value sets: gender Male/Female/Others; category General/OBC/SC/ST with EWS as separate Yes/No; qualification 8th/10th/12th/Diploma/Graduate and above; PwD category Blind/Deaf/Motor Disability/Mental Disability; names < 100 chars; mobile 10 digits without +91/0 and unique per trainee; StateRegNumber alphanumeric and unique; TraineeType Private/Trainee |
| R-SIDH-UNIT | Shift 1/2/3 or 6/7/8 (6-month trade session II); unit 1–40; shift 3 only in DST mode |
| R-PRN | Only trainees with a valid PRN are ACTIVE for academic/exam purpose; no PRN by `prn_cutoff_date` = DEACTIVATED; no later claims |
| R-CONSENT | Consent before Aadhaar e-KYC; refusing Aadhaar/APAAR never blocks verification; Non-Aadhaar verified at a Nodal ITI with MIS code and reason |
| R-ITICAT | Bihar Govt ITI admission via ITICAT (BCECEB): counselling round and pool required; 75% district seats and 25% open seats; district seat needs district; privately run ITIs use Directorate enrollment |
| R-SEAT-BR | Bihar seat split SC 16, ST 1, EBC 18, BC 12, RCG 3, EWS 10, UR 40 (=100%); ex-servicemen 5% horizontal; seat category and horizontal quota checked against state reservation rules |
| R-MEDFIT | Bihar Govt ITI admission only after being declared medically fit |
| R-NORMFEE | Private ITI normative annual fee: Engineering ₹26,000, Non-Engineering ₹21,200; 5% of the base fee added for each year from 2024 (₹29,900 and ₹24,380 in 2026), unless an amount is confirmed for the year; charging above is a de-affiliation ground (Affiliation Norms 2025, 7.2(vi)) |
| R-BIHAR-FEE | Category-wise fee (e.g. SC/ST ₹20/month, others ₹70–₹50/month) and ₹500 refundable caution deposit (confirm current amounts before go-live) |
| R-AFFIL | Affiliation valid 6 years; renew 1 year before expiry; apply 1 year before; processes (add trade/unit, shifting, name change, merger, SCVT→NCVET, DST, renewal, de-affiliation) need an order to be APPROVED |
| R-DST | DST: valid industry MoU; MoU ≥ 3 years (engineering) / ≥ 2 years (non-engineering); industry ≥ 40 employees and ₹1 crore turnover (engineering) / ≥ 6 and ₹10 lakh (non-engineering); OJT plan signed by Principal, Trade Instructor and Company Supervisor; reapply 6 months before MoU ends; third-shift DST units ≤ base units; formative assessment by ITI and industry with equal weightage; practical exam by ITI |
| R-NIMS | All instructors registered on NIMS by ITI; Authorized ITI approves; IPRN issued by NIMS; only APPROVED instructors with IPRN produce seat matrix |
| R-RECORDS | Compliance records: water tests every 3 months, disinfection logs, evacuation drills, structural audit, fire and structural safety certificates, lease deed, electricity bills, salary proof, each with due reminder |
| R-GRADE | Govt ITI grading ≥ 2.0 required to admit private candidates (private candidates only in Govt ITIs) |
| R-ATT | Hall ticket: attendance ≥ 80% and formative assessment ≥ 60% and exam fees paid; states may relax; 50–80% attendance can be made up only after ITI declaration and Principal approval; working days per State SSDEC |
| R-HOURS | 1,200 learning hours + 150 OJT/project hours per year |
| R-AITT-MAIN | AITT Mains 2026 CBT: 2 hours, 75 questions, 150 marks; pass 33% in Trade Theory and Employability Skills; CBT fee ₹213 per trainee via SIDH or NIMI bulk deposit with proof |
| R-AITT-PASS | Trade practical and formative assessment pass mark 60%; other subjects 33% (CTS 2.0); no grace marks; practical marks uploaded by examiners, no practical marks = absent; OJT/project marks needed before marksheet/certificate |
| R-ATTEMPTS | One main + three supplementary attempts; registration expiry as state rule (1.5 years after training or attempts, whichever earlier — state source only) |
| R-CORR | Result corrections only through `exam_result_corrections` with an order reference |
| R-PRIVACY | Aadhaar number never stored in `document_number` for AADHAAR (vault reference + last 4 digits only); no +91 prefix in mobile |
| R-SOD | Separation of duties: accountant collects money but does not approve waivers/refunds/reversals; approvals need Principal/ORG_ADMIN (`fees.approve`) |
| R-SUB | One live subscription per organization; SUSPENDED/CANCELLED organization gets read-only (`*.view`) access |
| R-LIMIT | Plan limits `max_institutes`, `max_students`, `max_users` snapshotted on subscription; plan feature switches (e.g. EXAM, CERTIFICATE, SMS) |

## 4. Test approach

### 4.1 Levels

| Level | What it proves | Tooling in repo |
|---|---|---|
| L1 Unit/component | Screen logic, i18n, permission gates | Vitest (`frontend/tests`, `npm test`) |
| L2 API + DB integration | API validation, DB constraints, ledger arithmetic, tenancy | Backend tests + `database/tests` |
| L3 Browser E2E (this suite) | Real user journeys across roles, browsers, UI + API + DB state | Playwright (`frontend/e2e`, `npm run test:e2e`) or manual execution with evidence |
| L4 UAT | Institute staff run a real admission and fee cycle on pilot data | Manual, signed UAT sheet |

### 4.2 Environments

| Environment | Purpose | Data |
|---|---|---|
| Local/dev | Authoring and debug | Seed (`001`–`004`) plus fixtures in §6 |
| Staging (DB-backed) | Release regression for this suite | Fresh database, E2E seed, separate `E2E_DATABASE_URL` |
| Pilot/UAT | Real institute validation | Anonymised real data, trained staff |

Browser matrix: latest stable Chrome (primary, `channel: chrome`), Edge, Firefox; viewport 1366×768 desktop and 768×1024 tablet; language check in English and Hindi (`hi`).

### 4.3 Entry criteria

- Build deployed on staging with migrations and seeds applied; health endpoint and sign-in work.
- Test data fixtures loaded (§6); at least one platform admin, one organization (TRIAL and one ACTIVE), two institutes in two states (one Bihar, one non-Bihar), and staff for every built-in role.
- SIDH/mock inputs ready: sample PRN, IPRN, ITICAT allotment data, medical certificate file.
- Known planned scope items agreed (see §2 status column) so they are not logged as defects.

### 4.4 Exit criteria

- 100% P0 executed; ≥ 95% P1 executed; no open P0 defects; no open P1 regulatory defects (data integrity, money, PRN, consent, audit, tenant isolation).
- All money totals reconcile to the paisa between ledger, receipts, drawer and reports.
- Audit trail present for every state change in executed P0 cases.
- Traceability matrix (§8) shows each regulation has at least one passed case or an approved planned-phase exception.

### 4.5 Priority and defect severity

| Priority | Meaning |
|---|---|
| P0 | Regulatory breach, data loss, wrong money, cross-tenant leak, audit/consent/PRN violation |
| P1 | Main flow blocked or wrong result with workaround; role/scope bypass |
| P2 | Usability, labels, Hindi text, report formatting, edge UI |
| P3 | Cosmetic |

Severity: S1 Critical (P0 breach), S2 Major (flow broken), S3 Minor, S4 Cosmetic. Every defect must state case ID, regulation ref, actual vs expected, evidence (screenshot/API log/DB query) and data used.

### 4.6 Evidence and traceability

For each executed case record: build/commit, environment, date/time (IST), tester, role, input data, DB check output, screenshot/video path (Playwright trace or manual screenshot), result (Pass/Fail/Blocked/Not Run), defect ID. Use a standard run sheet (columns from the run header) attached to the release record.

## 5. Roles and test accounts

| Code | Account | Role / scope | Used for |
|---|---|---|---|
| PA | platform-admin | Platform admin | Plans, organizations, global masters, normative caps |
| OA1 | org-admin-a | ORG_ADMIN, organization A (Bihar) | Setup, all org actions |
| OV1 | org-viewer-a | ORG_VIEWER, organization A | Read-only checks |
| PR1 | principal-a1 | PRINCIPAL, institute A1 (Bihar Govt ITI) | Approvals, institute setup, admissions, fees approve, compliance |
| AC1 | accountant-a1 | ACCOUNTANT, institute A1 | Collection, fee setup, drawer, reports; must not approve |
| CK1 | clerk-a1 | CLERK, institute A1 | Students, admissions (maker), training/exam view |
| IN1 | instructor-a1 | INSTRUCTOR, institute A1 | Attendance and formative marks, read views |
| PR2 | principal-a2 | PRINCIPAL, institute A2 (other state / private ITI) | Cross-institute isolation, normative cap |
| OA2 | org-admin-b | ORG_ADMIN, organization B | Tenant isolation |
| SUSP | org-suspended | ORG_ADMIN on SUSPENDED organization | Read-only rule |

Default rule for negative security cases: an API call from a wrong-scope user must return 403/404 (never data) and must write no audit entry except the security log if implemented.

## 6. Test data fixtures

| Fixture | Value / rule |
|---|---|
| States/districts | Bihar (state code in seed) and one other state; districts including Patna and Gaya |
| Trades | One Engineering trade (e.g. Electrician), one Non-Engineering trade (e.g. Mechanic Tractor / MMV for Bihar age override), duration 24 months (2-year) and one 6-month trade if seeded |
| Session/intake | CTS session 2026-27; intake age cutoff 2026-08-17; PRN cutoff set in intake dates; admission window open for the test intake |
| Reservation | Bihar seed split (SC/ST/EBC/BC/RCG/EWS/UR) plus horizontal ex-servicemen category; non-Bihar state rules |
| Students | S1 valid (DOB making age ≥ 14 on cutoff), S2 under-age (DOB making age < 14), S3 Bihar MMV age 16 (fails 17 override), S4 with duplicate mobile of S1, S5 PwD with category, S6 EWS yes with General category |
| Documents | PDF/JPEG under max size; oversized file > `MAX_UPLOAD_BYTES`; empty file; AADHAAR without number |
| Batches | B1 institute A1, trade Engineering, intake 2026-27, capacity 20; B2 private institute A2 same trade |
| Fee structures | Org template (institute_id NULL) Engineering Year 1 and Year 2; category-wise Government structure (SC/ST vs General); private institute structure at cap and one above cap |
| Normative caps | Engineering 26,000 and Non-Engineering 21,200 base; yearly amounts confirmed for 2024–2026 per state |
| Verification | PRN sample (e.g. `PRN2026A1`), consent timestamp, Nodal ITI MIS code, non-Aadhaar reason |
| Payment instruments | Cash drawer with opening balance; UPI reference; cheque with bounce scenario |

## 7. Scenario overview and detailed test cases

### Automated journeys

`npm run test:e2e` in `frontend/` runs these in a browser against a fresh database:

| File | Journey |
|---|---|
| `setup.spec.ts`, `office.spec.ts`, `money.spec.ts`, `class.spec.ts`, `register.spec.ts` | Every action of each role, with refusals, returns, cancellations and corrections: society administrator; clerk and Principal; accountant; instructor and exams; compliance |
| `masters.spec.ts`, `account.spec.ts` | Every master of the platform team added and corrected; forgotten password, two-step sign-in, invoice cancelled, data erased |
| `india.spec.ts` | One society with ITIs in Bihar, Delhi and Kerala |
| `journey.spec.ts` | Admission → PRN → Year 1 with makeup → transfer to another ITI → Year 2 → NTC; PRN cut-off and a late PRN |
| `fees.spec.ts` | Bounced cheque, waiver, Year 2 fee |
| `admission.spec.ts` | Missing documents at approval; seats by reservation category |
| `attendance.spec.ts`, `exam.spec.ts`, `results.spec.ts` | Attendance and makeup; marks to hall ticket; result, supplementary, correction, certificate |
| `oversight.spec.ts` | Cash drawer from opening to closing, printed receipt, due date of a batch and defaulters, audit log, SIDH list |
| `refund.spec.ts` | Caution money: settled by one person, paid by another |
| `compliance.spec.ts`, `dashboard.spec.ts` | Instructors, MoU, renewals; dashboard and automatic messages |
| `platform.spec.ts`, `app.spec.ts` | New customer, invoice, suspension, masters; sign-in, institute, seat matrix, Hindi |

### 7.0 Case index

| Module | Cases | Ready | Conditional | Planned |
|---|---|---:|---:|---:|
| A. Access, onboarding and SaaS platform | TC-ACC-01..06, TC-SAAS-01..04 | 9 | 1 | 0 |
| B. Organization, institute and setup | TC-ORG-01..03, TC-INS-01..04 | 7 | 0 | 0 |
| C. Users, roles, permissions and audit | TC-SEC-01..06 | 6 | 0 | 0 |
| D. Platform masters and calendar | TC-MST-01..06 | 6 | 0 | 0 |
| E. Students and documents | TC-STU-01..06 | 6 | 0 | 0 |
| F. Batches | TC-BAT-01..02 | 2 | 0 | 0 |
| G. Admissions | TC-ADM-01..08 | 8 | 0 | 0 |
| H. Enrollment and SIDH verification | TC-ENR-01..07 | 7 | 0 | 0 |
| I. Fee setup and normative cap | TC-FS-01..06 | 6 | 0 | 0 |
| J. Fee accounts and charges | TC-FA-01..04 | 4 | 0 | 0 |
| K. Fee collection, drawer, receipts | TC-COL-01..06 | 6 | 0 | 0 |
| L. Waivers, adjustments, refunds, reversals | TC-APR-01..07 | 7 | 0 | 0 |
| M. Fee reports | TC-REP-01..05 | 5 | 0 | 0 |
| N. Training, attendance, exam eligibility | TC-TRN-01..04, TC-EXM-01..05 | 8 | 1 | 0 |
| O. Results, attempts, certificates | TC-RES-01..05 | 5 | 0 | 0 |
| P. Compliance, affiliation, NIMS, DST | TC-CMP-01..07 | 7 | 0 | 0 |
| Q. Security, tenancy, UI, i18n, non-functional | TC-SYS-01..06, TC-UI-01..03 | 9 | 0 | 0 |
| **Total** | **110 cases** | **108** | **2** | **0** |

### A. Access, onboarding and SaaS platform

#### TC-ACC-01 — Sign in, session and logout
- **Priority:** P0 | **Role:** any | **Status:** Ready | **Regulation:** R-SOD (access control), R-SUB
- **Preconditions:** Active user (OA1) exists; account not suspended.
1. Open `/login`, enter valid email and password → user lands on `/institutes` (or role landing) with name and organization shown in header.
2. Reload the page → session persists (token valid); no re-login.
3. Sign out → returns to `/login`; pressing Back does not show private data.
4. Enter wrong password 5 times → generic error message, no account enumeration, attempt logged/rate-limited as designed.
5. Open protected URL in new private window → redirect to `/login`.

#### TC-ACC-02 — Invitation acceptance and first sign-in
- **Priority:** P0 | **Role:** invited ORG_ADMIN / staff | **Status:** Ready | **Regulation:** R-SOD
- **Preconditions:** Platform admin created an organization; invitation exists in `notification_outbox` with a token link (handed over manually).
1. Open `/accept-invitation?token=…` as a new user → form asks for name and password.
2. Submit weak password or mismatched confirmation → validation error, no account created.
3. Submit valid details → account is active, invitation is consumed, membership is created with the invited role.
4. Reuse the same token → rejected (single use), message says invitation is used/expired.
5. Sign in → user sees only permitted navigation; wrong permissions are absent from menu and blocked by route guard.

#### TC-ACC-03 — Suspended organization gets read-only access
- **Priority:** P0 | **Role:** SUSP (`ORG_ADMIN` in SUSPENDED organization) | **Status:** Conditional (needs platform status action) | **Regulation:** R-SUB
- **Preconditions:** Organization B is SUSPENDED/CANCELLED in platform data; org admin account exists.
1. Sign in as SUSP → can open institutes and view permitted `*.view` pages.
2. Try create/edit institute, invite staff, create student/admission, collect fee via UI and API → blocked with 403/read-only message; no data changed.
3. Check audit log → no write action recorded; page shows read-only notice if implemented.

#### TC-ACC-04 — Onboard trial organization within plan limits
- **Priority:** P0 | **Role:** PA | **Status:** Ready | **Regulation:** R-LIMIT, R-SUB
- **Preconditions:** PA signed in; plans exist (Trial and a paid plan).
1. Open Platform organizations → list shows existing organizations with status.
2. Create organization with plan having `trial_days` and `max_institutes = 1`, state Bihar, GST state code → organization created in TRIALING status; subscription snapshot shows price/cycle/limits; invitation row created for ORG_ADMIN.
3. Open the new organization detail → institute count 0, subscription and limits visible.
4. As new ORG_ADMIN create first institute → saved; create second institute → blocked by limit (clear message).
5. Check that the plan snapshot does not change when the platform edits the plan later (snapshot integrity).

#### TC-ACC-05 — Subscription state transitions (TRIALING → ACTIVE → PAST_DUE → CANCELLED)
- **Priority:** P1 | **Role:** PA / system job | **Status:** Ready | **Regulation:** R-SUB, R-LIMIT
- **Preconditions:** `PLATFORM_LEGAL_NAME` is set on the server; a paid plan exists.
1. Trial expires unpaid → status EXPIRED and API is read-only.
2. Issue an invoice and record its payment in two parts → ACTIVE only after the second; modules of the plan open (`FEES`, `TRAINING`, `EXAM`, `COMPLIANCE`).
3. Paid period ends → PAST_DUE; grace days apply as configured, then EXPIRED.
4. Cancel → CANCELLED; only one live subscription exists per organization (DB rule verified with an attempted second insert).

#### TC-ACC-06 — Platform admin screens are inaccessible to org users
- **Priority:** P0 | **Role:** OA1, PR1 | **Status:** Ready | **Regulation:** R-SOD
1. As org admin/principal call `/platform/organizations`, `/platform/plans`, `/platform/masters` APIs → 403.
2. Try `/platform/organizations/new` in browser → guard blocks; no platform menu item shown.
3. Platform user has no organization shortcut to org-only pages unless intended.

#### TC-SAAS-01 — Plan create/edit with features
- **Priority:** P1 | **Role:** PA | **Status:** Ready | **Regulation:** R-LIMIT
1. Platform masters → Plans → Add plan: code, name, price, cycle, max institutes/students/users, trial days, public flag, status → plan saved and appears in list.
2. Add two features (e.g. `reports` limit 5, `exam` enabled) → saved with plan.
3. Edit plan, change price and disable a feature → PATCH omits `code`; saved; earlier organizations keep snapshot.
4. Duplicate code → validation error.
5. Invalid values (negative price, 0 limits where invalid) → error shown, nothing saved.

#### TC-SAAS-02 — Global masters: trades, trade subjects, sessions, exam cycles
- **Priority:** P0 | **Role:** PA | **Status:** Ready | **Regulation:** R-AGE, R-HOURS, R-AITT-MAIN
1. Add trade: CTS code/name, trade type Engineering/Non-Engineering, duration months, NSQF level, min qualification, min age, curriculum version → saved; shows in org trade lists.
2. Add trade subject to trade: theory/practical/employability/OJT type, max marks 150 (CBT), pass marks per CTS 2.0 (33% theory/ES, 60% practical/formative), hours → saved; validation rejects pass marks above max.
3. Add academic session (e.g. 2026-27) → saved.
4. Add exam cycle for session: name, min attendance 80, min FA 60, makeup floor 50, CBT fee 213, min learning hours 1200, OJT 150, exam dates → saved; visible on org masters.
5. Edit exam cycle to align with a new circular → changes audited; earlier batches/exam snapshots unaffected.

#### TC-SAAS-03 — Academic intake dates, revision history and change reason
- **Priority:** P0 | **Role:** PA | **Status:** Ready | **Regulation:** R-AGE, R-PRN, R-AFFIL
1. Add intake under session: training pattern (REGULAR/BATCH I/BATCH II), age cutoff date 2026-08-17, admission start/end, verification start date, expected exam period, PRN cutoff → saved.
2. Edit an intake date without `change_reason` → API rejects (reason required when any of the date fields changes).
3. Edit with `change_reason` → saved and history row appears with old/new values and reason.
4. Check `GET /masters/intakes` hides internal fields but platform history shows full dates.

#### TC-SAAS-04 — Platform normative fee caps and yearly confirmation
- **Priority:** P0 | **Role:** PA | **Status:** Ready | **Regulation:** R-NORMFEE
1. Add cap: trade category Engineering, base annual fee 26000, escalation method NOT_SPECIFIED, effective year 2024 → saved.
2. Attempt duplicate cap for same category/year → rejected.
3. Add Non-Engineering cap 21200 → saved.
4. Set confirmed yearly fee for cap/year (e.g. 2026) via “Confirmed yearly fee” → yearly row appears; used later by fee setup cap warning/API.
5. Edit an existing cap status/date → saved; values audited.
6. State-specific override cap (state_id set) can be added and is chosen over national cap for that state.

### B. Organization, institute and setup

#### TC-ORG-01 — Organization profile and state/GST data
- **Priority:** P1 | **Role:** OA1 | **Status:** Ready | **Regulation:** R-AFFIL, R-SUB
1. Open Organization page → name, status, subscription and limits visible.
2. Edit allowed profile fields (name/address/state) → saved; audit entry recorded.
3. As ORG_VIEWER try to edit → form and save disabled/403.
4. View organization as OA2 (other tenant) → 403/no data leak.

#### TC-ORG-02 — Institute creation with affiliation data
- **Priority:** P0 | **Role:** OA1 | **Status:** Ready | **Regulation:** R-AFFIL, R-SIDH-A2
1. Institutes → Add institute: official name, short name, MIS code, ownership GOVT/PRIVATE, address, district, state, affiliation valid until → saved if MIS code unique.
2. Duplicate MIS code or missing required fields → validation error.
3. Create second institute in another state → saved; both appear in institute selector.
4. Affiliation expiry warning shown when `affiliation_valid_until` is within 1 year or past (if warning built).
5. Edit institute: MIS code/ownership immutable where required; PATCH accepted with audit.

#### TC-ORG-03 — Setup: shifts, trade units and seat matrix
- **Priority:** P0 | **Role:** PR1 / OA1 | **Status:** Ready | **Regulation:** R-SIDH-UNIT, R-NIMS, R-AFFIL
1. Shifts page: add shift with SIDH shift code (1/2/3 or 6/7/8), unit no 1–40, training mode, trade → validation blocks unit outside 1–40 and shift 6/7/8 on non-6-month trade.
2. Try shift 3 without DST mode → rejected; with DST mode where required → accepted per rule.
3. Trade units page: map trade and unit; third-shift DST units cannot exceed base units (if enforced in UI/API).
4. Seat matrix page: enter seats per unit per session/intake → saved; total cannot exceed batch capacity rules; seats generated only from approved instructor mapping when NIMS module is active.
5. Attempt unit with shift 1 in DST-only context or invalid combination → error shown.

#### TC-INS-01 — Institute detail and scoping
- **Priority:** P1 | **Role:** PR1, AC1, CK1, IN1 | **Status:** Ready | **Regulation:** R-SOD
1. Each institute user opens institutes page → sees only their institute (institute selector does not list other institute data).
2. PR1 opens institute A2 by URL/API → 403/404.
3. ORG_ADMIN/VIEWER can read both institutes.

#### TC-INS-02 — Setup permission gating
- **Priority:** P1 | **Role:** AC1, CK1, IN1 | **Status:** Ready | **Regulation:** R-SOD
1. AC1 opens Shifts/Trade units → read-only; add/edit buttons hidden.
2. Direct API POST/PATCH setup endpoints as AC1 → 403.
3. PR1 edits setup for own institute → allowed; for other institute → 403.

#### TC-INS-03 — Institute compliance records data entry 
- **Priority:** P1 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-RECORDS, R-AFFIL
- **Preconditions:** Compliance UI/API Phase 3.
1. Add water test record with test date and next due date (3 months) → reminder date computed.
2. Add fire safety certificate, structural audit, lease deed, electricity bill, salary proof → each stores validity and next due.
3. Dashboard/list flags records due within configured window and overdue.
4. Uploading a new record for same type supersedes old due date; history retained.

#### TC-INS-04 — Affiliation events with order reference
- **Priority:** P1 | **Role:** OA1/PA | **Status:** Ready | **Regulation:** R-AFFIL, R-DST, R-GRADE
1. Record affiliation process (add trade/unit, shifting, name change, merger, SCVT→NCVET, DST conversion, renewal, de-affiliation, grading, inspection) → draft allowed.
2. Approve without order reference → rejected.
3. Approve with DGT/SCVT order reference and date → status APPROVED, history entry, effective date.
4. Renewal case shows reminder 1 year before affiliation expiry; de-affiliation ground checks (instructor shortage, fee above cap) visible in list.

### C. Users, roles, permissions and audit

#### TC-SEC-01 — Invite staff within permitted scope
- **Priority:** P0 | **Role:** PR1, OA1 | **Status:** Ready | **Regulation:** R-SOD
1. PR1 invites a CLERK for own institute → invitation created with CLERK role and institute A1 scope; invitee accepts and sees only A1.
2. PR1 tries to invite ACCOUNTANT? (allowed if Principal holds all permissions) → allowed; PR1 tries ORG_ADMIN or role containing a permission PR1 lacks → blocked (`CANNOT_GRANT`).
3. OA1 invites ORG_VIEWER org-wide → allowed; OA1 cannot grant a permission they do not hold (test with custom role).
4. PR1 tries inviting for institute A2 → 403.

#### TC-SEC-02 — Custom role creation and permission bounds
- **Priority:** P0 | **Role:** OA1 | **Status:** Ready | **Regulation:** R-SOD
1. Roles page → copy built-in role, tick/untick permissions, save with scope institute/org → role listed and available on invite form only to users holding all its permissions.
2. Create role with `fees.approve` as ACCOUNTANT scope? only OA1 can create → allowed only if creator holds it; test a role with permission creator lacks → `CANNOT_GRANT`.
3. Edit role removes a permission → existing members lose it after refresh; audit `ROLE_UPDATED`.
4. Delete unused role → success; delete role in use → blocked with explanation.
5. Duplicate role name/code → validation error.

#### TC-SEC-03 — Per-person permission overrides
- **Priority:** P0 | **Role:** OA1 | **Status:** Ready | **Regulation:** R-SOD
1. Staff → Permissions for a CLERK: add Allow `fees.view` → clerk now sees fees pages (permission added).
2. Add Block `admission.manage` for a PRINCIPAL or clerk → block wins over role; action hidden and API 403.
3. Attempt override on an ORG_ADMIN membership → rejected/field unavailable.
4. Attempt to change own overrides or own membership → rejected.
5. Audit logs `MEMBERSHIP_PERMISSIONS_UPDATED` with before/after.

#### TC-SEC-04 — Built-in role matrix spot checks
- **Priority:** P0 | **Role:** all accounts | **Status:** Ready | **Regulation:** R-SOD
1. ACCOUNTANT: has `fees.view/collect/manage`, lacks `fees.approve`, `admission.manage`, `compliance.*` → UI hides approval actions and API refuses them.
2. CLERK: has `admission.manage`, lacks `admission.approve`, `fees.collect`/`fees.approve` → can create admission, cannot approve or collect.
3. INSTRUCTOR: has `training.view/manage`, `exam.view`, `admission.view`; lacks `fees.*`, `setup.manage`, `admission.manage`.
4. PRINCIPAL: has `admission.approve`, `fees.approve`, `compliance.manage`; no org-level manage (`org.manage`, cross-institute).
5. ORG_VIEWER: read-only everywhere permitted; every POST/PATCH/DELETE blocked.

#### TC-SEC-05 — Audit trail for regulated changes
- **Priority:** P0 | **Role:** OA1/PR1/AC1 | **Status:** Ready | **Regulation:** R-SOD, R-CORR
1. Perform: login/approval/admission status change, document verify, fee head/structure edit, payment, waiver/refund/reversal approval, role change → each writes an audit entry with actor, org, institute, entity, old/new data, timestamp.
2. View audit page/API as ORG_ADMIN/VIEWER/PRINCIPAL → visible per permission (`audit.view`); accountant/clerk lack it.
3. Audit entries are append-only: no UI/API to edit or delete; verify via API attempts.
4. Timestamps in UTC/IST consistent as documented; actor is the acting user, not org admin.

#### TC-SEC-06 — Tenant and institute isolation
- **Priority:** P0 | **Role:** OA2, PR1 | **Status:** Ready | **Regulation:** R-SOD, R-PRIVACY
1. OA2 requests students/admissions/fees/institutes of organization A by ID → 403/404, empty lists.
2. PR1 requests records of institute A2 (students of org A in A2, admissions, cash drawers, fee reports) → blocked.
3. Fee reports with `institute_id` parameter from another org → rejected.
4. File download URL from another tenant → denied; signed URL expires.
5. List endpoints never include other tenants in counts or dropdowns.

### D. Platform masters and calendar

#### TC-MST-01 — Global masters visible to organization screens
- **Priority:** P1 | **Role:** OA1, PR1 | **Status:** Ready | **Regulation:** R-SIDH-A2
1. Public masters: states, districts, trades, trade subjects, reservation categories, academic sessions, intakes, exam cycles, normative fees load correctly on organization screens.
2. Filter districts by state, reservation categories by state, trades by type/duration.
3. Master edits by PA reflect after refresh without stale cache.

#### TC-MST-02 — Trade subject configuration matches CTS 2.0
- **Priority:** P0 | **Role:** PA | **Status:** Ready | **Regulation:** R-AITT-PASS, R-HOURS, R-AITT-MAIN
1. Configure theory CBT subject max 150, pass 50 (33%), theory hours; practical max 100 pass 60; formative pass 60; OJT/project subject marked assessment_type OJT_PROJECT with 150 hours.
2. Attempt pass marks greater than max marks → rejected.
3. Attempt non-numeric/negative values → rejected.

#### TC-MST-03 — Reservation categories and SIDH mapping
- **Priority:** P0 | **Role:** PA | **Status:** Ready | **Regulation:** R-SIDH-A2, R-SEAT-BR
1. Categories include state labels (EBC/BC/RCG) mapped to SIDH category General/OBC/SC/ST; EWS separate flag; PwD category separate.
2. Verify each row has valid `sidh_category`; invalid mapping rejected.
3. Bihar seed split totals 100% (16+1+18+12+3+10+40) and ex-servicemen 5% horizontal rule present.

#### TC-MST-04 — Session and intake linkage to batches
- **Priority:** P1 | **Role:** PA, PR1 | **Status:** Ready | **Regulation:** R-AGE, R-PRN
1. Create session 2026-27 with REGULAR intake and BATCH I/BATCH II intake for 6-month trades → each intake has dates.
2. Batch creation offers only intakes of the chosen session/trade type; selecting a 6-month trade offers BATCH intakes.
3. Editing session/intake date with reason updates history; new batches use new dates, existing batches keep snapshot rules.

#### TC-MST-05 — Exam cycle thresholds as data
- **Priority:** P1 | **Role:** PA | **Status:** Ready | **Regulation:** R-ATT, R-HOURS, R-AITT-MAIN
1. Create Mains 2026 cycle with attendance 80, FA 60, makeup floor 50, CBT fee 213, learning hours 1200, OJT 150, exam window dates.
2. Create Supplementary cycle with attempts max 3, same thresholds or state-relaxed attendance.
3. Invalid thresholds (attendance > 100, FA > 100, makeup floor > min attendance) → rejected.

#### TC-MST-06 — Normative fee lookup for state and trade category
- **Priority:** P0 | **Role:** PA/PR1 | **Status:** Ready | **Regulation:** R-NORMFEE
1. Normative fees list shows active caps with base fee, effective year, escalation method, yearly rows.
2. Filter by state/trade category; state-specific cap overrides national for that state.
3. Confirmed yearly fee for year missing → UI shows base/unconfirmed state clearly (not a guessed amount).
4. Non-authorized user (AC1) sees read-only card; cannot POST/PATCH caps.

### E. Students and documents

#### TC-STU-01 — Create student with SIDH Annexure-II validations
- **Priority:** P0 | **Role:** CK1 or PR1 | **Status:** Ready | **Regulation:** R-SIDH-A2, R-PRIVACY
1. Students → Add student: home institute = own institute, full name (<100 chars), father/mother, DOB, gender Male/Female/Others, category, EWS yes/no, PwD category (only if PwD), qualification 8th/10th/12th/Diploma/Graduate+, mobile 10 digits, email, address, district, state, pin code → saved; `student_code` generated by system.
2. Mobile with +91 or leading 0 or 9 digits → rejected.
3. Duplicate mobile within organization → rejected.
4. Name ≥ 100 characters → rejected.
5. PwD yes without category or invalid category → rejected.
6. STUDENT does not store Aadhaar number; only `aadhaar_last4` (4 digits) accepted if entered.

#### TC-STU-02 — Edit student without breaking identity fields
- **Priority:** P0 | **Role:** CK1 | **Status:** Ready | **Regulation:** R-SIDH-A2
1. Open student detail → edit name, mobile, category, address → saved; `student_code` and `home_institute_id` unchanged even if sent/omitted.
2. API PATCH with `student_code` or `home_institute_id` body keys → rejected (strict schema).
3. Duplicate mobile on edit → rejected; valid edit audit recorded.
4. Cancel edit resets form and edit state; next Add opens blank create form.

#### TC-STU-03 — Student list scope and permissions
- **Priority:** P1 | **Role:** AC1, IN1, OV1, CK1 | **Status:** Ready | **Regulation:** R-SOD
1. CK1 sees students of active institute; all org-visible students for admission selection come from org list.
2. User without `admission.view` in active institute (or user in another institute) sees no-permission message and no rows.
3. Switching active institute reloads list for that institute and clears selected student.
4. Search/filter by name/code/mobile works; no other-org students appear.

#### TC-STU-04 — Upload document (except Aadhaar number rule)
- **Priority:** P0 | **Role:** CK1 | **Status:** Ready | **Regulation:** R-PRIVACY, R-SIDH-A2
1. Open student → Upload document: doc type PHOTO/SIGNATURE/CASTE/INCOME/RESIDENCE/EWS/PWD/MARKSHEET/TC/MIGRATION/OTHER, number, issued by, issue date, remarks, file (PDF/JPEG within size) → document saved with status UPLOADED and file name/size.
2. Select doc_type AADHAAR and enter any document_number → blocked by UI (field hidden/disabled) and API rejects with `AADHAAR_NUMBER_NOT_STORED`.
3. Upload AADHAAR without number → allowed; only last 4 digits remain on student record.
4. Empty file → `EMPTY_FILE` error; file over limit → `FILE_TOO_LARGE`; both leave no DB row/file.
5. Upload as user without `admission.manage` → 403.

#### TC-STU-05 — Document verification workflow and download
- **Priority:** P1 | **Role:** PR1, CK1, OV1 | **Status:** Ready | **Regulation:** R-PRIVACY, R-SOD
1. PR1 marks UPLOADED → VERIFIED or REJECTED with remarks → status, verified_by and verified_at set.
2. Open document URL → signed URL loads file inline/download; URL expires and is tenant-scoped.
3. OV1/AC1 can view (where allowed) but cannot change status; IN1 cannot upload/verify.
4. Document list shows status tag, doc type, file size and verified date.

#### TC-STU-06 — Student record quality for SIDH upload
- **Priority:** P1 | **Role:** CK1 | **Status:** Ready | **Regulation:** R-SIDH-A2, R-PRIVACY
1. Export/list student fields mapped to SIDH Annexure-II names: names, gender, category, EWS yes/no, qualification, PwD, mobile, state reg number (on admission), trainee type.
2. Records with missing mandatory fields are flagged before SIDH upload (data completeness report or validation message).
3. No field contains Aadhaar full number in any API response or export.

### F. Batches

#### TC-BAT-01 — Create batch with capacity and intake window
- **Priority:** P1 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-AFFIL, R-SIDH-UNIT
1. Batches → Add batch: trade unit (with shift/unit), session intake, batch code, seat capacity (≤ seat matrix for unit), training start/end dates, training pattern → saved with trade name, duration and session label.
2. Duplicate batch code in institute → rejected.
3. Capacity greater than matrix seats (if matrix present) → warning/error per rule.
4. List shows batch status, capacity, dates; batch detail shows linked admissions count.

#### TC-BAT-02 — Batch selection and permissions
- **Priority:** P2 | **Role:** CK1, AC1 | **Status:** Ready | **Regulation:** R-SOD
1. AC1 sees batches read-only; create/edit hidden and API blocked.
2. Clerk can select only own-institute batches on admission form; switching institute clears batch selection.
3. Batch with full capacity still selectable in form but admission/approval warns or blocks per API capacity rule (verify configured behaviour).

### G. Admissions

#### TC-ADM-01 — ITICAT allotment admission with district seat (happy path)
- **Priority:** P0 | **Role:** CK1 (create), PR1 (approve) | **Status:** Ready | **Regulation:** R-ITICAT, R-SEAT-BR, R-MEDFIT
- **Preconditions:** Student S1 exists in organization; B1 (Govt ITI, Bihar, intake 2026-27) exists; ITICAT seat pool DISTRICT with district.
1. Admissions → Add admission: select student (org-wide list), batch B1, seat category (e.g. EBC), admission mode ITICAT, counselling round ONLINE, seat pool DISTRICT, seat district Patna, ITICAT roll number, merit rank, application date, medical fitness date, state reg number → form accepted.
2. Save → admission DRAFT created with application number; status history row DRAFT entry; audit entry.
3. Open admission → Submit admission → status SUBMITTED; history appended.
4. As PR1 (admission.approve) open admission → Mark under review → UNDER_REVIEW.
5. Approve with admission date, medical fitness date, medical certificate document, remarks → status APPROVED, admission date and certificate file saved, history row; seat count updated.

#### TC-ADM-02 — ITICAT validation: pool, round and district required
- **Priority:** P0 | **Role:** CK1 | **Status:** Ready | **Regulation:** R-ITICAT
1. ITICAT admission with seat pool NOT_APPLICABLE or counselling round NOT_APPLICABLE → rejected by API/DB rule (counselling round and pool required).
2. Seat pool DISTRICT without seat district → rejected.
3. District seat with district → accepted; OPEN seat with no district → accepted.
4. Save error is shown on form; no partial admission row created.

#### TC-ADM-03 — Bihar category quota and horizontal quota check
- **Priority:** P0 | **Role:** CK1 | **Status:** Ready | **Regulation:** R-SEAT-BR, R-ITICAT
1. Create admissions for each seeded category (SC, ST, EBC, BC, RCG, EWS, UR) → each accepted if seat available in that category/quota as per state rules.
2. EWS category requires EWS flag consistent on student (EWS yes with General category) → mismatched EWS flag rejected or flagged.
3. Horizontal quota (ex-servicemen) valid for the state's reservation rules → accepted; invalid quota ID/not applicable → rejected with rule message.
4. Verify a seat cannot be reused beyond matrix/capacity (approval fails/queue shows full).

#### TC-ADM-04 — Eligibility: age on cutoff date and state override
- **Priority:** P0 | **Role:** CK1 | **Status:** Ready | **Regulation:** R-AGE
- **Preconditions:** Intake age cutoff 2026-08-17; trade min age 14; Bihar override age 17 for Mechanic Motor Vehicle and Mechanic Tractor.
1. Student S1 with DOB ≥ 14 years completed on cutoff → accepted.
2. Student S2 under 14 on cutoff → rejected with age error; message shows cutoff logic.
3. Bihar MMV/Tractor batch with student S3 aged 16 on cutoff → rejected by override; same student in a trade without override where ≥ 14 → accepted.
4. Student exactly 14 on cutoff date (birthday on cutoff) → boundary accepted as “completed 14 years” (verify inclusive rule).
5. Age is calculated on intake data, not today's date; changing intake cutoff (with reason) changes eligibility for new admissions only.

#### TC-ADM-05 — Minimum qualification and admission window
- **Priority:** P1 | **Role:** CK1 | **Status:** Ready | **Regulation:** R-AGE, R-ITICAT, R-GRADE
1. Student qualification below trade minimum qualification → rejected.
2. Application/admission date outside intake admission start/end window → rejected (or warning per configured rule) with clear message.
3. Private candidate admission only in Govt ITI with grading ≥ 2.0 (when grading data present) → refused otherwise.

#### TC-ADM-06 — Approval workflow, return, reject and history
- **Priority:** P0 | **Role:** CK1, PR1 | **Status:** Ready | **Regulation:** R-SOD, R-MEDFIT
1. CK1 cannot approve own admission (no `admission.approve`); Approve buttons hidden; API approve as CK1 → 403.
2. PR1 returns admission with remarks → RETURNED; remarks required, history records remarks; CK1 edits and re-submits → SUBMITTED again.
3. PR1 rejects with reason → REJECTED; reason mandatory; reason shown in detail and history.
4. PR1 tries approve with missing admission date/medical certificate for Bihar Govt ITI → rejected if required by rule; complete data → APPROVED.
5. Status history table lists From, To, Remarks, Changed at for every change, in order; detail shows review remarks.

#### TC-ADM-07 — Admission permissions and state registration number
- **Priority:** P0 | **Role:** CK1, PR1, AC1, OV1 | **Status:** Ready | **Regulation:** R-SIDH-A2, R-SOD
1. State registration number with special characters/non-alphanumeric → rejected; duplicate in institute → rejected; valid alphanumeric → saved.
2. AC1/IN1 cannot create/edit admission (API 403); OV1 read only.
3. PR1 views all admissions for own institute, not for other institute/org.
4. Student selector includes all org-visible students (transfer cases) but forms do not leak other-org students.

#### TC-ADM-08 — Edit draft/returned admission
- **Priority:** P1 | **Role:** CK1 | **Status:** Ready | **Regulation:** R-ITICAT, R-SEAT-BR
1. Edit DRAFT admission: change mode, category, pool, round, district, medical date, state reg number → saved; student and batch locked where API disallows; history intact.
2. Edit RETURNED admission → allowed; SUBMITTED/APPROVED → edit button hidden and API PATCH rejected.
3. Switching institute closes form and clears selection; no stale data from previous institute.

### H. Enrollment and SIDH verification

#### TC-ENR-01 — Create enrollment from approved admission
- **Priority:** P0 | **Role:** PR1/CK1 | **Status:** Ready | **Regulation:** R-PRN, R-SUB, R-NORMFEE
1. Enrollments → Add enrollment: choose approved admission without enrollment, course year 1 or 2 → enrollment PROVISIONAL created; status history; fee account opened from the structure in force on admission date (or template) and Year charges posted as configured.
2. Same admission enrolled twice → rejected; one live enrollment per student across platform enforced (attempt in second institute/batch → error).
3. Admission not APPROVED or already enrolled not offered in dropdown.
4. Seat capacity / course year mismatch (Year 2 without Year 1) → rejected per API rule.
5. If fee structure missing for trade/category, response warns or shows clear error; no silent zero charges.

#### TC-ENR-02 — SIDH Aadhaar/APAAR verification with consent and PRN
- **Priority:** P0 | **Role:** IN1/PR1 (admission.manage) | **Status:** Ready | **Regulation:** R-CONSENT, R-PRN, R-PRIVACY
1. Open enrollment → SIDH verification form: method AADHAAR (or APAAR), result VERIFIED, consent collected at date/time, PRN issued `PRN2026A1`, consent document selected → saved.
2. Enrollment becomes ACTIVE after PRN issued; PRN visible in detail and list; verification history row added.
3. VERIFIED without PRN → rejected (PRN required).
4. AADHAAR method without consent timestamp → rejected/needs consent (consent before VERIFIED); refusal path uses NON_AADHAAR instead of forcing Aadhaar.
5. Audit entry records verification with user and timestamp; no Aadhaar number is stored anywhere.

#### TC-ENR-03 — Non-Aadhaar verification at Nodal ITI
- **Priority:** P0 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-CONSENT
1. Method NON_AADHAAR, nodal ITI MIS code filled, non-Aadhaar reason filled, status VERIFIED, PRN → saved.
2. NON_AADHAAR with empty nodal MIS or reason → rejected with field error (UI validation and API 422).
3. Consent section not required/not shown for NON_AADHAAR; consent file not required.
4. Verification list shows method, status, PRN, nodal code and timestamp, history retained.

#### TC-ENR-04 — Failed/pending verification and retry
- **Priority:** P1 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-PRN, R-CONSENT
1. Record verification FAILED with failure reason → enrollment remains PROVISIONAL; failure reason shown.
2. Record PENDING → still PROVISIONAL; no PRN shown as issued.
3. Retry with VERIFIED and PRN → ACTIVE; multiple verification rows retained with latest status.
4. VERIFIED without PRN or FAILED without reason → errors as per validation rules.

#### TC-ENR-05 — Withdrawal and seat release during admission window
- **Priority:** P0 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-ITICAT, R-PRN
1. Open PROVISIONAL/ACTIVE enrollment → Withdraw with reason and release seat checked → status WITHDRAWN; reason saved; seat released so another admission can take it (within admission window rules).
2. Withdraw with release seat unchecked → status WITHDRAWN, seat not released.
3. Withdraw without reason → rejected.
4. After withdrawal, fee account/ledger remains for audit; no new charges posted.
5. Attempt withdraw from a user without `admission.manage` → 403.

#### TC-ENR-06 — Transfer between institutes
- **Priority:** P1 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-PRN, R-ITICAT
1. On enrollment detail choose Transfer to: dropdown offers only approved admissions of the same student in other institutes where user has `admission.view` + `admission.manage` → select target admission → confirm. Dues, the 25th week and an extended admission period block it; the number of a DGT order lifts the dates, never the dues.
2. Source enrollment becomes TRANSFERRED_OUT with `transferred_from_enrollment_id` on new enrollment; new enrollment in the target institute is ACTIVE with the same PRN (PROVISIONAL without one); histories appended.
3. No target admission of same student → empty message, transfer button disabled.
4. Transfer to own institute, non-approved or already-enrolled admission → not offered/rejected.

#### TC-ENR-07 — PRN cut-off deactivation
- **Priority:** P0 | **Role:** system job / PR1 | **Status:** Ready | **Regulation:** R-PRN
- **Preconditions:** Intake `prn_cutoff_date` passed; enrollment still PROVISIONAL without PRN.
1. Cut-off job marks such enrollments DEACTIVATED with reason.
2. Enrollment with PRN remains ACTIVE; report lists deactivated trainees.
3. A PRN that SIDH issued late is recorded on the deactivated enrollment → ACTIVE again.
4. Audit/system log records job run and affected IDs.

### I. Fee setup and normative cap

#### TC-FS-01 — Fee head creation and edit (org-wide)
- **Priority:** P1 | **Role:** OA1 / AC1 (institute scope rules) | **Status:** Ready | **Regulation:** R-BIHAR-FEE, R-SOD
1. Fee setup → Fee heads: add head with code (e.g. TUITION), name, refundable flag (caution money yes/no), sort order → saved; appears in structure form.
2. Edit head code/name/refundable/sort order → saved with audit; duplicate code rejected.
3. Institute-scoped accountant cannot create/edit org-wide heads where API requires org-wide `fees.manage`; controls hidden/disabled.
4. Toggle/inactive head behaviour follows API rules; heads used in existing structures keep history.

#### TC-FS-02 — Fee structure with category and course-year items
- **Priority:** P0 | **Role:** PR1/AC1 | **Status:** Ready | **Regulation:** R-BIHAR-FEE, R-NORMFEE
1. Add structure: institute, trade (Engineering), reservation category (e.g. SC), effective from/to dates, structure code/name, version → DRAFT created.
2. Add items: head TUITION course year 1 amount, caution deposit (refundable) course year 1, Year 2 amounts → saved; totals per year shown correctly; duplicate head+year+structure rejected.
3. Activate structure DRAFT → ACTIVE; version pinned; activation audit recorded.
4. Create another structure for same trade/category with overlapping dates → rejected or new version per API rule.
5. Edit DRAFT allowed; edit ACTIVE restricted (only description/effective to if API allows); audit shows before/after.

#### TC-FS-03 — Organization template and copy to institute
- **Priority:** P1 | **Role:** OA1/PR1 | **Status:** Ready | **Regulation:** R-NORMFEE, R-AFFIL
1. Org-scoped view shows template structures (`institute_id` NULL). Create template for trade/category with Year 1/Year 2 items → saved.
2. “Copy to institute” on a template structure (institute scope) → copies to selected institute as DRAFT with same items; original template unchanged.
3. “Copy to institute” not offered for institute-owned rows; institute user can copy from template they can see.
4. Copy into institute where same structure code exists → API creates new version/code per rule; no duplicate active overlap.

#### TC-FS-04 — Private ITI normative fee cap
- **Priority:** P0 | **Role:** PR2 (private ITI) | **Status:** Ready | **Regulation:** R-NORMFEE
1. Fee setup shows “Normative fee caps” card (state and national caps) for the institute's state with base fee, escalation method, yearly confirmed amounts (read-only).
2. Create private institute Engineering Year 1 structure whose total exceeds cap (e.g. ₹27,000 vs ₹26,000 for 2026-27 confirmed) → API blocks with clear message (charging above cap is de-affiliation ground).
3. Structure at or below cap → allowed (₹26,000 accepted).
4. Apply confirmed yearly fee with 5% escalation data → cap for later year follows confirmed yearly row, not the calculated one.
5. Reset/change state cap → new structures use new cap; existing active structures flagged/reported, not silently altered.

#### TC-FS-05 — Category-wise Bihar Government fee with caution deposit
- **Priority:** P0 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-BIHAR-FEE, R-NORMFEE
1. Create SC/ST structure with monthly/annual fee per current DET notification and ₹500 refundable caution deposit head; create General/other structure with higher category fee.
2. Both structures same trade/effective dates but different `reservation_category_id` → both allowed; student admission fee account picks structure matching student's category.
3. Caution deposit head is refundable → refund flow treats it as eligible refundable credit.
4. Non-refundable head (tuition) is not shown as refundable in refund screens.

#### TC-FS-06 — Fee setup permissions and draft-only edits
- **Priority:** P1 | **Role:** AC1, CK1, IN1 | **Status:** Ready | **Regulation:** R-SOD
1. Institute accountant can add/edit draft structures and activate own institute ones; cannot activate org template (control hidden/403).
2. CK1/IN1 cannot open fee setup mutation controls; API `fees.manage` denied.
3. Fee setup page for institute scope lists only own institute + org templates copyable; other institute IDs rejected.

### J. Fee accounts and charges

#### TC-FA-01 — Account opening from enrollment and structure selection
- **Priority:** P0 | **Role:** PR1 (via enrollment) | **Status:** Ready | **Regulation:** R-BIHAR-FEE, R-NORMFEE
1. Enroll student with admission date within active structure dates → fee account OPEN with batch/session stored; Year 1 charges created as ledger debits matching structure items.
2. Enrollment with no active structure → account handling/error per API; no charges silently zero.
3. Account detail shows student, batch, session, year, charges (outstanding, paid, waived/adjusted), balance and ledger entries.
4. Account list shows balance = debit − credit for every row; filters by status work.

#### TC-FA-02 — Structure pinned to account (immutability)
- **Priority:** P0 | **Role:** PR1/AC1 | **Status:** Ready | **Regulation:** R-BIHAR-FEE, R-NORMFEE
1. After account created, edit/activate a newer structure version for same trade/category → existing account keeps old structure and amounts.
2. New enrollment after new structure activation uses new structure amounts.
3. Each structure item charged once per account (attempt duplicate charge rejected by DB/API).

#### TC-FA-03 — Year 2 charges
- **Priority:** P1 | **Role:** PR1/AC1 | **Status:** Ready | **Regulation:** R-BIHAR-FEE, R-NORMFEE
1. Confirm Year 2 (course year advance) for active enrollments → Year 2 charges posted once per account with ledger debits.
2. Confirm again → blocked (no duplicate Year 2 charges).
3. Year 2 charges respect category structure and normative cap for Year 2.
4. Year 2 charges appear in outstanding reports by session/batch.

#### TC-FA-04 — Opening/account status controls
- **Priority:** P1 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-BIHAR-FEE
1. Account can be marked/handled per API statuses (OPEN/CLOSED etc.); closed account cannot receive payments (verify rule).
2. Account detail shows ledger with entry type, reference, debit/credit, created by/at; one-sided ledger rule maintained.
3. Student with withdrawn enrollment/account shows as per rules in account list and reports.

### K. Fee collection, drawer, receipts

#### TC-COL-01 — Open cash drawer and record movement
- **Priority:** P0 | **Role:** AC1 (fees.collect) | **Status:** Ready | **Regulation:** R-SOD
1. Fee collection → Your cash drawer: open with opening balance 500 → drawer OPEN, shown as current drawer.
2. Record movement ADJUSTMENT_IN 100 with reason → expected balance increases; movement listed; missing amount/reason rejected.
3. Record ADJUSTMENT_OUT and BANK_DEPOSIT_OUT with reasons → expected decreases correctly.
4. Second open drawer for same user/institute while one is open → blocked (one open drawer rule).
5. CK1/IN1 without `fees.collect` cannot open drawer or add movement.

#### TC-COL-02 — Cash payment against outstanding
- **Priority:** P0 | **Role:** AC1 | **Status:** Ready | **Regulation:** R-BIHAR-FEE, R-SOD
1. Payments tab: select OPEN fee account, amount within balance, method CASH, payer name, date → payment POSTED; allocations to Year charges; receipt ISSUED with gap-free receipt number; ledger credit posted.
2. Collect cash without open drawer → rejected (cash needs open drawer).
3. Amount greater than outstanding or zero/negative → rejected; allocations never exceed payment/outstanding.
4. Account balance reduces by paid amount; charges show paid/outstanding accurately.

#### TC-COL-03 — Non-cash payment needs reference
- **Priority:** P0 | **Role:** AC1 | **Status:** Ready | **Regulation:** R-BIHAR-FEE
1. Record UPI/BANK_TRANSFER/CARD/CHEQUE/DD/OTHER payment with reference number → accepted with receipt and ledger credit.
2. Non-cash payment without reference → rejected with clear error.
3. Cash payment with reference optional → accepted.
4. Payment methods list matches backend enum; labels translated.

#### TC-COL-04 — Idempotency (double submit protection)
- **Priority:** P0 | **Role:** AC1 | **Status:** Ready | **Regulation:** R-BIHAR-FEE
1. Submit a payment (same idempotency key) once → one payment, one receipt, one ledger credit.
2. Replay same request/key (double click, retry) → returns same result or conflict; no second payment/receipt/ledger credit; DB unique key holds.
3. New key with same amount next day → separate valid payment.
4. Payment detail shows payment number, receipt number, allocations by head, collector; totals sum to amount.

#### TC-COL-05 — Receipts: issue, print and void rules
- **Priority:** P1 | **Role:** AC1, PR1 | **Status:** Ready | **Regulation:** R-BIHAR-FEE, R-SOD
1. Receipts list shows receipt number, student snapshot, amount, method, status, issued date, print count; payment detail has Print receipt action (opens browser print/increment count where implemented).
2. Receipt numbers are gap-free per institute and period; voiding a payment/receipt via reversal marks receipt VOID with who/why and keeps original snapshot.
3. Receipt detail matches payment; student name snapshot does not change when student name is edited later (snapshot integrity).
4. Receipt not editable directly; no API to alter amount.

#### TC-COL-06 — Close cash drawer and reconciliation
- **Priority:** P0 | **Role:** AC1 | **Status:** Ready | **Regulation:** R-SOD
1. Close drawer with actual balance equal to expected → status CLOSED, difference 0.00, closed by/at saved.
2. Close with actual different from expected without note → rejected (difference needs a note).
3. Close with difference and closing note → CLOSED, difference stored (e.g. -20.00), note saved.
4. After close: no new payments/movements on that drawer; opening a new drawer allowed with new balance.
5. Cash drawers table row click shows detail: opening, cash in, cash out, expected, actual, difference and movements (type, amount, reason, by, date); matches close values.

### L. Waivers, adjustments, refunds and reversals

#### TC-APR-01 — Waiver request by accountant, approval by principal
- **Priority:** P0 | **Role:** AC1 (request), PR1 (approve) | **Status:** Ready | **Regulation:** R-SOD, R-BIHAR-FEE
1. Request waiver on account charges (e.g. partial ₹1,000) with reason → PENDING; no ledger credit yet; request listed in Fee approvals → Waivers.
2. PR1 approves → waiver APPROVED, split over unpaid charges, ledger credit posted, charge outstanding reduced; audit recorded.
3. PR1 rejects with reason → REJECTED; reason mandatory; no ledger change.
4. AC1 tries to approve own waiver/API approve → 403 (separation of duties).
5. Waiver exceeding outstanding charge → rejected by API/DB allocation rules.

#### TC-APR-02 — Adjustment request and approval
- **Priority:** P1 | **Role:** AC1, PR1 | **Status:** Ready | **Regulation:** R-SOD
1. Create adjustment (debit or credit) with reason on charge/account → PENDING; ledger unchanged until approval.
2. PR1 approves → ledger entry posted with correct side and amount; charge/account balances updated; audit recorded.
3. Reject without reason → rejected; reject with reason → REJECTED without ledger change.
4. AC1 cannot approve; OV1 read only.

#### TC-APR-03 — Refund of verified credit
- **Priority:** P0 | **Role:** AC1 (request/pay), PR1 (approve) | **Status:** Ready | **Regulation:** R-BIHAR-FEE, R-SOD
1. Request refund of refundable credit (e.g. caution deposit after withdrawal) with method CASH/UPI/..., amount ≤ verified credit → PENDING.
2. PR1 approves → status APPROVED; AC1 marks paid → PAID, refund number gap-free, ledger debit posted, cash out recorded in open drawer if CASH; receipt/refund register updated.
3. Refund more than available credit or against non-refundable tuition → rejected.
4. Refund CASH without open drawer → rejected per rule; non-cash without reference → rejected.
5. AC1 cannot approve; reject requires reason.

#### TC-APR-04 — Payment reversal (cheque bounce) once only
- **Priority:** P0 | **Role:** AC1 (request), PR1 (approve/execute) | **Status:** Ready | **Regulation:** R-BIHAR-FEE, R-SOD
1. Request reversal on POSTED payment with reason → PENDING; approve by PR1; execute → payment REVERSED, receipt VOID with who/why, ledger debit posted, charges restored to outstanding.
2. Execute same reversal again → blocked (one executed reversal per payment; DB unique key).
3. Second open reversal for same payment while pending → blocked (one open reversal per payment).
4. Reversal of already-reversed payment or cash drawer mismatch → rejected with message.
5. Reversal list shows student name, payment number, amount, status, dates; audit records each step.

#### TC-APR-05 — Approval queue tabs and filters reset
- **Priority:** P2 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-SOD
1. Fee approvals page tabs: Waivers, Adjustments, Refunds, Reversals show counts and pending items.
2. Switch tabs → search/date/status filters and decision fields reset; no data from previous tab applied.
3. Filters by status/date work; empty states say no records.
4. Reversals tab shows student name for each row.

#### TC-APR-06 — SoD negative matrix
- **Priority:** P0 | **Role:** AC1, CK1, IN1, OV1 | **Status:** Ready | **Regulation:** R-SOD
1. For each of waivers, adjustments, refunds, reversals: ACCOUNTANT can create request/pay refund but every approve/reject/execute API returns 403.
2. CK1/IN1 have no `fees.view` actions beyond allowed; no approve access.
3. OV1 read/list allowed where `fees.view`; no mutations.
4. PR1 can approve in own institute only; for another institute 403.

#### TC-APR-07 — Audit and ledger integrity after approvals
- **Priority:** P0 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-SOD, R-BIHAR-FEE
1. After each of waiver/adjustment/refund/reversal: account balance = opening debits − credits including new entries; report balances match account detail.
2. Approval/rejection/execution audit entries contain actor, entity, amount, reason/reference and timestamps.
3. No ledger entry is created before approval (or on rejection).
4. Deleted/rejected requests remain visible for audit with rejection reason.

### M. Fee reports

#### TC-REP-01 — Day book and cash collection by mode
- **Priority:** P0 | **Role:** PR1, AC1 | **Status:** Ready | **Regulation:** R-BIHAR-FEE
1. Fee reports → Day book: choose date range → rows show payments by date/mode with totals; total equals sum of POSTED payments (reversed excluded or shown separately per report definition).
2. Change date range / switch report tab → filters reset as designed; recalculated totals match.
3. Compare day book total with cash drawer cash in + non-cash payments for same day → reconcile to the paisa.
4. Export/print (if present) matches on-screen values.

#### TC-REP-02 — Head-wise collection across institutes
- **Priority:** P1 | **Role:** OA1, PR1 | **Status:** Ready | **Regulation:** R-BIHAR-FEE, R-SOD
1. Org-scoped head-wise report: select session/fee year/date range → collection per fee head across institutes; totals equal head-wise allocations.
2. Institute user sees only own institute row(s); choosing another institute rejected.
3. Refund/reversal entries treated per report rule; caution money shown under its refundable head separately.

#### TC-REP-03 — Outstanding and defaulters reports
- **Priority:** P0 | **Role:** PR1, AC1 | **Status:** Ready | **Regulation:** R-BIHAR-FEE, R-NORMFEE
1. Outstanding report by session/batch/course year → list of accounts with outstanding = sum unpaid charges; filter by session/batch gives correct students; total ties to account balances.
2. Defaulters report with search `q` → shows overdue accounts with next due date and overdue days; search by student name/code works.
3. Student with full waiver/paid charges does not appear; partially paid appears with balance due.
4. Filters reset when switching tab; date filters correctly constrain results.

#### TC-REP-04 — Drawer reconciliation report
- **Priority:** P0 | **Role:** AC1, PR1 | **Status:** Ready | **Regulation:** R-SOD
1. Drawer reconciliation for date range → each drawer session shows opening, expected, actual, difference and status; totals tie to drawer detail.
2. Sessions with difference show note; open sessions treated per report definition; closed sessions reconcile with day book cash.

#### TC-REP-05 — Waiver/refund register
- **Priority:** P1 | **Role:** PR1, AC1 | **Status:** Ready | **Regulation:** R-BIHAR-FEE, R-SOD
1. Waiver and refund register for date range → shows approved/pending/rejected items with student, head, amount, approver, date; totals match approved waivers and paid refunds.
2. Date/status filters work; rejected items excluded from totals but listed if status filter requests.
3. Register totals tie to ledger entries of waiver/refund types.

### N. Training, attendance and exam eligibility

#### TC-TRN-01 — Batch calendar and working days
- **Priority:** P0 | **Role:** PR1/IN1 | **Status:** Ready | **Regulation:** R-ATT, R-HOURS
1. For a batch course year, set working days calendar (holidays excluded as decided by State SSDEC) → working days saved per month.
2. Daily attendance below is accepted only on recorded working days.
3. Working-day total and hours support the 1,200 learning hours + 150 OJT check per year.
4. Invalid date or non-working day attendance rejected.

#### TC-TRN-02 — Daily attendance entry and duplicate guard
- **Priority:** P0 | **Role:** IN1 (training.manage) | **Status:** Ready | **Regulation:** R-ATT
1. Mark attendance present/absent for trainees of a batch on a working day once per day → saved per trainee.
2. Second entry on same day for same trainee updates/rejected per rule (no duplicates).
3. Monthly register entry mode (for paper-register ITIs) accepts monthly totals and feeds attendance %.
4. Attendance % computed per trainee per course year and shown against exam cycle threshold (80%).
5. Instructor can mark only own batch/unit (authorization).

#### TC-TRN-03 — Attendance makeup and Principal declaration
- **Priority:** P0 | **Role:** IN1/PR1 | **Status:** Ready | **Regulation:** R-ATT
1. Trainee with attendance between makeup floor (e.g. 50%) and 80%: make-up sessions recorded with dates/hours and verified by Principal → eligible with makeup flag.
2. Makeup for attendance below floor → rejected.
3. Declared eligible (ITI declaration) is required and stored with Principal identity/timestamp before `ELIGIBLE_WITH_MAKEUP`.
4. Trainee at exactly 80% and at exactly 79.99% → boundary results eligible / makeup-eligible as rules state.

#### TC-TRN-04 — Formative assessment marks and DST weightage
- **Priority:** P0 | **Role:** IN1/PR1 | **Status:** Ready | **Regulation:** R-AITT-PASS, R-DST
1. Upload formative component marks per trainee/subject with max marks and pass 60% → FA % computed; below 60% marks trainee not eligible for hall ticket.
2. In DST batch, FA entered by ITI and industry partner with `assessed_by_party` recorded and equal weightage → final FA computed correctly.
3. FA locked after upload to SIDH; attempting edit after lock rejected; corrections only via order reference if allowed.
4. Docs/marks without trainee match are rejected; audit recorded.

#### TC-EXM-01 — Exam eligibility computation (Mains 2026)
- **Priority:** P0 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-ATT, R-HOURS, R-AITT-MAIN
1. For cycle Mains 2026 compute per trainee: attendance ≥80%, FA ≥60%, CBT and practical fees paid, learning hours ≥1200 and OJT ≥150, PRN present/active enrollment → ELIGIBLE.
2. Any failure → NOT_ELIGIBLE with each reason listed (attendance, FA, fees, hours, PRN).
3. Trainee with makeup + declaration → ELIGIBLE_WITH_MAKEUP.
4. Thresholds come from exam cycle data, not code constants (change cycle threshold and re-run).
5. Eligibility snapshot stored for upload/hall ticket; audit shows who computed/when.

#### TC-EXM-02 — Exam fees (CBT ₹213) and NIMI deposit proof
- **Priority:** P0 | **Role:** PR1/AC1 | **Status:** Ready | **Regulation:** R-AITT-MAIN
1. Record exam fee payment for trainees (SIDH online or NIMI bulk deposit) with amount 213 per trainee → eligible fee status per trainee; totals per batch.
2. NIMI bulk deposit without proof (challan/receipt file) → rejected (`proof required`).
3. Fee paid trainee becomes fee-eligible for hall ticket; unpaid remains not eligible with fee reason.
4. Payment corrected/partial recorded per rules; audit stores reference and uploader.

#### TC-EXM-03 — Hall ticket and SIDH eligibility upload
- **Priority:** P0 | **Role:** PR1 | **Status:** Conditional (no hall ticket print; SIDH publishes no upload format) | **Regulation:** R-ATT, R-SIDH-A2
1. Generate hall ticket only for ELIGIBLE/ELIGIBLE_WITH_MAKEUP trainees → ticket contains name, PRN, roll no/registration, trade, batch, exam centre details.
2. Not eligible trainees cannot get hall ticket; reason shown.
3. Export eligibility file for SIDH upload → fields match SIDH format; snapshot matches computed eligibility.
4. Re-upload after correction follows correction rules; no duplicate registration.

#### TC-EXM-04 — Supplementary cycle and attempt limits
- **Priority:** P0 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-ATTEMPTS
1. Create supplementary cycle; assign failed/absent trainees → attempts numbered 2–4 (1 main + up to 3 supplementary).
2. Attempt after 1+3 exhausted → rejected (DB check).
3. Registration expiry rule (if enabled by state setting): expired registration blocked with reason.
4. Supplementary fees/hall ticket repeat eligibility checks with cycle thresholds (including relaxed attendance 50–80% with declaration where allowed).

#### TC-EXM-05 — State-relaxed attendance threshold
- **Priority:** P1 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-ATT
1. State circular relaxes minimum attendance to e.g. 70% → update cycle/state setting with reason; re-compute eligibility.
2. Trainees at 70–79.99% become eligible per relaxation (or makeup per rule); those below remain not eligible.
3. Audit/log records setting change and old/new threshold.

### O. Results, attempts and certificates

#### TC-RES-01 — CBT theory result upload and pass rule
- **Priority:** P0 | **Role:** PR1/system | **Status:** Ready | **Regulation:** R-AITT-MAIN, R-AITT-PASS
1. Upload CBT marks for trade theory and employability skills (out of 150, 75 questions pattern) → stored with source `CBT` and snapshot max/pass marks.
2. Pass requires ≥33% in each of Trade Theory and Employability Skills → results compute PASS/FAIL per subject; boundary 49/150 (32.7%) fails, 50/150 passes; no grace marks.
3. Missing result marks trainee absent; no grace adjustment fields exist.
4. Result correction after publish only via `exam_result_corrections` with order reference.

#### TC-RES-02 — Practical and OJT/project result rules
- **Priority:** P0 | **Role:** PR1/exam cell | **Status:** Ready | **Regulation:** R-AITT-PASS, R-HOURS
1. Practical marks uploaded by examiner (source recorded); pass 60% → computed; no practical marks = ABSENT.
2. OJT/project marks recorded per trainee (150 hours requirement) → stored with source ITI OJT/project.
3. Missing OJT/project marks blocks marksheet and certificate generation with clear message.
4. DST practical exam by ITI and FA weighting rules respected in final result.

#### TC-RES-03 — Final result, marksheet and NTC eligibility
- **Priority:** P0 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-AITT-PASS, R-AITT-MAIN
1. Trainee passing all required subjects (theory 33%, practical/formative 60%, employability 33%) → overall PASS; marksheet shows subject marks/pass and total.
2. Trainee failing any required subject → FAIL/Supplementary eligible; no certificate.
3. Absent in practical or theory → absent shown correctly; not certified.
4. Fee dues alone do not block result/NTC per project decision unless institute setting overrides (documented check).

#### TC-RES-04 — Certificate and marksheet issuance tracking
- **Priority:** P1 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-AITT-PASS, R-CORR
1. Generate marksheet/provisional NTC/NTC/TC record for eligible trainee → certificate row with type, number, status.
2. Hand over certificate to trainee with acknowledgement → received/issued/handed-over fields set with user/date.
3. Duplicate/second copy issuance recorded with reason and audit.
4. Certificate blocked for trainee missing OJT marks or failed subject.

#### TC-RES-05 — Result correction with order reference
- **Priority:** P1 | **Role:** PR1/PA | **Status:** Ready | **Regulation:** R-CORR
1. Correct marks in `exam_subject_results` through correction request with order reference, old/new marks and reason → approved correction stored and original preserved.
2. Direct edit without correction entry → blocked.
3. Recompute result after correction; update marksheet status; audit contains order reference, authority and user.

### P. Compliance, affiliation, NIMS and DST

#### TC-CMP-01 — Affiliation validity and renewal reminder
- **Priority:** P1 | **Role:** OA1/PA | **Status:** Ready | **Regulation:** R-AFFIL
1. Institute with affiliation valid 6 years and expiry within 1 year shows renewal reminder; past expiry flagged and restricts regulated actions as designed.
2. Renewal application recorded before expiry with DGT/SCVT order → new validity date extended; history retained.
3. Institute attempting admission/exam upload with expired affiliation blocked or warned per rule.

#### TC-CMP-02 — DST MoU creation and validation
- **Priority:** P0 | **Role:** PR1/OA1 | **Status:** Ready | **Regulation:** R-DST, R-AFFIL
1. DST MoU for Engineering trade: industry details, employee count ≥40, turnover ≥₹1 crore, MoU start/end with duration ≥3 years, OJT plan file signed by Principal, Trade Instructor, Company Supervisor → draft/submit validation passes.
2. Non-engineering: duration ≥2 years, ≥6 employees and ≥₹10 lakh turnover → passes; below thresholds rejected.
3. MoU duration shorter than minimum, missing OJT plan file, missing signatures or missing MoU file → cannot submit (`required to submit`).
4. Approve requires DGT order reference/date → APPROVED; list shows renewal reminder 6 months before `mou_end_date`.
5. Third-shift DST units cannot exceed base units; attempt exceeding rejected (or flagged by rule).

#### TC-CMP-03 — Industry partner data checks (DB-level)
- **Priority:** P1 | **Role:** PA/PR1 | **Status:** Ready | **Regulation:** R-DST
1. Engineering MoU with turnover below threshold or employees below 40 → rejected at submit/finalize.
2. Non-engineering below ₹10 lakh turnover or <6 employees → rejected.
3. OJT plan file must be attached; invalid/absent file id rejected.
4. Audit records approver, order reference and validity dates.

#### TC-CMP-04 — Instructor NIMS registration, Authorized ITI approval and IPRN
- **Priority:** P0 | **Role:** PR1/OA1 | **Status:** Ready | **Regulation:** R-NIMS
1. ITI adds instructor (staff member) and registers for NIMS → status registered/pending.
2. Authorized ITI approves with IPRN → status APPROVED with IPRN; approval without IPRN rejected (DB rule).
3. Instructor list shows NIMS status, IPRN, trade mapping status; alerts for instructors without IPRN.
4. Instructor without IPRN cannot be mapped for seat matrix generation.

#### TC-CMP-05 — Instructor assignment and seat matrix generation
- **Priority:** P0 | **Role:** PR1/OA1 | **Status:** Ready | **Regulation:** R-NIMS, R-SIDH-UNIT
1. Map approved instructor (valid IPRN) to trade unit/shift for session → mapping status ITSU/approved.
2. Generate seat matrix from approved instructor mapping and unit capacity for session → seats per unit created; unit without mapped instructor gets no seats.
3. Change instructor mapping after matrix generated → regeneration requires approval/audit; earlier admissions unaffected.
4. Unmapped unit flagged in compliance dashboard.

#### TC-CMP-06 — Compliance records and reminders
- **Priority:** P1 | **Role:** PR1 | **Status:** Ready | **Regulation:** R-RECORDS
1. Record water test every 3 months, disinfection log, evacuation drill, structural audit, fire and structural safety certificate, lease deed, electricity bill, salary proof with due dates.
2. Reminder appears before/at due date and overdue shown; uploading new test resets next due and keeps old record.
3. Compliance dashboard filters by institute/type/status; permission requires `compliance.manage` for edits and `compliance.view` to view.
4. Export/summary for inspection contains record dates and file links.

#### TC-CMP-07 — Grading and private-candidate restriction
- **Priority:** P1 | **Role:** PA/PR1 | **Status:** Ready | **Regulation:** R-GRADE, R-AFFIL
1. Record institute grading per session (score, grade, order reference) → saved; used for adding units/renewal checks.
2. Govt ITI grade below 2.0 attempts to admit private candidate → blocked with regulatory message.
3. Grading update with order reference audited; institute dashboard shows current grade.
4. Private ITI cannot admit private candidates regardless of grade (only Govt ITI permitted).

### Q. Security, tenancy, UI, i18n and non-functional

#### TC-SYS-01 — API authorization matrix sweep
- **Priority:** P0 | **Role:** all accounts | **Status:** Ready | **Regulation:** R-SOD
1. For each route group (students, admissions, enrollments, batches, fee setup/collection/approvals/reports, masters, platform) call every mutation with each built-in role → allowed only per matrix; else 403.
2. Missing/invalid/expired token → 401; tampered token rejected.
3. Object ID from another institute/org → 404/403, no existence leak.
4. Bulk/list endpoints apply institute filter server-side, not only UI.

#### TC-SYS-02 — Data privacy checks
- **Priority:** P0 | **Role:** any | **Status:** Ready | **Regulation:** R-PRIVACY
1. Inspect API responses, exports and audit payloads for student: no full Aadhaar number, only last 4; mobile without +91 storage.
2. Document upload for AADHAAR with number rejected; stored file metadata does not contain Aadhaar number.
3. Signed URLs require auth/valid signature and expire; direct file path guessing fails.
4. Passwords never returned in API/logs; invitation tokens single-use and not exposed in audit old/new data.

#### TC-SYS-03 — Hindi and English labels
- **Priority:** P2 | **Role:** any | **Status:** Ready | **Regulation:** (UX / accessibility of regulatory terms)
1. Switch language to Hindi → all static labels, buttons, error messages, status tags use Hindi dictionary; no raw keys shown.
2. Dynamic enums (statuses, methods, doc types) translate via dictionary; unknown values fall back to readable English text.
3. Switch back to English → labels return; selection persists after reload (localStorage).
4. Automated i18n check (missing Hindi keys) passes in CI.

#### TC-SYS-04 — Responsive layout and navigation
- **Priority:** P2 | **Role:** any | **Status:** Ready | **Regulation:** (UX)
1. On 1366×768 and 768×1024, tables scroll/stack without overlap; primary actions remain usable.
2. Navigation groups show only permitted screens; active route highlighted; browser back/forward works.
3. Forms show validation errors next to fields; success/error messages are visible and announced (`role="status"`/alert).
4. Keyboard Tab order reaches inputs and submit buttons; focus visible.

#### TC-SYS-05 — Data consistency under concurrent actions
- **Priority:** P0 | **Role:** AC1 + PR1 / two sessions | **Status:** Ready | **Regulation:** R-BIHAR-FEE, R-SOD
1. Two cashiers collect against same account simultaneously up to balance → allocations never exceed outstanding (row lock); second gets error if over.
2. Principal approves a waiver while accountant edits/re-submits → stale action rejected; no double ledger credit.
3. Two approvals/executions of same reversal → exactly one executes.
4. Approval decisions recorded once; history shows one transition per action.

#### TC-SYS-06 — Error handling, empty states and recovery
- **Priority:** P1 | **Role:** any | **Status:** Ready | **Regulation:** (robustness)
1. API validation errors (422) show field-level messages mapped from error codes (e.g. `AADHAAR_NUMBER_NOT_STORED`, `EMPTY_FILE`, `FILE_TOO_LARGE`, `CANNOT_GRANT`); no stack traces.
2. Network failure during save shows error; retry with same idempotency key does not duplicate payment.
3. Empty lists show descriptive empty state; loading states shown; no infinite spinner on error.
4. Session expiry during form submit redirects to login without partial data.

#### TC-UI-01 — Navigation and role-based menus
- **Priority:** P1 | **Role:** all accounts | **Status:** Ready | **Regulation:** R-SOD
1. Menu groups match role permission: admission, fees, setup, platform, roles etc. only when allowed.
2. Direct URL to forbidden route shows no-permission view or redirects safely.
3. Institute switcher changes data across screens and clears stale selections/forms.

#### TC-UI-02 — Table interactions and row selection
- **Priority:** P2 | **Role:** any | **Status:** Ready | **Regulation:** (UX)
1. Row click in admissions/enrollments/students/drawers/payments opens detail consistently; single selection works without keyboard modifier.
2. Detail panels close cleanly; selecting new row replaces detail.
3. DataTable empty/loading states and column headers/values match data; dates shown as YYYY-MM-DD; money shown with two decimals.

#### TC-UI-03 — Form controls and validation
- **Priority:** P1 | **Role:** any | **Status:** Ready | **Regulation:** (UX)
1. Required fields marked and validated before save; server errors displayed above form; cancel resets state.
2. Date/number fields reject invalid formats; max lengths respected (names <100, mobile 10 digits, reason ≤500).
3. Buttons disabled while saving; double-click does not send duplicate requests (plus idempotency).

## 8. Regulatory traceability matrix

| Regulation | Primary cases |
|---|---|
| R-AGE | TC-ADM-04, TC-ADM-05, TC-MST-04, TC-SAAS-02, TC-SAAS-03 |
| R-SIDH-A2 | TC-STU-01, TC-STU-02, TC-STU-06, TC-MST-01, TC-MST-03, TC-ADM-07, TC-EXM-03 |
| R-SIDH-UNIT | TC-ORG-03, TC-BAT-01, TC-CMP-05 |
| R-PRN | TC-ENR-01, TC-ENR-02, TC-ENR-04, TC-ENR-05, TC-ENR-06, TC-ENR-07, TC-EXM-01 |
| R-CONSENT | TC-ENR-02, TC-ENR-03, TC-ENR-04 |
| R-ITICAT | TC-ADM-01, TC-ADM-02, TC-ADM-03, TC-ADM-08, TC-ENR-05, TC-ENR-06 |
| R-SEAT-BR | TC-ADM-03, TC-ADM-08, TC-MST-03 |
| R-MEDFIT | TC-ADM-01, TC-ADM-06 |
| R-NORMFEE | TC-SAAS-04, TC-FS-04, TC-FS-05, TC-FA-01, TC-FA-02, TC-FA-03, TC-REP-03 |
| R-BIHAR-FEE | TC-FS-01, TC-FS-02, TC-FS-05, TC-FA-01..04, TC-COL-01..06, TC-APR-01..07, TC-REP-01..05 |
| R-AFFIL | TC-ORG-02, TC-INS-03, TC-INS-04, TC-CMP-01, TC-CMP-02, TC-CMP-07 |
| R-DST | TC-INS-04, TC-CMP-02, TC-CMP-03, TC-TRN-04, TC-RES-02 |
| R-NIMS | TC-ORG-03, TC-CMP-04, TC-CMP-05 |
| R-RECORDS | TC-INS-03, TC-CMP-06 |
| R-GRADE | TC-ADM-05, TC-CMP-07 |
| R-ATT | TC-TRN-01, TC-TRN-02, TC-TRN-03, TC-EXM-01, TC-EXM-03, TC-EXM-04, TC-EXM-05 |
| R-HOURS | TC-SAAS-02, TC-MST-02, TC-MST-05, TC-TRN-01, TC-EXM-01, TC-RES-02 |
| R-AITT-MAIN | TC-SAAS-02, TC-MST-02, TC-MST-05, TC-EXM-01, TC-EXM-02, TC-RES-01, TC-RES-03 |
| R-AITT-PASS | TC-MST-02, TC-TRN-04, TC-RES-01, TC-RES-02, TC-RES-03, TC-RES-04 |
| R-ATTEMPTS | TC-EXM-04, TC-RES-03 |
| R-CORR | TC-RES-01, TC-RES-05, TC-SEC-05 |
| R-PRIVACY | TC-STU-01, TC-STU-04, TC-STU-05, TC-STU-06, TC-ENR-02, TC-SYS-02, TC-SEC-06 |
| R-SOD | TC-ACC-01, TC-ACC-02, TC-ACC-06, TC-SEC-01..06, TC-INS-01, TC-INS-02, TC-BAT-02, TC-ADM-06, TC-ADM-07, TC-FS-06, TC-COL-01, TC-COL-06, TC-APR-01..07, TC-REP-02, TC-REP-04, TC-SYS-01, TC-SYS-05 |
| R-SUB | TC-ACC-01, TC-ACC-03, TC-ACC-04, TC-ACC-05, TC-SAAS-01 |
| R-LIMIT | TC-ACC-04, TC-ACC-05, TC-SAAS-01 |

## 9. Known gaps, risks and open questions for QA

These items need a product/regulatory decision before the related case can be fully automated or passed. They are not defects unless the approved scope says they must be enforced now.

| # | Gap / risk | Related cases | Action |
|---|---|---|---|
| 1 | Training, exam, results, certificates, compliance and billing are built, but not yet tried with real data of an ITI | TC-TRN-*, TC-EXM-*, TC-RES-*, TC-CMP-*, TC-ACC-05 | Run them in the pilot |
| 2 | Closed: quotas are kept under Platform masters > States and chosen in the admission form | TC-ADM-03 | Test in the screen |
| 3 | Normative fee escalation method is `NOT_SPECIFIED`; yearly amount must be confirmed per state | TC-SAAS-04, TC-FS-04 | Use only confirmed `normative_fee_yearly` data in tests; never assume simple/compound |
| 4 | Bihar Govt fee amounts and some categories (e.g. RCG, caution deposit) come from undated state pages | TC-FS-05, TC-MST-03 | Confirm current DET notification before UAT; keep amounts in seed data |
| 5 | SIDH upload/sync is not a direct API call in current build | TC-STU-06, TC-EXM-03 | Enrollments > Check the list gives the CSV/JSON of Annexure-IV; the upload itself is a manual step with evidence |
| 6 | The PRN cut-off job runs once a day in the worker | TC-ENR-07 | Start the worker in the test environment before this case |
| 7 | Closed: the Supplementary 2026 order and its Revision 2.0 are read (`REGULATORY_COMPLIANCE.md`) and loaded as an exam cycle | TC-EXM-04, TC-EXM-05 | Test with the cycle of the DGT masters |
| 8 | Fee dues versus exam/NTC blocking is a project decision | TC-EXM-01, TC-RES-03 | Confirm policy with product owner; keep as configurable assumption |
| 9 | Affiliation orders and gradings are entered by hand from the paper or the portal | TC-INS-04, TC-CMP-01/02/07 | Test with real order numbers and scans |
| 10 | Browsers, SIDH portal availability, and MySQL test DB needed for Playwright | All Ready cases | Provision staging DB (`E2E_DATABASE_URL`); run browser matrix per release |

## 10. Execution plan

### 10.1 Smoke set (must pass before any release)
TC-ACC-01, TC-ACC-02, TC-ACC-04, TC-ACC-06, TC-ORG-02, TC-ORG-03, TC-SEC-01, TC-SEC-04, TC-SEC-06, TC-MST-02, TC-MST-03, TC-STU-01, TC-STU-04, TC-BAT-01, TC-ADM-01, TC-ADM-04, TC-ADM-06, TC-ENR-01, TC-ENR-02, TC-ENR-03, TC-FS-02, TC-FS-04, TC-FA-01, TC-COL-01, TC-COL-02, TC-COL-04, TC-COL-06, TC-APR-01, TC-APR-03, TC-APR-04, TC-REP-01, TC-REP-03, TC-SYS-01, TC-SYS-02, TC-SYS-05.

### 10.2 Suggested regression cycles

| Cycle | Scope | Duration (estimate) |
|---|---|---|
| C1 Platform and tenant | A, B, C, D, Q | 1.5 days |
| C2 Admission and SIDH | E, F, G, H | 1.5 days |
| C3 Fees | I, J, K, L, M | 2 days |
| C4 Training, exam, compliance | N, O, P | 2–3 days per phase |
| Full suite | All Ready + applicable Conditional | 4–5 days per major release |

### 10.3 UAT sign-off checklist for an institute pilot

1. Institute staff (Clerk, Principal, Accountant) execute TC-ADM-01, TC-ENR-02, TC-COL-02, TC-COL-06, TC-APR-01 on pilot data.
2. Principal checks approval trail, receipts, day book, defaulters and drawer report against manual register.
3. Institute confirms Hindi labels and receipt/detail formats.
4. Regulatory owner checks SIDH upload fields (Annexure-II) for 5 sample trainees and confirms no Aadhaar number is stored.
5. Open defects triaged; exit criteria in §4.4 met; UAT signed with date, names and sample dataset ID.

## 11. Maintenance of this suite

- Update this file when a new circular/order is added to `REGULATORY_COMPLIANCE.md`, when a module moves from Planned to Ready, or when a rule enforcement changes.
- Every defect fix that changes a regulatory rule must add or update a case here.
- Keep case IDs stable; retire a case only with a note and a replacement ID.
- Review the suite at each DGT admission session start (typically June–August) and before AITT mains/supplementary cycles.

*End of document.*
