# Regulatory compliance map

Every rule below was checked against the listed source in December 2026. "DB" means the database
refuses data that breaks the rule (tested in `database/tests/run.sh`). "API" means the application
must enforce it. Re-check this list whenever DGT, NCVET, SIDH or the State issues a new circular.

## Admission, trainee data and SIDH

| Rule | Source | Enforced | Where |
|---|---|---|---|
| Minimum age 14 on the first day of the academic session; no upper limit | DGT CTS curricula; NSTI admission notices | API | `cts_trades.min_age_years`, `academic_intakes.age_cutoff_date` |
| SIDH 2026 upload: age must exceed 14 on 2026-08-17 | CTS 2026 trainee upload validation (Annexure-II) | API | `academic_intakes.age_cutoff_date` |
| Bihar: minimum age 17 for Mechanic Motor Vehicle and Mechanic Tractor | Bihar DET, About DET document | API | `state_trade_eligibility` |
| Gender values Male / Female / Others | Trainee Verification Schedule CTS 2025, Annexure II | DB | `students.gender` |
| Category values General / OBC / SC / ST; EWS is a separate Yes/No | same | DB | `reservation_categories.sidh_category`, `students.is_ews` |
| Highest qualification: 8th, 10th, 12th, Diploma, Graduate and Above | same | DB | `students.sidh_highest_qualification` |
| PwD categories Blind / Deaf / Motor Disability / Mental Disability | same | DB | `students.pwd_category`, `chk_student_pwd` |
| Names under 100 characters | same | DB | `students.full_name` etc. (VARCHAR(99)) |
| Mobile: 10 digits, no +91 or 0, not shared with another trainee | same | DB (per organization) + API (platform-wide / SIDH) | `chk_student_mobile`, `uq_student_mobile` |
| StateRegNumber alphanumeric and unique | same | DB | `admissions.state_reg_number` |
| TraineeType Private / Trainee | same | DB | `admissions.trainee_type` |
| Shift 1/2/3 (1- and 2-year, 6-month session I), 6/7/8 (6-month session II); unit 1–40 | CTS 2025 and 2026 upload validation | DB | `trade_units.sidh_shift_no`, `unit_no` |
| IsTraineeDualMode Yes only when the unit is affiliated under DST | same | API (derived) | `trade_units.training_mode` |
| Only trainees with a valid PRN are admitted for academic and exam purposes | Leftover Trainee Verification CTS 2025 (13.07.2026) | DB (ACTIVE needs PRN) | `chk_enr_confirm` |
| No PRN by the cut-off: record deactivated, no later claims | Revised Trainee Verification Schedule CTS 2025 | API | `academic_intakes.prn_cutoff_date`, enrollment status `DEACTIVATED` |
| Consent form before Aadhaar e-KYC; refusing APAAR/Aadhaar never blocks verification | same | DB (consent) | `chk_tv_consent` |
| Non-Aadhaar trainees are verified at a Nodal ITI | same | DB | `chk_tv_nodal` |

## Bihar admission

| Rule | Source | Enforced | Where |
|---|---|---|---|
| Govt ITI admission through ITICAT (BCECEB) | Bihar DET; ITICAT-2026 prospectus | DB (ITICAT needs counselling round) | `admissions.admission_mode`, `chk_adm_counselling` |
| Private ITI enrollment by the Directorate of Training, then SIDH, e-KYC, PRN | Bihar DET | — | `admission_mode = 'DIRECTORATE_ENROLLMENT'` |
| 75% district seats, 25% open seats | Bihar DET; ITICAT-2026 seat tables | DB (district seat needs district) | `seat_pool`, `seat_district_id`, `chk_adm_district_pool` |
| Seat split SC 16, ST 1, EBC 18, BC 12, RCG 3, EWS 10, UR 40 (= 100%); ex-servicemen 5% horizontal | ITICAT-2026 prospectus, sections 5 and 6.1 | API (data seeded) | `state_reservation_rules`, `reservation_categories`, `horizontal_quotas` (seed `002`) |
| Counselling rounds: online, mop-up, spot | ITICAT-2026 prospectus | DB | `admissions.counselling_round` |
| Admitted only after being declared medically fit | Bihar DET | API | `admissions.medical_fit_on` |
| Govt ITI fee varies by category (SC/ST ₹20/month; others ₹70–₹50/month), ₹500 refundable caution deposit | Bihar DET | API (configured as fee structures) | `fee_structures.reservation_category_id`, `fee_heads.is_refundable` |

## Affiliation (Affiliation Norms 2025)

| Rule | Source clause | Enforced | Where |
|---|---|---|---|
| Third shift only in DST mode | 2.1(iii) | DB for shift 3; API for shift 8 | `chk_tu_third_shift_dst` |
| DST: valid industry MoU mandatory | 4.3(i) | API | `dst_mous` |
| DST MoU at least 3 years (engineering) / 2 years (non-engineering) | 4.3(vii) | DB | `chk_dst_dates` |
| Reapply at least 6 months before MoU end | 4.3(viii) | API | `dst_mous.mou_end_date` |
| Third-shift DST units ≤ base units | 4.3(v) | API | `trade_units` |
| Industry: ≥40 employees & ₹1 crore turnover (engineering, 3 yrs); ≥6 & ₹10 lakh (non-engineering, 2 yrs) | Table 13 | DB (figures required) + API (thresholds) | `chk_dst_turnover` |
| OJT plan signed by Principal, Trade Instructor, Company Supervisor | 4.3(x) | DB (file required to submit) | `dst_mous.ojt_plan_file_id` |
| Affiliation valid 6 years; apply for renewal 1 year before expiry | 2.5.5.4(A)(ii), 3.6 | API | `institutes.affiliation_valid_until` |
| Process types: add trade/unit, shifting, name change, merger, SCVT→NCVET, renewal, de-affiliation | Chapter 3, Chapter 7 | DB (approved needs order) | `institute_affiliation_events` |
| De-affiliation grounds include missing instructors and fees above the normative fee | 7.2(iv), 7.2(vi) | API | `instructor_assignments`, `normative_fee_caps` |
| Records: water tests every 3 months, disinfection logs, evacuation drills, structural audits, fire and structural safety certificates, lease deed, electricity bills, salary proof | Chapter 10, Annexure 17 | API (reminders) | `institute_compliance_records` |
| Grading used for adding units, renewal; only Govt ITIs graded ≥2.0 admit private candidates | 2.5.5.4(B); Private Candidate Guidelines 2022 | API | `institute_gradings` |

## Instructors (NIMS)

| Rule | Source | Enforced | Where |
|---|---|---|---|
| All instructors registered on NIMS (SIDH); approval by Authorized ITI issues IPRN | NIMS guidelines 02.03.2026; FAQ v4 | DB (approved needs IPRN) | `staff_members.nims_status`, `iprn` |
| Seat matrix generated from mapping of approved instructors with valid IPRN | NIMS OM-3 (July 2026) | API (sync) | `trade_unit_seat_matrix`, `instructor_assignments.nims_mapping_status` |

## Examination

| Rule | Source | Enforced | Where |
|---|---|---|---|
| Hall ticket: attendance ≥80%, formative assessment ≥60%, CBT and practical fees paid | AITT July 2026 guidelines | API (computed), DB (snapshot rules) | `exam_cycles`, `exam_eligibility` |
| States may relax attendance; 50–80% may sit after makeup if the ITI declares them eligible | AITT 2026; Supplementary 2025 schedule | DB (makeup needs declaration) | `attendance_makeups`, `chk_el_makeup` |
| Working days counted as decided by the State SSDEC | AITT July 2026 guidelines | API | `batch_working_days` |
| 1200 learning hours + 150 OJT/project hours per year | CTS Mains 2026 schedule; Affiliation Norms 1.3 | API | `exam_cycles.min_learning_hours`, `min_ojt_hours` |
| OJT/project marks required before marksheet and certificate | AITT July 2026 guidelines | API | `trade_subjects.assessment_type = 'OJT_PROJECT'` |
| Practical marks uploaded by examiners; no marks = absent | AITT 2026; Supplementary 2025 | DB (source recorded) | `exam_subject_results.marks_source` |
| CBT: 150 marks; pass 33% theory, 60% practical; formative 60% | AITT 2026; DGT curricula; Private Candidate Guidelines | API (per subject) | `trade_subjects.pass_marks` |
| No grace marks (CTS 2.0 curricula) | DGT CTS 2.0 curricula | — | no grace field; `cts_trades.curriculum_version` |
| One main + three supplementary attempts | Supplementary Exam 2025 schedule | DB | `chk_ea_attempts` |
| Registration ends after 1+3 attempts or 1.5 years after training, whichever is earlier | Goa DSDE (State notification citing DGT) | API | `enrollments.aitt_registration_expires_on` |
| CBT fee ₹213 per trainee (Mains 2026), online via SIDH by ITI or trainee; Govt ITIs without gateway may bulk-deposit to NIMI with proof | AITT July 2026 guidelines | DB (proof required) | `exam_fee_payments`, `chk_efp_proof` |
| DST: formative assessment by ITI and industry with equal weightage; practical exam by ITI | DST Policy Guidelines | DB (party recorded) | `formative_assessment_marks.assessed_by_party` |

## Fee

| Rule | Source | Enforced | Where |
|---|---|---|---|
| Private ITI normative annual fee: Engineering ₹26,000, Non-Engineering ₹21,200 | DGT DGE&T-19/19/2012-CD (Pt), 06.04.2022 | API (cap check) | `normative_fee_caps` (loaded) |
| 5% per annum escalation from 2024; review after 5 years; States may set their own norms | same | API | `escalation_*`, `normative_fee_yearly`, `normative_fee_caps.state_id` |
