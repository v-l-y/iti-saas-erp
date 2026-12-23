-- 0008: DGT, closing date of admission for session 2026-27 (09.10.2026): no change of ITI or trade for admissions of the
-- extended period. The platform team enters the first day of that period on the intake.
-- The PRN of a trainee moves on with a transfer, so it is unique only outside the enrollment that was left.
-- Runs on MySQL 8 and MariaDB 10.4+.

ALTER TABLE academic_intakes
  ADD COLUMN no_transfer_from DATE NULL AFTER prn_cutoff_date;

ALTER TABLE enrollments
  ADD COLUMN current_prn VARCHAR(30) GENERATED ALWAYS AS (CASE WHEN status <> 'TRANSFERRED_OUT' THEN prn END) STORED AFTER live_student_id,
  DROP INDEX uq_enrollment_prn,
  ADD UNIQUE KEY uq_enrollment_prn (current_prn);

INSERT INTO schema_migrations (name, applied_at) VALUES ('0008_transfer_rules', UTC_TIMESTAMP());
