# Which layer enforces what

The database refuses impossible or illegal rows: wrong tenant links, missing approvals, invalid
SIDH values, duplicate postings. Rules that need sums across rows, dates from other tables, or
settings that change per circular belong to the API, inside a transaction.

## The API must enforce

### Tenancy and access
- Every query is filtered by the caller's organization and institute memberships (`memberships`,
  `membership_permission_overrides`). A user id alone never grants access.
- Plan limits: institutes, active students, users (`subscriptions` snapshot) and module switches (`plan_features`).
- Suspended or cancelled organizations become read-only, and refuse invitation acceptance.
- The last active ORG_ADMIN cannot be revoked; revoking expires that person's pending invitations.

### Admission and enrollment
- Enrollment batch must equal the admission batch.
- Age on `academic_intakes.age_cutoff_date` ≥ trade minimum (or `state_trade_eligibility` override).
- Admission date within the intake window; seat count ≤ `trade_unit_seat_matrix.seats_in_matrix`.
- Reservation and horizontal quota counts per `state_reservation_rules`.
- After `prn_cutoff_date`, enrollments without PRN become `DEACTIVATED`.
- Set `aitt_registration_expires_on` from the training end date, where the limit is switched on.

### Fee
- Fee structure selected by institute, trade, category and the admission date.
- Private ITI annual total per course year ≤ applicable normative fee (`normative_fee_yearly`, else the cap).
- Year 2 charges posted when the batch's course year 2 is confirmed (bulk operation).
- Allocations never exceed the payment, waiver or refund amount, or a charge's outstanding amount.
- Refunds bounded by verified account credit; one executed reversal per payment. A cash reversal is bounded by
  the money still held (payments less refunds paid).
- The person who requests a waiver, adjustment, refund or reversal cannot approve it.
- Gap-free numbers from `document_sequences` with `SELECT ... FOR UPDATE` in the posting transaction.
- Balances come only from `student_fee_ledger_entries` (view `v_fee_account_balances`).
- Cash drawer: expected closing = opening + cash in − cash out ± adjustments; no outflow beyond cash held.

### Attendance, assessment, examination
- Attendance % = present (+ makeup) / working days from `batch_working_days` or monthly totals.
- Eligibility per `exam_cycles` thresholds; snapshot written to `exam_eligibility` and locked after SIDH upload.
- Formative marks locked after upload (`locked_at`). DST: ITI and industry shares weighted equally.
- No marksheet or certificate without OJT/project marks.
- Subject result from marks vs. snapshot pass marks; attempt result from all subjects.

### Affiliation, DST, instructors
- DST unit can admit only with an approved, unexpired MoU; third-shift DST units ≤ base units.
- Shift 8 third-shift rule from configuration (see OPEN_QUESTIONS #2).
- Reminders: affiliation renewal 1 year before `affiliation_valid_until`, DST reapply 6 months
  before MoU end, compliance records by `next_due_date`.
- Seat matrix refreshed from SIDH; units without a mapped approved instructor get no seats.

### Data protection
- Aadhaar only through the vault (`aadhaar_vault_ref`, last 4 digits); never in logs or `sidh_sync_log` payloads.
- Files served only through signed, permission-checked URLs.
- Every create/update/approval written to `audit_logs`.

## The database enforces (tested)

See `database/tests/run.sh` for the full list. Highlights: composite tenant foreign keys,
district belongs to the state on the same row,
one live enrollment per student, one live subscription per organization, SIDH value sets, PRN
before ACTIVE, consent before Aadhaar verification, third shift only in DST, DST MoU length,
approvals need orders, IPRN before NIMS approval, attendance only on working days, makeup needs
declaration, 1+3 exam attempts, idempotent payments, single posting per fee item, receipt void
audit, one open drawer per collector, single-sided ledger entries.
