-- 0007: automatic messages of an institute (fee reminders to trainees, compliance digest to the staff in charge),
-- all switched off until the institute turns them on, and the record a queued message is about.
-- Runs on MySQL 8 and MariaDB 10.4+.

CREATE TABLE institute_notification_rules (
  organization_id  BIGINT UNSIGNED NOT NULL,
  institute_id     BIGINT UNSIGNED NOT NULL,
  rule_code        ENUM('FEE_DUE','COMPLIANCE_DIGEST') NOT NULL,
  is_enabled       BOOLEAN NOT NULL DEFAULT FALSE,
  channel          ENUM('EMAIL','SMS','WHATSAPP') NOT NULL,
  language         ENUM('en','hi') NOT NULL DEFAULT 'hi',
  every_days       TINYINT UNSIGNED NOT NULL,             -- the same person is not reminded again earlier
  last_run_on      DATE NULL,                             -- the worker looks once a day
  updated_by       BIGINT UNSIGNED NOT NULL,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (institute_id, rule_code),
  CONSTRAINT fk_nr_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_nr_by   FOREIGN KEY (updated_by) REFERENCES users(id),
  CONSTRAINT chk_nr_days CHECK (every_days BETWEEN 7 AND 90)
);

ALTER TABLE notification_outbox
  ADD COLUMN reference_id BIGINT UNSIGNED NULL AFTER template_code,
  ADD KEY idx_outbox_reference (institute_id, template_code, reference_id, created_at);

INSERT INTO schema_migrations (name, applied_at) VALUES ('0007_notification_rules', UTC_TIMESTAMP());
