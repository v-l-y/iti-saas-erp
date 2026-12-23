-- 0009: two-step sign-in with an authenticator app, and audit rows that can only name an institute of the same organization.
-- The last statement stops if an old audit row names a wrong institute. Find such rows before you run it:
--   SELECT a.id FROM audit_logs a LEFT JOIN institutes i ON i.id = a.institute_id AND i.organization_id = a.organization_id
--   WHERE a.institute_id IS NOT NULL AND a.organization_id IS NOT NULL AND i.id IS NULL;
-- Runs on MySQL 8 and MariaDB 10.4+.

ALTER TABLE users
  ADD COLUMN mfa_enabled_at DATETIME NULL AFTER mfa_secret_enc,
  ADD COLUMN mfa_last_step BIGINT UNSIGNED NULL AFTER mfa_enabled_at;

ALTER TABLE audit_logs
  ADD CONSTRAINT fk_audit_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id);

INSERT INTO schema_migrations (name, applied_at) VALUES ('0009_two_step_sign_in', UTC_TIMESTAMP());
