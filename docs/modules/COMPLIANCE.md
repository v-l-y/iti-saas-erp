# Module: Institute compliance

Status: schema ready and tested; API planned for Phase 3.

| Area | Tables | Key rules |
|---|---|---|
| Affiliation | `institutes.affiliation_*`, `trade_units`, `trade_unit_affiliation_history`, `institute_affiliation_events` | Valid 6 years; renew 1 year before expiry; every process (add unit, shifting, name change, merger, SCVT→NCVET, DST conversion, renewal, de-affiliation, grading, inspection) needs an order to be APPROVED |
| Trade units | `trade_units` | SIDH shift 1/2/3 or 6/7/8, unit 1–40, third shift only in DST |
| Seat matrix | `trade_unit_seat_matrix` | Seats per unit per session as generated on SIDH from approved instructor mapping |
| Instructors | `staff_members`, `instructor_assignments` | NIMS: registered by ITI, approved by Authorized ITI, IPRN required for APPROVED; ITSU mapping status |
| DST | `dst_mous` | MoU ≥3 years (engineering) / ≥2 (non-engineering); industry employees/turnover, OJT plan and MoU file required to submit; DGT order required to approve; reapply 6 months before end |
| Records | `institute_compliance_records` | Water tests (quarterly), disinfection logs, evacuation drills, structural audit, fire/structural safety certificates, lease deed, electricity bills, salary proof — with `next_due_date` reminders |
| Grading | `institute_gradings` | Score per session; ≥2.0 needed for a Govt ITI to admit private candidates |

Reminders (planned): affiliation renewal, DST reapplication, compliance records due, instructors
without IPRN, units without mapped instructors (no seats).
