-- 0005: a cancelled certificate no longer blocks its number, so a duplicate copy with the same number can be
-- recorded. Runs on MySQL 8 and MariaDB 10.4+. The new rule is looser, so no existing row can break it.

ALTER TABLE student_certificates
  ADD COLUMN live_certificate_number VARCHAR(80) GENERATED ALWAYS AS
    (CASE WHEN status <> 'CANCELLED' THEN certificate_number END) STORED;

ALTER TABLE student_certificates
  ADD UNIQUE KEY uq_cert_live_number (issuing_authority_id, certificate_type, live_certificate_number),
  DROP INDEX uq_cert_number;

INSERT INTO schema_migrations (name, applied_at) VALUES ('0005_reuse_cancelled_certificate_numbers', UTC_TIMESTAMP());
