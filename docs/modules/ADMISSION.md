# Module: Admission and enrollment

Status: API and screens built; covered by `backend/test/admission-fees.test.ts`. The trainee portal comes later.

## Actors

Clerk (enters), Principal (approves), trainee (portal, later), State systems (ITICAT allotment, SIDH).

## Flow

```mermaid
flowchart TD
  A[Applicant / allotment] --> B[Student record<br/>students]
  B --> C[Admission DRAFT]
  C --> D[SUBMITTED / UNDER_REVIEW]
  D -->|returned| C
  D -->|rejected| X[REJECTED]
  D -->|approved: admission_date set,<br/>medical fitness where the State asks| E[APPROVED]
  E --> F[Enrollment PROVISIONAL]
  F --> G[SIDH trainee verification<br/>Aadhaar / APAAR / Non-Aadhaar at Nodal ITI]
  G -->|PRN issued| H[Enrollment ACTIVE]
  G -->|no PRN by prn_cutoff_date| Y[DEACTIVATED]
  H --> I[COMPLETED / WITHDRAWN / TRANSFERRED_OUT]
```

## Steps and rules

1. **Student record** (`students`) — one per person per organization, so a transfer between the
   organization's ITIs keeps one record. SIDH value sets enforced by the database: gender
   (Male/Female/Others), SIDH highest qualification, PwD category, mobile format and uniqueness,
   names under 100 characters. Aadhaar only as vault reference + last 4 digits.
   Earlier examinations (`student_qualifications`) are entered as on the marksheet; from marks the percentage is worked
   out, and a change after the check needs a new check. The photo and the signature are the last uploaded picture of
   that document type which is not rejected.
2. **Eligibility (API)** — institute not closed (`INACTIVE`) and trade unit `ACTIVE`, checked again at submission and approval; age on `academic_intakes.age_cutoff_date` (2026: 17-08-2026) above the
   trade minimum, or the state override in `state_trade_eligibility` (Bihar: 17 for MMV and Mechanic
   Tractor); minimum qualification; class 10 subjects where the trade needs them
   (`cts_trades.tenth_subject_rule`, `students.tenth_subjects`); admission date within the intake window; seat
   available in `trade_unit_seat_matrix` (a unit without a row there cannot admit). What a State decides
   (residence, medical fitness, age in DST units) comes from `state_admission_policies`: in Bihar, ITICAT and counselling
   seats need a domicile in Bihar. No row or `NOT_SET` means nothing is refused.
3. **Admission** (`admissions`) — mode: MERIT, ITICAT, COUNSELLING, DIRECTORATE_ENROLLMENT (Bihar
   private ITIs), DIRECT, MANAGEMENT. ITICAT exists only in Bihar. ITICAT/counselling admissions need the counselling round,
   in Bihar also a DISTRICT or OPEN seat (DISTRICT seats need the district); other States have STATE and OTHER_STATE seats and
   rounds 1 to 6. The seat category must be in `state_reservation_rules` once the year is entered; an optional horizontal
   quota must belong to the State. State registration number alphanumeric and unique.
4. **Approval** — Principal (`admission.approve`). Needed documents must be verified: marksheet always; caste, EWS and
   disability certificates when the seat or student needs them; residence certificate where the State asks for it. The
   Principal may approve earlier with a reason, which is kept in the history. Aadhaar is never compulsory. The database requires `admission_date` and the
   reviewer for APPROVED. Every status change goes to `admission_status_history`.
   An approved applicant who never joins is cancelled by the Principal, which frees the seat, the ITICAT
   roll number and the state registration number. Birth date and qualification can be corrected later only
   if the student still fits every open admission.
5. **Enrollment** (`enrollments`) — created from the approved admission; one live enrollment per
   student across the platform. Opening the fee account happens here (see [FEE.md](FEE.md)).
6. **SIDH verification** (`trainee_verifications`) — consent required before Aadhaar e-KYC; Non-Aadhaar
   needs the Nodal ITI MIS code and reason; VERIFIED needs the PRN. ACTIVE enrollment needs the PRN.
   **Check the list** on the Enrollments page gives the trainees of a batch in the fields of SIDH Annexure-IV, with what is
   still wrong for each, and saves the ready ones as CSV or JSON. The Aadhaar number is always empty and is added on SIDH.
   SIDH has no public API, so `sidh_sync_log` is reserved and not written yet.
7. **Cut-off** — after `prn_cutoff_date`, enrollments without PRN become DEACTIVATED. They keep the seat until
   withdrawn, because a late PRN can still activate them.
8. **End states** — completion, withdrawal, cancellation, transfer (new enrollment with
   `transferred_from_enrollment_id`; the trainee's record and documents move to the receiving ITI).
   A transfer needs all dues paid and is possible up to the 25th week, unless the number of a DGT order is given.
   The receiving ITI may date its admission after the closing date. The PRN moves on with the trainee. Withdrawal while admissions are open releases the seat,
   unless the trainee already has a PRN.
   The admission in the receiving ITI is created by someone with `admission.view` in both ITIs, usually the
   organization administrator.

## Tables

`students`, `student_qualifications`, `student_documents`, `files`, `admissions`,
`admission_status_history`, `enrollments`, `enrollment_status_history`, `trainee_verifications`,
`sidh_sync_log`, `horizontal_quotas`, `state_reservation_rules`, `state_trade_eligibility`.

## API

`/orgs/:orgId/students` (+ `/documents`, `/qualifications`), `/orgs/:orgId/institutes/:instId/admissions` (+ `/submit`, `/approve`,
`/reject`, `/return`, `/cancel`), `/enrollments` (+ `/verification`, `/withdraw`, `/transfer`).
