# Regulatory compliance map

Each rule below was read in the listed source (accessed 18–20 December 2026; links in
[Sources](#sources)). Re-check this list whenever DGT, NCVET, SIDH or the State issues a new circular.

**Status** says what actually enforces the rule today:

| Status | Meaning |
|---|---|
| **DB** | The database refuses data that breaks the rule (tested in `database/tests/run.sh`) |
| **API** | Implemented in the API and covered by `backend/test` |
| **Data** | The values are loaded (seed or table); the code that uses them is not built yet |
| **Planned** | Not enforced yet; the module that will enforce it is listed in [ROADMAP.md](ROADMAP.md) |

All modules are built. What is still **Planned** waits for an answer listed in [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md).

## Admission, trainee data and SIDH

| Rule | Source | Status | Where |
|---|---|---|---|
| Minimum age: 14 years completed on the first day of the academic session; no upper limit | [S1], [S2] | API | `cts_trades.min_age_years`, `academic_intakes.age_cutoff_date` |
| SIDH 2026 upload validation checks age above 14 on 2026-08-17 (that session's start); the date is data, not code | [S3] | API (date from the intake) | `academic_intakes.age_cutoff_date` |
| Bihar: minimum age 17 for Mechanic Motor Vehicle and Mechanic Tractor | [S4] | API (rows loaded with the DGT masters) | `state_trade_eligibility` |
| Class 10 with Science and Mathematics, or a vocational subject of the same sector, for about 58 trades (Electrician, Fitter, Mechanic Diesel ...); a few without the vocational alternative | [S23] rows 1–140 | API | `cts_trades.tenth_subject_rule`, `students.tenth_subjects` |
| Admission only against units in the final seat matrix | [S21] | API | `trade_unit_seat_matrix` |
| Session 2026-27: admission closed finally on 15.10.2026; no change of ITI or trade for admissions of the extended period | [S21] | API | `academic_intakes.admission_end_date`, `no_transfer_from` (23.09.2026, loaded with the DGT masters); an exception needs the number of the order |
| A seat is filled again only if the trainee who left had no PRN, and in the same ITI, trade, shift and unit. Written for session 2026-27 as a one-time measure; the API applies the PRN part always | [S22] | API | `enrollments.prn`, `seat_released` |
| Transfer to another ITI only up to the 25th week, for reasons such as a parent's transfer, after all dues are paid | [S24] 3.1(iv) | API (dues always; dates can be lifted by an order; `TRANSFER_LAST_WEEK`). Whether the limit is still in force: OPEN_QUESTIONS #12 | `assertTransfer` in `admission-rules.ts` |
| No regular admission in a trade in which the person already holds a certificate; another trade is allowed | [S24] 3.3; [S25] | API (when the NTC is recorded in this organization; for others the ITI checks the certificate). Dropout rules of the order: OPEN_QUESTIONS #13 | `assertNotCertified` in `admission-rules.ts` |
| Gender values Male / Female / Others | [S5] Annex II | DB | `students.gender` |
| Category values General / OBC / SC / ST; EWS is a separate Yes/No | [S5] Annex II | DB | `reservation_categories.sidh_category`, `students.is_ews` |
| Highest qualification: 8th, 10th, 12th, Diploma, Graduate and Above | [S5] Annex II | DB | `students.sidh_highest_qualification` |
| PwD categories Blind / Deaf / Motor Disability / Mental Disability | [S5] Annex II | DB | `students.pwd_category`, `chk_student_pwd` |
| Names under 100 characters | [S5] Annex II | DB | `students.full_name` etc. (VARCHAR(99)) |
| Mobile: 10 digits, no +91 or 0 | [S5] Annex II | DB | `chk_student_mobile` |
| Mobile not shared with another trainee | [S5] Annex II | DB within one organization. Across organizations SIDH checks it: one customer must not learn about trainees of another | `uq_student_mobile` |
| StateRegNumber alphanumeric and unique | [S5] Annex II | DB | `admissions.state_reg_number` |
| TraineeType Private / Trainee | [S5] Annex II | DB | `admissions.trainee_type` |
| Shift 1/2/3 (1- and 2-year trades, 6-month session I), 6/7/8 (6-month session II); unit 1–40 | [S3], [S5] Annex II | DB (values, unit range) + API (6/7/8 only on 6-month trades) | `trade_units.sidh_shift_no`, `unit_no` |
| IsTraineeDualMode Yes only when the unit is affiliated under DST | [S5] Annex II | Data (derived from unit) | `trade_units.training_mode` |
| Only trainees with a valid PRN are admitted for academic and exam purposes | [S6] | DB (ACTIVE enrollment needs a PRN) | `chk_enr_confirm` |
| No PRN by the cut-off: record deactivated, no later claims. Update the date whenever DGT or DET extends it. Session 2026-27: 21.12.2026, extended to **08.01.2027**, "no further chance" [S29] | [S5], [S6] | API (worker job) | `academic_intakes.prn_cutoff_date`, enrollment status `DEACTIVATED` |
| Consent form before Aadhaar e-KYC; refusing APAAR/Aadhaar never blocks verification | [S5] | DB (consent before VERIFIED) | `chk_tv_consent` |
| Non-Aadhaar trainees are verified at a Nodal ITI | [S5] | DB | `chk_tv_nodal` |

## Bihar admission

| Rule | Source | Status | Where |
|---|---|---|---|
| Govt ITI admission through ITICAT (BCECEB) | [S4], [S7] | DB (ITICAT needs counselling round and pool) | `chk_adm_counselling` |
| Private ITI enrollment by the Directorate of Training, then SIDH, e-KYC, PRN | [S4] | Data (admission mode) | `admission_mode = 'DIRECTORATE_ENROLLMENT'` |
| ITICAT seats are for permanent residents of Bihar | [S7] section 5 | API | `students.domicile_state_id` |
| Matric certificate and marksheet, caste, residence certificate and Aadhaar with the application | [S7] enclosures | API (checklist at approval; Aadhaar never compulsory, see [S6]) | `student_documents` |
| 75% district seats, 25% open seats | [S4], [S7] seat tables | DB (district seat needs district) | `chk_adm_district_pool` |
| Seat split SC 16, ST 1, EBC 18, BC 12, RCG 3, EWS 10, UR 40 (= 100%); ex-servicemen 5% horizontal | [S7] sections 5, 6.1 | Data (seed `002`, editor in Masters); one row per category enforced by DB; 100% total by the API; seats per category are shown as a guide, admission is not refused, because the BCECEB seat table decides | `state_reservation_rules` (`uq_reservation_rule`) |
| Counselling rounds: online, mop-up, spot | [S7] | DB (values) | `admissions.counselling_round` |
| Admitted only after being declared medically fit | [S4] | API (government ITIs) | `admissions.medical_fit_on` |
| Govt ITI fee varies by category (SC/ST ₹20/month; others ₹70–₹50/month), ₹500 refundable caution deposit — undated DET page; confirm current amounts | [S4] | API (fee structure per category); confirm the current amounts with DET | `fee_structures.reservation_category_id` |

## Admission in the other States and Union Territories

DGT sets the trades, age, qualification, dates, attendance, marks and exams for all of India. Reservation, counselling,
residence, medical fitness and caution money are decided by each State. They are data (`state_admission_policies`,
`state_reservation_rules`, `horizontal_quotas`, `state_trade_eligibility`; editor in Platform masters > States). A rule is
entered only with an official source and is **never copied from Bihar**. Where nothing is entered, the API refuses nothing
on that point and the admission form says so.

| State | Loaded with `npm run db:masters` | Not loaded | Source |
|---|---|---|---|
| Bihar | All (section above) | — | [S4], [S7] |
| Delhi | Percentages of 2026 (SC 15, ST 7.5, OBC 27, EWS 10; UR 40.5 is what remains), quotas, no residence rule, medical fitness for government ITIs, age 18 in DST units, caution money only after completion | — | [S34] |
| Goa | Residence certificate, medical fitness for government ITIs, age 16 for Drone Technician | Percentages (cut off in the file). Caution money: returned after completion or on leaving within one month; the software has no such rule, so the usual refund rule applies | [S35] |
| Telangana, Odisha | Seat categories and quotas; percentages of 2024 as a note only | Percentages and rules of 2026 | [S36], [S37] |
| West Bengal | Authority and portal | Percentages and rules | [S38] |
| The other 30 | Districts and the categories UR, EWS, OBC, SC, ST | Percentages and rules | — |

| Rule | Status | Where |
|---|---|---|
| ITICAT only for ITIs in Bihar | API | `assertCounselling` in `admissions.ts` |
| Counselling needs a round (rounds 1 to 6, online, mop-up, spot) | DB | `chk_adm_counselling` |
| Residence, medical fitness and DST age as the State says | API | `state_admission_policies` |
| 791 districts with LGD codes. They come from an open table built on the LGD, not from the LGD site itself | Data (`database/masters/003`) | `districts.lgd_code` |

## Affiliation (Affiliation Norms 2025, [S8])

| Rule | Clause | Status | Where |
|---|---|---|---|
| Third shift only in DST mode | 2.1(iii); DGT de-affiliated 3rd-shift non-DST units [S9] | DB for shift 3; API for shift 3 and 8 (8 by assumption, see OPEN_QUESTIONS #2) | `chk_tu_third_shift_dst`, `THIRD_SHIFT_SIDH_CODES` |
| DST: valid industry MoU mandatory | 4.3(i) | API (admission refused) | `dst_mous` |
| DST MoU at least 3 years (engineering) / 2 years (non-engineering) | 4.3(vii) | DB | `chk_dst_dates` |
| Reapply at least 6 months before MoU end | 4.3(viii) | API (reminder) | `dst_mous.mou_end_date` |
| Third-shift DST units ≤ base units | 4.3(v) | API (reminder) | `trade_units` |
| Industry: ≥40 employees and ₹1 crore turnover (engineering, 3 years); ≥6 and ₹10 lakh (non-engineering, 2 years) | Table 13 | DB (figures required to submit) + API (thresholds) | `chk_dst_turnover` |
| OJT plan signed by Principal, Trade Instructor, Company Supervisor | 4.3(x) | DB (file required to submit) | `dst_mous.ojt_plan_file_id` |
| Affiliation valid 6 years; apply for renewal 1 year before expiry | 2.5.5.4(A)(ii), 3.6 | Data + API (reminder) | `institutes.affiliation_valid_until` |
| Process types: add trade/unit, shifting, name change, merger, SCVT→NCVET, renewal, de-affiliation | Chapter 3, Chapter 7 | DB (APPROVED needs an order) | `institute_affiliation_events` |
| De-affiliation grounds include missing instructors and fees above the normative fee | 7.2(iv), 7.2(vi) | API (reminder for units without an instructor; fee cap) | `instructor_assignments`, `normative_fee_caps` |
| Records: water tests every 3 months, disinfection logs, evacuation drills, structural audits, fire and structural safety certificates, lease deed, electricity bills, salary proof | Chapter 10, Annexure 17 | Data (table) + API (reminders) | `institute_compliance_records` |
| Grading used for adding units and renewal | 2.5.5.4(B) | Data (table) | `institute_gradings` |
| Only Government ITIs graded 2.0 and above may admit private candidates | [S10] | API | `institute_gradings` |

## Instructors (NIMS)

| Rule | Source | Status | Where |
|---|---|---|---|
| All instructors registered on NIMS (SIDH) by the ITI; the instructor reports with original certificates to the Authorized ITI, which approves; NIMS then issues the IPRN | [S11] | DB (APPROVED needs an IPRN) + API | `staff_members.nims_status`, `iprn` |
| Seat matrix generated from the mapping of approved instructors with a valid IPRN | [S12] | Data (typed from SIDH) + API (mapping needs approval) | `trade_unit_seat_matrix`, `instructor_assignments.nims_mapping_status` |

## Examination

| Rule | Source | Status | Where |
|---|---|---|---|
| Hall ticket: attendance ≥80%, formative assessment ≥60%, CBT and practical fees paid | [S13] (Mains 2026), [S14] (Supplementary 2025) | DB (snapshot consistency) + API | `exam_cycles`, `exam_eligibility` |
| States may relax attendance; 50–80% may sit after makeup if the ITI declares them eligible | [S13]; [S15] | DB (makeup needs declaration) + API | `attendance_makeups`, `chk_el_makeup` |
| Working days counted as decided by the State SSDEC | [S13] | API | `batch_working_days` |
| 1,200 learning hours + 150 OJT/project hours per year | [S16]; [S8] ch. 1.3 | Data (per cycle) + API (hours typed in) | `exam_cycles.min_learning_hours`, `min_ojt_hours` |
| OJT/project marks required before marksheet and certificate | [S13] | API (result stays awaited; no marksheet or NTC) | `trade_subjects.assessment_type = 'OJT_PROJECT'` |
| The marksheet shows OJT or project work as a grade: A1 from 90, A from 75, B from 60, C below 60 ("Satisfactory", so no pass mark). It is not part of the total | [S30] (grades); that it is outside the total is read from published marksheets with a total of 600 | API | `exam_attempts.total_marks`, `ojt_grade` in the results |
| Maximum marks per year: Trade Theory 100, Employability Skills 50, Trade Practical 250, Formative 200 (= 600). The guidelines for the 6-month trades of April 2026 say 120 for formative; 200 is used for all trades | [S13]; [S31] | Data (`database/masters/001`) | `trade_subjects.max_marks` |
| Practical marks uploaded by examiners; no practical/drawing marks = absent | [S13]; [S14] | DB (source recorded) + API (empty = absent) | `exam_subject_results.marks_source` |
| Mains 2026 CBT pattern: 2 hours, 75 questions, 150 marks; pass 33% in Trade Theory and in Employability Skills | [S13] | Data (per subject) + API | `trade_subjects.max_marks`, `pass_marks` |
| Trade practical and formative assessment pass mark 60%; other subjects 33% (CTS 2.0 curricula; same for private candidates) | [S2], [S10] | Data (per subject) + API | `trade_subjects.pass_marks` |
| First-year trainees of 2-year trades who fail the Mains are shown as "Promoted with Back", from admission year 2025 | [S28] | API (wording on screen and in the CSV; the result stays FAIL) | `exam_attempts.result` |
| No grace marks under CTS 2.0 curricula | [S2] | — (no grace field) | `cts_trades.curriculum_version` |
| One main + three supplementary attempts | [S15] | DB | `chk_ea_attempts` |
| Registration ends after 1+3 attempts or 1.5 years after training, whichever is earlier — **state source only** (Goa DSDE); not found in a DGT order | [S17] | API, switched off until confirmed (`AITT_REGISTRATION_MONTHS`) | `enrollments.aitt_registration_expires_on` |
| CBT fee ₹213 per trainee (Mains 2026), online via SIDH by the ITI or the trainee; Govt ITIs without a gateway may bulk-deposit to NIMI with proof | [S13] | DB (proof required) + API (Govt ITIs only) | `exam_fee_payments`, `chk_efp_proof` |
| DST: formative assessment by the ITI and the industry partner with equal weightage; practical exam by the ITI | [S18] | DB (party recorded) + API (weighting) | `formative_assessment_marks.assessed_by_party` |

### Leftover/Supplementary Examination 2026

Order of 02.12.2026 [S19], with the dates of Revision 2.0 of 18.12.2026 [S26]:

| What | Dates |
|---|---|
| Eligibility and application, CBT and practical fees | 03.12.2026 – 19.12.2026 |
| CBT hall tickets; CBT | 24.12.2026 – 31.12.2026; 28.12.2026 – 31.12.2026 |
| Practical centres (State) | 20.12.2026 – 31.12.2026 |
| Practical hall tickets; practical and OJT/project viva | 01.01.2027 – 08.01.2027; 04.01.2027 – 08.01.2027 |
| Practical marks: examiner; Nodal ITI; State | until 11.01.2027; 15.01.2027; 18.01.2027 |
| Result; grievances | 21.01.2027; 01.02.2027 – 15.02.2027, only on SIDH |

- Practical: first year of 2-year trades, 1-year and 6-month trades on 4–6 January; second year on 7–8 January, 9:30.
- Who may sit: admission year 2022 (second year of 2-year trades) and everyone from admission year 2023, if the ITI
  declares them eligible: failed or absent before, entries not made in time, attendance 50–80% with makeup, or PRN
  received after the Mains. This is the rule of the Supplementary 2025, so the code did not change.
- DGT sends the practical papers for Electrician, Fitter, Electronics Mechanic, MMV, COPA, Welder and Mechanic Diesel;
  the State sets the others [S27].


## Fee

| Rule | Source | Status | Where |
|---|---|---|---|
| Private ITI normative annual fee: Engineering ₹26,000, Non-Engineering ₹21,200 | [S20] | Data (seed `004`); API (cap check at activation of a structure) | `normative_fee_caps` |
| "Uniform escalation of 5% per annum starting from 2024" — the letter does not say simple or compound; States may set their own norms; review after 5 years | [S20] | Data + API: 5% of the base fee for each year from 2024 (`SIMPLE`, project decision, OPEN_QUESTIONS #1); an amount confirmed for a year wins | `normative_fee_caps`, `normative_fee_yearly` |

## Sources

All accessed 18–20 December 2026.

| Ref | Document | Link |
|---|---|---|
| S1 | NSTI Bhubaneswar, CTS Admission Notice 2025-26 (age rule) | https://nstibhubaneswar.dgt.gov.in/sites/default/files/2025-06/CTS%20Admission%20Notice%202025-26%20Website.pdf |
| S2 | DGT CTS 2.0 curriculum, e.g. Mechanic Tractor (NSQF-3), section 2.4 (age, pass marks, no grace) | https://dgt.gov.in/sites/default/files/2023-12/Mechanic%20Tractor_CTS2.0_NSQF-3.pdf |
| S3 | CTS 2026 training calendar with trainee upload validation, Annexure-II (copy published by ITI Jaffarpur, Delhi) | https://itijaffarpur.delhi.gov.in/sites/default/files/itijaffarpur/circulars-orders/cts-2026_training_calendar_compressed.pdf |
| S4 | Directorate of Employment & Training, Bihar — About DET (undated) | https://det.bihar.gov.in/assets/img/doc/about-detpdf-en.pdf |
| S5 | DGT, Revised Trainee Verification Schedule for CTS 2025 with annexures | https://dgt.gov.in/sites/default/files/2026-01/Revised-Trainee-Verification-Schedule-for-CTS-2025-withannexures_0.pdf |
| S6 | DGT, Leftover Trainee Verification for session CTS-2025 (13.07.2026) | https://www.dgt.gov.in/sites/default/files/2026-07/Leftover%20Trainee%20Verification%20for%20the%20session%20CTS-2025_13_07_2026_0.pdf |
| S7 | BCECEB, ITICAT-2026 Prospectus (seat matrix: …/pdf_Seat/ITICAT26_SM.pdf) | https://bceceboard.bihar.gov.in/pdf_Pros/PROS_ITICAT26.pdf |
| S8 | DGT, Affiliation Norms for ITIs 2025 (circular, Dec 2025); portal https://affiliation-dgt.skillindiadigital.gov.in/ | https://dgt.gov.in/sites/default/files/2025-12/Circular-for-Affiliation-Norms-for-ITIs-2025_2.pdf |
| S9 | DGT, GRC minutes on 3rd-shift non-DST unit de-affiliation (24.08.2026) | https://dgt.gov.in/sites/default/files/2026-08/GRC%20MOM%2024.08.26%20%281%29_0.pdf |
| S10 | DGT, Revised Guidelines for Private Candidates under CTS (01.02.2022) | https://dgt.gov.in/sites/default/files/2025-03/Revised_Guidelines_for_Private_Candidates%20_01_02_2022.pdf |
| S11 | DGT, NIMS DO letter with guidelines, user manual and FAQ (02.03.2026) | https://dgt.gov.in/sites/default/files/2026-03/NIMS%20DO%20letter%20with%20guidelines_user%20manual_FAQ_02_03_2026_0.pdf |
| S12 | DGT, NIMS OM-3 (July 2026) | https://www.dgt.gov.in/sites/default/files/2026-07/NIMS%20OM%20-3%20signed1.pdf |
| S13 | DGT, Detailed Guidelines for AITT July 2026 Mains (CTS) | https://dgt.gov.in/sites/default/files/2026-06/Detailed-Guidelines-Regarding-All-India-Trade-Test-%28AITT%29-July-2026-Mains-examination-for-CTS-trainees_0.pdf |
| S14 | DGT, Detailed Guidelines for CTS Supplementary 2025 | https://www.dgt.gov.in/sites/default/files/2025-11/Detailed-Guidelines-Supplementary-2025.pdf |
| S15 | DGT, Supplementary Exam 2025 Schedule (three supplementary attempts; 50–80% makeup) | https://dgt.gov.in/sites/default/files/2025-11/Supplementary-Exam-2025-Schedule.pdf |
| S16 | DGT, CTS Mains 2026 Schedule (1,200 + 150 hours) | https://dgt.gov.in/sites/default/files/2026-05/CTS-Mains-2026-Schedule.pdf |
| S17 | Directorate of Skill Development & Entrepreneurship, Goa — Exam page | https://dsde.goa.gov.in/exam/ |
| S18 | DGT, Policy Guidelines for Dual System of Training | https://dgt.gov.in/sites/default/files/2023-12/B_Policy_Guidelines_for_DST.pdf |
| S19 | DGT, Detailed Schedule for CTS Leftover/Supplementary Examination 2026 (02.12.2026; scanned) | https://dgt.gov.in/sites/default/files/2026-12/Supplementary-2026.pdf |
| S20 | DGT letter DGE&T-19/19/2012-CD (Pt), 06.04.2022, Normative Training Fee chargeable by Private ITIs (scan supplied by the project owner; listed at https://dgt.gov.in/en/archived-order-circular?page=9) | — |
| S21 | DGT, Extension of closing date of admission for CTS courses (09.10.2026) | https://dgt.gov.in/sites/default/files/2026-10/Extension%20of%20closing%20date%20of%20admission%20for%20%28CTS%29%20courses.pdf |
| S22 | DGT, One-time de-activation of SIDH data of migrated trainees who have discontinued, Session 2026-27 (published 13.10.2026) | https://dgt.gov.in/sites/default/files/2026-10/One-time%20de-activation%20of%20SIDH%20data%20of%20migrated%20trainees%20who%20have%20discontinued%2C%20Session%202026-27%20%E2%80%93%20regarding%20with%20annexure.pdf |
| S23 | DGT, list of CTS trades with minimum qualification | https://dgt.gov.in/en/cts-details |
| S24 | DGT, Guidelines for Examination in ITIs (undated copy; cites orders up to 2021) | https://ncvtmis.gov.in/Pages/FileDownload.aspx?fileId=1392 |
| S25 | DGT order on re-admission of CTS trainees, 24.09.2025 — scanned; known here only through a private website's summary | https://itipathshala.com/cts-re-admission-dropout-rules/ |
| S26 | DGT, Revision 2.0 in Schedule for CTS Leftover/Supplementary Examination 2026 (18.12.2026) | https://dgt.gov.in/sites/default/files/2026-12/Revision-2-in-CTS-Supplementary-Examination-2026.pdf |
| S27 | DGT, Centralized Practical Examination Question Papers for seven trades, January 2027 (18.12.2026) | https://dgt.gov.in/sites/default/files/2026-12/Centralised-Practical-QP.pdf |
| S28 | DGT, New e-Certificate Formats and Result Status Modifications from admission year 2025 (29.04.2026) | https://dgt.gov.in/sites/default/files/2026-04/Marksheet-and-Certificate-Changes_CTS_2025-admission-year-onwards_0.pdf |
| S29 | DGT, Extension of the last date for trainee verification, Session 2026-27 (16.12.2026), sent on by Bihar DET as No. 2513 | https://det.bihar.gov.in/assets/letter/letter6.pdf |
| S30 | DGT, Guidelines for On-the-Job Training and Project Work in ITIs under CTS (16.02.2026) | https://dgt.gov.in/sites/default/files/2026-02/OJT-Guidelines_ITIs_CTS.pdf |
| S31 | DGT, Detailed Guidelines regarding AITT April 2026 (6-month trades) | https://dgt.gov.in/sites/default/files/2026-04/Detailed-Guidelines-Regarding-AITT-April-2026-(6-month)_0.pdf |
| S32 | DGT, CTS 2026 Training Calendar with Annexures (08.05.2026) | https://dgt.gov.in/sites/default/files/2026-05/CTS-2026%20Training%20Calendar%20with%20Annexures_08_05_2026_Revised.pdf |
| S33 | DGT, CTS Mains Schedule 2026, Revision 2.0 | https://dgt.gov.in/sites/default/files/2026-05/CTS-Mains-Schedule-2026-Rev-2.pdf |
| S34 | DTTE Delhi, online admission 2026 and fee structure 2026-27 | https://itijaffarpur.delhi.gov.in/sites/default/files/inline-files/202606052129558876.pdf |
| S35 | DSDE Goa, ITI Prospectus 2026-27 | https://dsde.goa.gov.in/wp-content/uploads/2026/06/iti-prospectus-26-27-compressed.pdf |
| S36 | Telangana, ITI Prospectus 2024 | https://iti.telangana.gov.in/pdf2024/Prospectus-2024.pdf |
| S37 | Odisha (SAMS), ITI Common Prospectus 2024 | https://skill.samsodisha.gov.in/CP/ITICP_2024.pdf |
| S38 | DVET West Bengal, admission notice of 12.06.2026 | https://dvet.wb.gov.in/notice/notice_download/36a16a2505369e0c922b6ea7a23a56d2 |

S21 to S38 were accessed on 23 December 2026. S23, S32 and S33 are the source of the official masters in `database/masters/`.
