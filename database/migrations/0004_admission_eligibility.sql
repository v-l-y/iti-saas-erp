-- 0004: subjects in class 10 (many CTS trades need Science and Mathematics). The API needs these columns:
-- apply this file before starting the new version. Runs on MySQL 8 and MariaDB. No existing row can break it.

ALTER TABLE cts_trades
  ADD COLUMN tenth_subject_rule ENUM('ANY','SCIENCE_MATHS','SCIENCE_MATHS_OR_VOCATIONAL') NOT NULL DEFAULT 'ANY' AFTER min_qualification;

ALTER TABLE students
  ADD COLUMN tenth_subjects ENUM('SCIENCE_MATHS','VOCATIONAL','OTHER') NULL AFTER sidh_highest_qualification;

-- Trades already entered, by the name printed in the DGT trade list (https://dgt.gov.in/en/cts-details, read
-- 23.12.2026, rows 1-140). Trades with another name or added later: set the rule under Platform masters.
UPDATE cts_trades SET tenth_subject_rule = 'SCIENCE_MATHS_OR_VOCATIONAL' WHERE name IN (
  'Drone Pilot (Junior)', 'Mechanic Agricultural Machinery', 'Mechanic Diesel', 'Mechanic Motor Vehicle', 'Mechanic Tractor',
  'Pump Operator Cum Mechanic', 'Additive Manufacturing Technician (3D Printing)', 'Marine Engine Fitter', 'Marine Fitter',
  'Mechanic Machine Tool Maintenance', 'Operator Advanced Machine Tool', 'Architectural Draughtsman',
  'Central Aircondition Plant Mechanic', 'Draughtsman Mechanical', 'Fitter', 'Machinist', 'Machinist Grinder',
  'Tool & Die Maker (Dies & Moulds)', 'Tool & Die Maker (Press Tools, Jigs & Fixtures)', 'Turner',
  'Attendant Operator (Chemical Plant)', 'Instrument Mechanic (Chemical Plant)', 'Laboratory Assistant (Chemical Plant)',
  'Maintenance Mechanic (Chemical Plant)', 'Plastic Processing Operator', 'Civil Engineering Assistant', 'Draughtsman (Civil)',
  'Interior Design & Decoration', 'Electronics Mechanic', 'Electroplater', 'Instrument Mechanic',
  'Mechanic Consumer Electronic Appliances', 'Refrigeration and Air Conditioning Technician', 'IoT Technician (Smart Agriculture)',
  'IoT Technician (Smart City)', 'IoT Technician (Smart Healthcare)', 'Technician Power Electronic Systems',
  'Technician Medical Electronics', 'Computer Hardware & Network Maintenance', 'Mechanic Mining Machinery', 'Rubber Technician',
  'Vessel Navigator', 'Spinning Technician', 'Textile Mechatronics', 'Textile Wet Processing Technician',
  'Aeronautical Structure and Equipment Fitter', 'Technician Mechatronics', 'In Plant Logistics Assistant',
  'Mechanic Lens/Prism Grinding', 'Fruits and Vegetables Processing', 'Refractory Technician', 'Electrician',
  'Stone Mining Machine Operator');
UPDATE cts_trades SET tenth_subject_rule = 'SCIENCE_MATHS'
  WHERE name IN ('Mechanic Two & Three Wheeler', 'Electrician – Power Distribution', 'Electrician - Power Distribution');

INSERT INTO schema_migrations (name, applied_at) VALUES ('0004_admission_eligibility', UTC_TIMESTAMP());
