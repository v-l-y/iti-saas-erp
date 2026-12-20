-- 0002: fixes from the external code review (December 2026). Written for MySQL 8.
-- Before applying, check for rows that would break the new rules:
--   SELECT id FROM trade_subjects ts WHERE effective_from_session_id IS NOT NULL
--     AND NOT EXISTS (SELECT 1 FROM academic_sessions s WHERE s.id = ts.effective_from_session_id);
--   SELECT id FROM trade_units WHERE sanctioned_seats NOT BETWEEN 1 AND 60;
--   SELECT state_id, admission_year, reservation_category_id, horizontal_quota_id, COUNT(*)
--     FROM state_reservation_rules GROUP BY 1, 2, 3, 4 HAVING COUNT(*) > 1;

ALTER TABLE trade_subjects
  ADD CONSTRAINT fk_subject_session FOREIGN KEY (effective_from_session_id) REFERENCES academic_sessions(id);

ALTER TABLE trade_units
  ADD CONSTRAINT chk_tu_seats CHECK (sanctioned_seats BETWEEN 1 AND 60);

ALTER TABLE state_reservation_rules
  ADD COLUMN scope_category_id SMALLINT UNSIGNED GENERATED ALWAYS AS (COALESCE(reservation_category_id, 0)) STORED,
  ADD COLUMN scope_quota_id SMALLINT UNSIGNED GENERATED ALWAYS AS (COALESCE(horizontal_quota_id, 0)) STORED,
  ADD UNIQUE KEY uq_reservation_rule (state_id, admission_year, scope_category_id, scope_quota_id);

-- Normative fee rows used to be inserted by schema.sql; seeds/004 now carries them. Nothing to change
-- in an existing database (the rows are already there).

INSERT INTO schema_migrations (name, applied_at) VALUES ('0002_review_fixes', UTC_TIMESTAMP());
