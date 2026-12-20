-- 0001: a district must belong to the state named on the same row. Written for MySQL 8.
-- Before applying, find rows that break the rule and correct them:
--   SELECT 'institutes' t, i.id FROM institutes i JOIN districts d ON d.id = i.district_id WHERE d.state_id <> i.state_id
--   UNION ALL SELECT 'organizations', o.id FROM organizations o JOIN districts d ON d.id = o.district_id WHERE d.state_id <> o.state_id OR o.state_id IS NULL
--   UNION ALL SELECT 'students', s.id FROM students s JOIN districts d ON d.id = s.district_id WHERE d.state_id <> s.state_id
--   UNION ALL SELECT 'dst_mous', m.id FROM dst_mous m JOIN districts d ON d.id = m.industry_district_id WHERE d.state_id <> m.industry_state_id;

ALTER TABLE districts ADD UNIQUE KEY uq_district_state (state_id, id);

ALTER TABLE organizations DROP FOREIGN KEY fk_org_district, DROP INDEX fk_org_district;  -- MySQL keeps the FK's index under the same name
ALTER TABLE organizations
  ADD CONSTRAINT fk_org_district FOREIGN KEY (state_id, district_id) REFERENCES districts(state_id, id),
  ADD CONSTRAINT chk_org_district_state CHECK (district_id IS NULL OR state_id IS NOT NULL);

ALTER TABLE institutes DROP FOREIGN KEY fk_inst_district, DROP INDEX fk_inst_district;  -- MySQL keeps the FK's index under the same name
ALTER TABLE institutes ADD CONSTRAINT fk_inst_district FOREIGN KEY (state_id, district_id) REFERENCES districts(state_id, id);

ALTER TABLE students DROP FOREIGN KEY fk_student_district, DROP INDEX fk_student_district;  -- MySQL keeps the FK's index under the same name
ALTER TABLE students ADD CONSTRAINT fk_student_district FOREIGN KEY (state_id, district_id) REFERENCES districts(state_id, id);

ALTER TABLE dst_mous DROP FOREIGN KEY fk_dst_district, DROP INDEX fk_dst_district;  -- MySQL keeps the FK's index under the same name
ALTER TABLE dst_mous ADD CONSTRAINT fk_dst_district FOREIGN KEY (industry_state_id, industry_district_id) REFERENCES districts(state_id, id);

INSERT INTO schema_migrations (name, applied_at) VALUES ('0001_district_belongs_to_state', UTC_TIMESTAMP());
