# Module: Training, assessment and examination

Status: built (API and screens): attendance, formative assessment, exam fee, hall-ticket eligibility, results,
supplementary attempts and certificates.

## Calendar

DGT sessions and intakes are global masters (`academic_sessions`, `academic_intakes`,
`academic_calendar_events`); date revisions are kept in `academic_intake_date_history`. An institute
links a trade unit to an intake as a **batch**; `batch_course_years` holds Year 1 and Year 2 (Year 2
links to the next session's REGULAR intake).

The platform team enters further dates of DGT or a State under Masters > Calendar, each with its order. They appear on the
dashboard of every ITI; a HOLIDAY is taken out when an instructor fills the working days of a month.

## Attendance

- Working days per batch course year in `batch_working_days` (holidays excluded; the State SSDEC
  decides how days are counted).
- Daily marks in `trainee_attendance` — only on a recorded working day, once per day.
- ITIs with paper registers may enter monthly totals in `trainee_attendance_monthly`.
- Shortage between the makeup floor (e.g. 50%) and 80% can be made up (`attendance_makeups`, Principal-approved).

How the API applies this:

- Attendance can be kept only for a confirmed course year, inside its training dates, and never for a
  future date. Half days count 0.5; leave counts as not present.
- Changing a mark after the day needs a reason; old and new marks go to the audit log.
- One trainee's month has either daily marks or a monthly total, never both.
- **Percentage** = days present / recorded days that are not holidays, up to yesterday, plus today once
  the trainee is marked. Unmarked days count as not present and are shown separately. It is cut, not
  rounded, to two decimals, so 79.99% never passes as 80%.
- The days run from the start of training, also for a trainee who joined late or came by transfer.
  Enter the attendance of the earlier ITI as monthly totals. (Not confirmed by DGT; see
  [OPEN_QUESTIONS.md](../OPEN_QUESTIONS.md).)
- **Makeup** needs `exam.manage` (Principal), an exam cycle that allows it, every day marked, and a
  percentage inside the cycle's range. It counts for that exam cycle only, after it is marked completed.
- Confirming Year 2 of a batch moves its trainees from Year 1 to Year 2. The Year 1 register stays.

## Formative assessment

`formative_assessment_marks` per component (and subject), with the instructor who assessed it; locked after upload to SIDH. In DST the
ITI and the industry partner assess with equal weightage (`assessed_by_party`).

How the API applies this:

- The maximum and the date belong to a component of the class, not to one trainee.
- **Percentage** = marks / maximum of all components of the class, cut to two decimals. A missing mark
  counts as nothing and the result says so; it is never guessed.
- In DST the result is the mean of the two percentages, whatever maximum each party marks out of.
- The components must add up to the scheme: `fa_max_marks` of the exam cycle, else the trade's subject of
  type `FORMATIVE`. In DST each party may use the full or half of it. Without either, any total is accepted.
- After upload to SIDH a trainee's marks are locked. Reopening the eligibility unlocks them.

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

How the API applies this:

- Eligibility is always computed from the records as they are, and shows every reason that is missing.
- Steps: **finalise** (saves the snapshot, with the Principal's declaration for makeup cases), enter the same
  figures on SIDH, **mark as uploaded** (locks the marks), then enter the hall ticket number.
- A trainee who has passed the course year in another exam is `NOT_ELIGIBLE` with the reason `PASSED` and is not
  offered in the fee form, so a supplementary exam lists only those who still have a paper open.
- If marks, fees or the result change after finalising, the trainee must be finalised again before upload.
- Attendance that is below the minimum counts only with completed makeup of the same exam cycle, inside
  its range, and the declaration. `attendance_pct` in the snapshot includes the makeup.
- Learning and OJT hours are typed in, and only when the exam cycle sets a minimum.
- A fee counts once per trainee, type and exam cycle; a CBT fee below the cycle's amount is refused. A trainee
  who sits Year 1 papers and Year 2 in the same cycle has one fee record for both.
- Recording an exam fee does not touch the trainee's fee account or the cash drawer.
- NIMI deposit: Government ITIs only, with proof. A wrong entry is removed with a reason; the audit log keeps it.
- Everything here needs `exam.manage` (Principal), except marks, which the instructor enters.

## Results and certificates

- `exam_attempts`: attempt 1 is MAIN; up to three supplementary attempts (database-enforced).
  Registration expiry (`enrollments.aitt_registration_expires_on`) set by the API.
- `exam_subject_results`: marks with snapshot max/pass marks and their source (CBT, practical
  examiner, ITI OJT/project, formative). No practical marks = absent. Pass: 33% theory, 60%
  practical and formative; no grace marks under CTS 2.0.
- Corrections only through `exam_result_corrections` with an order reference.
- `student_certificates`: NTC, provisional NTC, marksheets, TC etc. with received/issued/handed-over
  tracking. No marksheet/certificate without OJT/project marks.

How the API applies this:

- **Entering**: the Principal types the marks per subject (or AB) and can save them as a draft. **Declaring** needs the
  date and where the result was published. After that a mark changes only by a correction with an order.
- An attempt needs the eligibility of that exam cycle uploaded to SIDH. For an exam sat before this software was
  used, a reason is asked for instead and kept in the audit log.
- Maximum and pass marks are copied when the first attempt starts. Those subjects are the syllabus of all later attempts.
- A subject counts as passed once it is passed. A supplementary attempt has only the subjects still open, and the
  totals use the standing marks of every subject. The percentage is cut to two decimals.
- OJT or project marks are not in the total: DGT shows them on the marksheet as a grade (A1, A, B, C).
- When a result is declared, an empty theory, practical or drawing mark means absent. An empty OJT or project mark
  keeps the result awaited; it can be filled in later.
- Formative marks come from the uploaded eligibility, on the scale of the subject.
- The CBT centre and the practical centre are kept with each attempt.
- Attempts are numbered by the API, also across a transfer between ITIs of the organization in the same trade.
  No new attempt after a pass, before the last result is declared, or after 1 + 3 attempts.
- **Registration limit**: `AITT_REGISTRATION_MONTHS` (default 0 = off) refuses exams held later than that many months
  after the training. Only a state source gives 18 months ([OPEN_QUESTIONS.md](../OPEN_QUESTIONS.md) #4).
- **Withheld** results are released with a new date.
- A **correction** works out this and every later attempt again. It is refused while a marksheet or NTC made from the
  old marks exists: cancel that first.
- **Completing the training** (Principal, after the last day of the last course year) is separate from the exam:
  a trainee who completed it can still sit exams and get certificates.

### Certificates

| Paper | Who makes it | When |
|---|---|---|
| Marksheet (per course year) | DGT or SCVT | Result declared, no OJT or project mark missing; also after a fail |
| NTC, provisional NTC | DGT or SCVT | Every course year of the trade passed |
| Transfer certificate | ITI | The trainee has left or completed the training |
| Character, bonafide, migration | ITI | Any time |

- DGT and SCVT papers go from awaited to received (number, issue date, scan) to handed over (who took it, relation, date).
- Papers of the ITI get the next number of the institute and year, `CERT/<MIS code>/<year>/000001`.
- A lost or wrong paper is cancelled with a reason; the duplicate can carry the same number.
- Fee dues do not block any of them (project decision, see [FEE.md](FEE.md)).
