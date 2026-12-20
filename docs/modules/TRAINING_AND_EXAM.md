# Module: Training, assessment and examination

Status: schema ready and tested; API planned for Phase 2.

## Calendar

DGT sessions and intakes are global masters (`academic_sessions`, `academic_intakes`,
`academic_calendar_events`); date revisions are kept in `academic_intake_date_history`. An institute
links a trade unit to an intake as a **batch**; `batch_course_years` holds Year 1 and Year 2 (Year 2
links to the next session's REGULAR intake).

## Attendance

- Working days per batch course year in `batch_working_days` (holidays excluded; the State SSDEC
  decides how days are counted).
- Daily marks in `trainee_attendance` — only on a recorded working day, once per day.
- ITIs with paper registers may enter monthly totals in `trainee_attendance_monthly`.
- Shortage between the makeup floor (e.g. 50%) and 80% can be made up (`attendance_makeups`, Principal-approved).

## Formative assessment

`formative_assessment_marks` per component (and subject); locked after upload to SIDH. In DST the
ITI and the industry partner assess with equal weightage (`assessed_by_party`).

## Exam cycle and eligibility

```mermaid
flowchart LR
  EC[exam_cycles<br/>thresholds from circular] --> E[Compute per trainee:<br/>attendance %, FA %, fees, learning/OJT hours]
  E -->|all met| OK[ELIGIBLE]
  E -->|attendance short, makeup done,<br/>Principal declares| MK[ELIGIBLE_WITH_MAKEUP]
  E -->|otherwise| NO[NOT_ELIGIBLE + reasons]
  OK --> U[Upload to SIDH, hall ticket]
  MK --> U
```

- Thresholds are stored per cycle (`min_attendance_pct` 80, `min_fa_pct` 60, makeup floor, CBT fee
  per trainee, learning and OJT hours) because DGT can change or relax them.
- Exam fee paid on SIDH by the ITI or the trainee (`exam_fee_payments`, items per trainee); NIMI
  bulk deposit needs proof.
- `exam_eligibility` keeps the snapshot that was uploaded.

## Results and certificates

- `exam_attempts`: attempt 1 is MAIN; up to three supplementary attempts (database-enforced).
  Registration expiry (`enrollments.aitt_registration_expires_on`) set by the API.
- `exam_subject_results`: marks with snapshot max/pass marks and their source (CBT, practical
  examiner, ITI OJT/project, formative). No practical marks = absent. Pass: 33% theory, 60%
  practical and formative; no grace marks under CTS 2.0.
- Corrections only through `exam_result_corrections` with an order reference.
- `student_certificates`: NTC, provisional NTC, marksheets, TC etc. with received/issued/handed-over
  tracking. No marksheet/certificate without OJT/project marks.
