-- Official calendar of DGT: sessions 2025-26 and 2026-27 and their exam cycles.
-- Safe to re-run: a row that exists is never changed. Later orders of DGT are entered under Masters, which keeps
-- the history of the dates.

-- The code is the session number that SIDH asks for (82026 for 2026-27)
INSERT IGNORE INTO academic_sessions (session_year, session_code, label) VALUES
  (2025, '82025', '2025-26'), (2026, '82026', '2026-27');

-- 2025-26: admission closed on 17.10.2025, trainee verification 28.01.2026 - 22.04.2026 (letter of 09.01.2026);
-- start 01.09.2025 (SIDH counts the age on that day); training ended on 16.06.2026 (Mains 2026 schedule).
INSERT IGNORE INTO academic_intakes
  (academic_session_id, training_pattern, admission_end_date, training_start_date, training_period_end_date, expected_exam_period,
   age_cutoff_date, verification_start_date, prn_cutoff_date, source_order_reference, status)
SELECT id, 'REGULAR', '2025-10-17', '2025-09-01', '2026-06-16', 'July 2026', '2025-09-01', '2026-01-28', '2026-04-22',
  'DGT-MISO11/1/2025-O/o DIR (TC) [71015] dated 09.01.2026; Mains 2026 schedule', 'ACTIVE'
FROM academic_sessions WHERE session_year = 2025;

-- 2026-27: training calendar of 08.05.2026; admission closed finally on 15.10.2026 (letter of 09.10.2026: no change of ITI
-- for those admitted after 22.09.2026); PRN until 08.01.2027 (extension of 16.12.2026); age on 17.08.2026 (SIDH).
INSERT IGNORE INTO academic_intakes
  (academic_session_id, training_pattern, admission_end_date, training_start_date, training_period_end_date, expected_exam_period,
   age_cutoff_date, verification_start_date, prn_cutoff_date, no_transfer_from, source_order_reference, status)
SELECT s.id, i.pattern, '2026-10-15', '2026-08-10', i.end_date, 'June/July 2027', '2026-08-17', '2026-09-10', '2027-01-08', '2026-09-23',
  'DGT-MIS011/1/2026-O/o DIR (TC) [77713] dated 08.05.2026, 09.10.2026 and 16.12.2026', 'ACTIVE'
FROM academic_sessions s
JOIN (SELECT 'REGULAR' AS pattern, '2027-05-29' AS end_date UNION ALL SELECT 'BATCH_I', '2026-12-19') i
WHERE s.session_year = 2026;

INSERT IGNORE INTO academic_intakes
  (academic_session_id, training_pattern, admission_end_date, training_start_date, training_period_end_date, expected_exam_period,
   age_cutoff_date, verification_start_date, prn_cutoff_date, source_order_reference, status)
SELECT id, 'BATCH_II', '2027-01-18', '2027-01-25', '2027-05-29', 'June/July 2027', '2027-01-25', '2027-02-01', '2027-03-02',
  'DGT-MIS011/1/2026-O/o DIR (TC) [77713] dated 08.05.2026', 'PLANNED'
FROM academic_sessions WHERE session_year = 2026;

-- AITT July 2026 (schedule Rev 2.0 and guidelines) and the Leftover/Supplementary Examination 2026 (Revision 2.0 of 18.12.2026).
-- The order of the supplementary exam names no CBT fee, so the amount is left empty.
INSERT IGNORE INTO exam_cycles
  (code, name, cycle_type, training_pattern, eligibility_entry_start, eligibility_entry_end, exam_start_date, exam_end_date,
   min_attendance_pct, min_makeup_attendance_pct, min_fa_pct, cbt_fee_per_trainee, source_order_reference)
VALUES
  ('AITT-2026-07-MAINS', 'AITT July 2026 (Mains)', 'MAINS', 'ALL', '2026-05-20', '2026-06-18', '2026-07-06', '2026-08-03',
   80.00, 50.00, 60.00, 213.00, 'MSDE-18011/08/CTS/CTS/Dec-21/2021-TTC, schedule Rev 2.0 and guidelines, 2026'),
  ('AITT-2026-12-SUPP', 'AITT Supplementary, December 2026 - January 2027', 'SUPPLEMENTARY', 'ALL', '2026-12-03', '2026-12-19', '2026-12-28', '2027-01-08',
   80.00, 50.00, 60.00, NULL, 'DGT-18011/4/2023-O/o DIR (TT), 02.12.2026, Revision 2.0 of 18.12.2026');
