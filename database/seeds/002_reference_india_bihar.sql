-- Reference data a fresh install needs. Safe to re-run (upserts / INSERT IGNORE).
-- States and UTs with GST state codes; Bihar's 38 districts; Bihar ITI reservation for 2026 and admission rules.
-- The districts and rules of the other States are in database/masters/003 and 004.

INSERT INTO states (code, name, gst_state_code) VALUES
  ('AP','Andhra Pradesh','37'), ('AR','Arunachal Pradesh','12'), ('AS','Assam','18'), ('BR','Bihar','10'),
  ('CG','Chhattisgarh','22'), ('GA','Goa','30'), ('GJ','Gujarat','24'), ('HR','Haryana','06'),
  ('HP','Himachal Pradesh','02'), ('JH','Jharkhand','20'), ('KA','Karnataka','29'), ('KL','Kerala','32'),
  ('MP','Madhya Pradesh','23'), ('MH','Maharashtra','27'), ('MN','Manipur','14'), ('ML','Meghalaya','17'),
  ('MZ','Mizoram','15'), ('NL','Nagaland','13'), ('OD','Odisha','21'), ('PB','Punjab','03'),
  ('RJ','Rajasthan','08'), ('SK','Sikkim','11'), ('TN','Tamil Nadu','33'), ('TS','Telangana','36'),
  ('TR','Tripura','16'), ('UP','Uttar Pradesh','09'), ('UK','Uttarakhand','05'), ('WB','West Bengal','19'),
  ('AN','Andaman and Nicobar Islands','35'), ('CH','Chandigarh','04'),
  ('DN','Dadra and Nagar Haveli and Daman and Diu','26'), ('DL','Delhi','07'), ('JK','Jammu and Kashmir','01'),
  ('LA','Ladakh','38'), ('LD','Lakshadweep','31'), ('PY','Puducherry','34')
ON DUPLICATE KEY UPDATE name = VALUES(name), gst_state_code = VALUES(gst_state_code);

INSERT IGNORE INTO districts (state_id, name)
SELECT s.id, d.name FROM states s JOIN (
  SELECT 'Araria' AS name UNION ALL SELECT 'Arwal' UNION ALL SELECT 'Aurangabad' UNION ALL SELECT 'Banka'
  UNION ALL SELECT 'Begusarai' UNION ALL SELECT 'Bhagalpur' UNION ALL SELECT 'Bhojpur' UNION ALL SELECT 'Buxar'
  UNION ALL SELECT 'Darbhanga' UNION ALL SELECT 'East Champaran' UNION ALL SELECT 'Gaya' UNION ALL SELECT 'Gopalganj'
  UNION ALL SELECT 'Jamui' UNION ALL SELECT 'Jehanabad' UNION ALL SELECT 'Kaimur' UNION ALL SELECT 'Katihar'
  UNION ALL SELECT 'Khagaria' UNION ALL SELECT 'Kishanganj' UNION ALL SELECT 'Lakhisarai' UNION ALL SELECT 'Madhepura'
  UNION ALL SELECT 'Madhubani' UNION ALL SELECT 'Munger' UNION ALL SELECT 'Muzaffarpur' UNION ALL SELECT 'Nalanda'
  UNION ALL SELECT 'Nawada' UNION ALL SELECT 'Patna' UNION ALL SELECT 'Purnia' UNION ALL SELECT 'Rohtas'
  UNION ALL SELECT 'Saharsa' UNION ALL SELECT 'Samastipur' UNION ALL SELECT 'Saran' UNION ALL SELECT 'Sheikhpura'
  UNION ALL SELECT 'Sheohar' UNION ALL SELECT 'Sitamarhi' UNION ALL SELECT 'Siwan' UNION ALL SELECT 'Supaul'
  UNION ALL SELECT 'Vaishali' UNION ALL SELECT 'West Champaran'
) d WHERE s.code = 'BR';

-- Bihar ITI seat categories (ITICAT-2026 prospectus, section 5). These seven slabs add up to 100%.
-- RCG (3%) is a separate slab in that split; its SIDH mapping is provisional (see docs/OPEN_QUESTIONS.md #7):
-- on the student record always use the candidate's own caste category.
INSERT INTO reservation_categories (state_id, code, name, sidh_category)
SELECT s.id, c.code, c.name, c.sidh FROM states s JOIN (
  SELECT 'UR' AS code, 'Unreserved' AS name, 'GENERAL' AS sidh
  UNION ALL SELECT 'EWS', 'Economically Weaker Section', 'GENERAL'
  UNION ALL SELECT 'SC',  'Scheduled Caste', 'SC'
  UNION ALL SELECT 'ST',  'Scheduled Tribe', 'ST'
  UNION ALL SELECT 'EBC', 'Extremely Backward Class', 'OBC'
  UNION ALL SELECT 'BC',  'Backward Class', 'OBC'
  UNION ALL SELECT 'RCG', 'Reserved Category Girls', 'OBC'
) c WHERE s.code = 'BR'
ON DUPLICATE KEY UPDATE name = VALUES(name), sidh_category = VALUES(sidh_category);

-- Horizontal quotas named in the prospectus (percentage known only for ex-servicemen).
INSERT INTO horizontal_quotas (state_id, code, name, is_disability)
SELECT s.id, q.code, q.name, q.code = 'DQ' FROM states s JOIN (
  SELECT 'SMQ' AS code, 'Ex-servicemen' AS name
  UNION ALL SELECT 'DQ',  'Disabled'
  UNION ALL SELECT 'LDQ', 'Land donor'
) q WHERE s.code = 'BR'
ON DUPLICATE KEY UPDATE name = VALUES(name);

DELETE r FROM state_reservation_rules r JOIN states s ON s.id = r.state_id
WHERE s.code = 'BR' AND r.admission_year = 2026;

INSERT INTO state_reservation_rules (state_id, admission_year, reservation_category_id, horizontal_quota_id, percentage, source_reference)
SELECT s.id, 2026, rc.id, NULL, p.pct, 'BCECEB ITICAT-2026 prospectus, section 5'
FROM states s
JOIN reservation_categories rc ON rc.state_id = s.id
JOIN (SELECT 'SC' AS code, 16.00 AS pct UNION ALL SELECT 'ST', 1.00 UNION ALL SELECT 'EBC', 18.00
      UNION ALL SELECT 'BC', 12.00 UNION ALL SELECT 'RCG', 3.00 UNION ALL SELECT 'EWS', 10.00
      UNION ALL SELECT 'UR', 40.00) p ON p.code = rc.code
WHERE s.code = 'BR';

INSERT INTO state_reservation_rules (state_id, admission_year, reservation_category_id, horizontal_quota_id, percentage, source_reference)
SELECT s.id, 2026, NULL, hq.id, 5.00, 'BCECEB ITICAT-2026 prospectus, section 6.1'
FROM states s JOIN horizontal_quotas hq ON hq.state_id = s.id AND hq.code = 'SMQ'
WHERE s.code = 'BR';

-- How Bihar admits. Other States: database/masters/004_state_rules.sql.
INSERT IGNORE INTO state_admission_policies
  (state_id, authority_name, portal_url, counselling_name, domicile_rule, medical_rule, caution_money_rule, source_reference)
SELECT id, 'BCECEB (government ITIs); Directorate of Training, Bihar (private ITIs)', 'https://bceceboard.bihar.gov.in', 'ITICAT',
       'COUNSELLING_SEATS', 'GOVT_ITI', 'NOT_SET', 'BCECEB ITICAT-2026 prospectus, section 5; DET Bihar, About DET'
FROM states WHERE code = 'BR';
