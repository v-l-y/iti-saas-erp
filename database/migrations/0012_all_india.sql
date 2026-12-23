-- 0012: ITIs of every State and UT. Admission rules of a State are data (state_admission_policies) and no longer fixed for
-- Bihar in the API; districts carry their LGD code; counselling rounds and seat pools of other States.
-- Bihar keeps its present rules through the row added here. Afterwards run `npm run db:masters`: it adds the districts
-- of all States and the State rules that were read in an official source.
-- Runs on MySQL 8 and MariaDB 10.4+.

ALTER TABLE districts
  ADD COLUMN lgd_code SMALLINT UNSIGNED NULL AFTER name,
  ADD UNIQUE KEY uq_district_lgd (lgd_code);

ALTER TABLE horizontal_quotas ADD COLUMN is_disability BOOLEAN NOT NULL DEFAULT FALSE AFTER name;
UPDATE horizontal_quotas SET is_disability = TRUE WHERE code = 'DQ';

CREATE TABLE state_admission_policies (
  state_id             SMALLINT UNSIGNED PRIMARY KEY,
  authority_name       VARCHAR(200) NULL,                 -- who runs the admission (BCECEB, DTTE Delhi ...)
  portal_url           VARCHAR(255) NULL,
  counselling_name     VARCHAR(60) NULL,                  -- name of the State's counselling, e.g. ITICAT
  domicile_rule        ENUM('NOT_SET','NOT_REQUIRED','CERTIFICATE','COUNSELLING_SEATS') NOT NULL DEFAULT 'NOT_SET',
  medical_rule         ENUM('NOT_SET','NOT_REQUIRED','GOVT_ITI','ALL_ITI') NOT NULL DEFAULT 'NOT_SET',
  dst_min_age_years    TINYINT UNSIGNED NULL,             -- minimum age in DST units, where the State sets one
  caution_money_rule   ENUM('NOT_SET','ON_LEAVING','AFTER_COMPLETION') NOT NULL DEFAULT 'NOT_SET',  -- government ITIs
  notes                VARCHAR(1000) NULL,
  source_reference     VARCHAR(500) NOT NULL,
  updated_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_sap_state FOREIGN KEY (state_id) REFERENCES states(id),
  CONSTRAINT chk_sap_age  CHECK (dst_min_age_years IS NULL OR dst_min_age_years BETWEEN 14 AND 40)
);

INSERT INTO state_admission_policies
  (state_id, authority_name, portal_url, counselling_name, domicile_rule, medical_rule, caution_money_rule, source_reference)
SELECT id, 'BCECEB (government ITIs); Directorate of Training, Bihar (private ITIs)', 'https://bceceboard.bihar.gov.in', 'ITICAT',
       'COUNSELLING_SEATS', 'GOVT_ITI', 'NOT_SET', 'BCECEB ITICAT-2026 prospectus, section 5; DET Bihar, About DET'
FROM states WHERE code = 'BR';

ALTER TABLE admissions DROP CONSTRAINT chk_adm_counselling;
ALTER TABLE admissions
  MODIFY seat_pool ENUM('DISTRICT','OPEN','DIRECT','MANAGEMENT','NOT_APPLICABLE','STATE','OTHER_STATE') NOT NULL DEFAULT 'NOT_APPLICABLE',
  MODIFY counselling_round ENUM('ONLINE','MOP_UP','SPOT','NOT_APPLICABLE','ROUND_1','ROUND_2','ROUND_3','ROUND_4','ROUND_5','ROUND_6') NOT NULL DEFAULT 'NOT_APPLICABLE';
ALTER TABLE admissions ADD CONSTRAINT chk_adm_counselling
  CHECK ((admission_mode NOT IN ('ITICAT','COUNSELLING') OR counselling_round <> 'NOT_APPLICABLE')
         AND (admission_mode <> 'ITICAT' OR seat_pool IN ('DISTRICT','OPEN')));

INSERT INTO schema_migrations (name, applied_at) VALUES ('0012_all_india', UTC_TIMESTAMP());
