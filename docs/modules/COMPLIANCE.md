# Module: Institute compliance

Status: built (API and screens).

| Area | Tables | Key rules |
|---|---|---|
| Affiliation | `institutes.affiliation_*`, `trade_units`, `trade_unit_affiliation_history`, `institute_affiliation_events` | Valid 6 years; renew 1 year before expiry; every process (add unit, shifting, name change, merger, SCVT→NCVET, DST conversion, renewal, de-affiliation, grading, inspection) needs an order to be APPROVED |
| Trade units | `trade_units` | SIDH shift 1/2/3 or 6/7/8, unit 1–40, third shift only in DST |
| Seat matrix | `trade_unit_seat_matrix` | Seats per unit per session as generated on SIDH from approved instructor mapping |
| Instructors | `staff_members`, `instructor_assignments` | NIMS: registered by ITI, approved by Authorized ITI, IPRN required for APPROVED; ITSU mapping status |
| DST | `dst_mous` | MoU ≥3 years (engineering) / ≥2 (non-engineering); industry employees/turnover, OJT plan and MoU file required to submit; DGT order required to approve; reapply 6 months before end |
| Records | `institute_compliance_records` | Water tests (quarterly), disinfection logs, evacuation drills, structural audit, fire/structural safety certificates, lease deed, electricity bills, salary proof — with `next_due_date` reminders |
| Grading | `institute_gradings` | Score per session; ≥2.0 needed for a Govt ITI to admit private candidates |

## Reminders

The first tab of the screen lists what is due, the urgent things first: affiliation renewal (from one year before
the end), DST units without a running MoU and MoUs that end within six months, records due within 30 days or overdue
(only the newest record of a kind counts), instructors without an IPRN, units without a mapped trade instructor,
and trades with more third-shift DST units than units in the other shifts.

## How the API applies the rules

- **NIMS**: the ITI types the stage shown on SIDH. Only an approved instructor with an IPRN can be marked as mapped to a
  unit. When an instructor leaves or loses the approval, the mapping ends by itself. The seat matrix screen shows how
  many instructors are mapped; the figures of the matrix are still typed from SIDH.
- **DST MoU**: draft, submitted, approved, or rejected and terminated. The length, the size of the industry and both files are
  checked before it is submitted. Approval needs the DGT order and turns the unit into a DST unit. A DST unit
  admits only while an approved MoU is running on the admission date.
- **Affiliation events**: an approval needs the order number and date, and then makes the change itself: renewal sets the
  validity (six years unless typed), change of name or place updates the institute, de-affiliation closes the unit
  and writes `trade_unit_affiliation_history`. The status of a unit can also be changed on its own screen, with an order.
- **Third shift**: too many third-shift DST units are shown as a reminder and not refused, because the norm does not say how
  units that existed before are counted.
- **Private candidates**: refused at a private ITI, and at a government ITI without a recorded grading of 2.0 or more.
- **Records** entered by mistake are removed with a reason; the whole row stays in the audit log.
