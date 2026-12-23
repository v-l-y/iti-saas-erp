-- 0003: a rejected or cancelled admission no longer blocks its ITICAT roll number or state registration
-- number, and ITICAT roll numbers are compared within one year. Runs on MySQL 8 and MariaDB 10.4+.
-- The new rules are looser than the old ones, so no existing row can break them.

ALTER TABLE admissions
  ADD COLUMN live_iticat_roll VARCHAR(40) GENERATED ALWAYS AS
    (CASE WHEN status NOT IN ('REJECTED','CANCELLED') THEN iticat_roll_number END) STORED,
  ADD COLUMN application_year SMALLINT UNSIGNED GENERATED ALWAYS AS (YEAR(application_date)) STORED,
  ADD COLUMN live_state_reg_number VARCHAR(40) GENERATED ALWAYS AS
    (CASE WHEN status NOT IN ('REJECTED','CANCELLED') THEN state_reg_number END) STORED;

ALTER TABLE admissions
  DROP INDEX uq_iticat_roll,
  DROP INDEX uq_state_reg_number,
  ADD UNIQUE KEY uq_iticat_roll (institute_id, application_year, live_iticat_roll),
  ADD UNIQUE KEY uq_state_reg_number (live_state_reg_number);

INSERT INTO schema_migrations (name, applied_at) VALUES ('0003_reuse_cancelled_admission_numbers', UTC_TIMESTAMP());
