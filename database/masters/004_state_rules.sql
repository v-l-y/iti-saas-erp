-- Admission rules of the States and UTs, only as read in an official source (23.12.2026). Safe to run again: it adds what
-- is missing and never changes a row, so what the platform team enters under Platform masters > States stays.
-- Bihar is in database/seeds/002. A State without a row here has no rule in the software: nothing is refused for it, and
-- the percentages of its prospectus are entered under Platform masters. Nothing was copied from Bihar.

-- Seat categories. SIDH knows General, OBC, SC and ST, and EWS as a yes/no; every State starts with these five. States whose
-- own list was read get that list.
INSERT IGNORE INTO reservation_categories (state_id, code, name, sidh_category)
SELECT s.id, c.code, c.name, c.sidh FROM states s JOIN (
  SELECT 1 AS n, 'UR' AS code, 'Unreserved' AS name, 'GENERAL' AS sidh
  UNION ALL SELECT 2, 'EWS', 'Economically Weaker Section', 'GENERAL'
  UNION ALL SELECT 3, 'SC', 'Scheduled Caste', 'SC'
  UNION ALL SELECT 4, 'ST', 'Scheduled Tribe', 'ST'
  UNION ALL SELECT 5, 'OBC', 'Other Backward Class', 'OBC'
) c WHERE s.code <> 'BR' AND NOT (s.code IN ('OD', 'TS') AND c.code = 'OBC')
ORDER BY s.name, c.n;

INSERT IGNORE INTO reservation_categories (state_id, code, name, sidh_category)
SELECT s.id, c.code, c.name, 'OBC' FROM states s JOIN (
  SELECT 'TS' AS state, 'BC-A' AS code, 'Backward Class A' AS name
  UNION ALL SELECT 'TS', 'BC-B', 'Backward Class B' UNION ALL SELECT 'TS', 'BC-C', 'Backward Class C'
  UNION ALL SELECT 'TS', 'BC-D', 'Backward Class D' UNION ALL SELECT 'TS', 'BC-E', 'Backward Class E'
  UNION ALL SELECT 'OD', 'SEBC', 'Socially and Educationally Backward Class'
) c ON c.state = s.code;

-- Quotas across all categories
INSERT IGNORE INTO horizontal_quotas (state_id, code, name, is_disability)
SELECT s.id, q.code, q.name, q.pwd FROM states s JOIN (
  SELECT 'DL' AS state, 'WOMEN' AS code, 'Women (co-educational ITIs)' AS name, FALSE AS pwd
  UNION ALL SELECT 'DL', 'PWD', 'Persons with disabilities', TRUE
  UNION ALL SELECT 'DL', 'DEFENCE', 'Defence personnel', FALSE
  UNION ALL SELECT 'DL', 'POLICE', 'Wards of Delhi Police and GNCT employees', FALSE
  UNION ALL SELECT 'DL', 'NCC', 'NCC cadets', FALSE
  UNION ALL SELECT 'DL', 'STAFF', 'Staff wards', FALSE
  UNION ALL SELECT 'TS', 'WOMEN', 'Women (co-educational ITIs)', FALSE
  UNION ALL SELECT 'TS', 'PWD', 'Persons with disabilities', TRUE
  UNION ALL SELECT 'TS', 'ESM', 'Ex-servicemen', FALSE
  UNION ALL SELECT 'OD', 'WOMEN', 'Women', FALSE
  UNION ALL SELECT 'OD', 'PWD', 'Persons with disabilities', TRUE
  UNION ALL SELECT 'OD', 'DEFENCE', 'Wards of defence personnel / ex-servicemen', FALSE
  UNION ALL SELECT 'OD', 'GREEN', 'Green Passage (orphans)', FALSE
) q ON q.state = s.code;

-- Delhi, session 2026-27: SC 15, ST 7.5, OBC 27, EWS 10. The rest (40.5) is unreserved: a subtraction, not printed there.
INSERT INTO state_reservation_rules (state_id, admission_year, reservation_category_id, horizontal_quota_id, percentage, source_reference)
SELECT s.id, 2026, x.category_id, x.quota_id, x.pct, 'Delhi DTTE, online admission 2026 (ITI Jaffarpur, 05.06.2026)'
FROM states s
JOIN (
  SELECT c.state_id, c.id AS category_id, NULL AS quota_id, p.pct FROM reservation_categories c
  JOIN (SELECT 'SC' AS code, 15.00 AS pct UNION ALL SELECT 'ST', 7.50 UNION ALL SELECT 'OBC', 27.00 UNION ALL SELECT 'EWS', 10.00
        UNION ALL SELECT 'UR', 40.50) p ON p.code = c.code
  UNION ALL
  SELECT q.state_id, NULL, q.id, p.pct FROM horizontal_quotas q
  JOIN (SELECT 'WOMEN' AS code, 30.00 AS pct UNION ALL SELECT 'PWD', 4.00 UNION ALL SELECT 'DEFENCE', 5.00
        UNION ALL SELECT 'POLICE', 2.50 UNION ALL SELECT 'NCC', 1.00 UNION ALL SELECT 'STAFF', 1.00) p ON p.code = q.code
) x ON x.state_id = s.id
LEFT JOIN (SELECT DISTINCT state_id FROM state_reservation_rules WHERE admission_year = 2026) have ON have.state_id = s.id
WHERE s.code = 'DL' AND have.state_id IS NULL;

-- How each State admits
INSERT IGNORE INTO state_admission_policies
  (state_id, authority_name, portal_url, domicile_rule, medical_rule, dst_min_age_years, caution_money_rule, notes, source_reference)
SELECT s.id, p.authority, p.portal, p.domicile, p.medical, p.dst_age, p.caution, p.notes, p.source
FROM states s JOIN (
  SELECT 'DL' AS code, 'Directorate of Training and Technical Education, Delhi' AS authority, 'https://itidelhi.admissions.nic.in' AS portal,
    'NOT_REQUIRED' AS domicile, 'GOVT_ITI' AS medical, 18 AS dst_age, 'AFTER_COMPLETION' AS caution,
    'Seats: 90% for candidates who passed the qualifying examination from schools in Delhi, 9% from other States, 1% for wards of J&K migrants. Caution money is claimed within 3 years.' AS notes,
    'Delhi DTTE, online admission 2026 and fee structure 2026-27, https://itijaffarpur.delhi.gov.in/sites/default/files/inline-files/202606052129558876.pdf' AS source
  UNION ALL SELECT 'GA', 'Directorate of Skill Development and Entrepreneurship, Goa', 'https://dsde.goa.gov.in',
    'CERTIFICATE', 'GOVT_ITI', NULL, 'NOT_SET',
    'Residence certificate for at least 10 years in Goa, or school leaving certificates; the prospectus lists exemptions. Reservation percentages could not be read in the file: enter them from the prospectus.',
    'Goa DSDE, ITI Prospectus 2026-27, https://dsde.goa.gov.in/wp-content/uploads/2026/06/iti-prospectus-26-27-compressed.pdf'
  UNION ALL SELECT 'TS', 'Commissioner, Employment and Training, Telangana', 'https://iti.telangana.gov.in',
    'NOT_SET', 'NOT_SET', NULL, 'NOT_SET',
    'Prospectus of 2024 (confirm for the present year): 95% of the seats for local candidates, 5% open; SC 15, ST 10, BC-A 7, BC-B 10, BC-C 1, BC-D 7, BC-E 4, EWS 10 subject to approval; women 33.33, PwD 4, ex-servicemen 2.',
    'Telangana ITI Prospectus 2024, https://iti.telangana.gov.in/pdf2024/Prospectus-2024.pdf'
  UNION ALL SELECT 'OD', 'Directorate of Technical Education and Training, Odisha (SAMS)', 'https://skill.samsodisha.gov.in',
    'NOT_SET', 'NOT_SET', NULL, 'NOT_SET',
    'Prospectus of 2024-25: SC 16, ST 23, EWS 10 over and above; women 30, PwD 5, wards of defence personnel 2, Green Passage 1. Odisha changed its percentages for technical courses in 2026: confirm the ones for ITIs.',
    'Odisha ITI Common Prospectus 2024, https://skill.samsodisha.gov.in/CP/ITICP_2024.pdf'
  UNION ALL SELECT 'WB', 'Directorate of Vocational Education and Training, West Bengal', 'https://admission-tetsd.wb.gov.in',
    'NOT_SET', 'NOT_SET', NULL, 'NOT_SET', 'Admission by merit through the Common Admission Portal.',
    'DVET West Bengal, notice of 12.06.2026, https://dvet.wb.gov.in/notice/notice_download/36a16a2505369e0c922b6ea7a23a56d2'
) p ON p.code = s.code;

-- Goa: minimum age 16 for Drone Technician (DGT: 15)
INSERT IGNORE INTO state_trade_eligibility (state_id, cts_trade_id, min_age_years, source_reference)
SELECT s.id, t.id, 16, 'Goa DSDE, ITI Prospectus 2026-27'
FROM states s JOIN cts_trades t ON t.dgt_trade_code = 'DGT/2019' WHERE s.code = 'GA';
