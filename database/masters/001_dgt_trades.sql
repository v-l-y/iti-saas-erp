-- Official masters of DGT: CTS trades, their exam subjects, and what Bihar changes.
-- Applied by `npm run db:setup` and `npm run db:masters`. Safe to re-run: a row that exists is never changed,
-- so the edits of the platform team stay.
--
-- Trades: DGT's list https://dgt.gov.in/en/cts-details, read on 23.12.2026 (name, sector, type, qualification,
-- batch size, NSQF level, duration), with the trade code, minimum age and CTS version from the syllabus linked there.
-- * A code that does not start with DGT/ is ours: the syllabus of that trade shows none. Put the real one in under
--   Masters when DGT gives it.
-- * Left out, because the list calls them "Divyang" and not Engineering or Non Engineering, which decides the fee limit:
--   Cutting & Sewing; Mechanic Auto Electrical and Electronics; Metal Cutting Attendant; COPA (visually impaired);
--   Desktop Publishing Operator (visually impaired). Add them under Masters if an ITI has one.
-- * What a trade asks of class 12 (Science and Mathematics) is not checked by the software: see the DGT list.

INSERT IGNORE INTO cts_trades
  (dgt_trade_code, name, sector, trade_type, duration_months, min_qualification, tenth_subject_rule, min_age_years, curriculum_version, nsqf_level, seats_per_unit)
VALUES
  ('DGT/2010', 'Drone Pilot (Junior)', 'Aerospace & Aviation', 'NON_ENGINEERING', 6, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 18, 'CTS 2.0', 3, 24),
  ('FLORICULTURE-LANDSCAPING', 'Floriculture & Landscaping', 'Agriculture', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('HORTICULTURE', 'Horticulture', 'Agriculture', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/2002', 'Soil Testing and Crop Technician', 'Agriculture', 'NON_ENGINEERING', 12, '10TH', 'SCIENCE_MATHS', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/1072', 'Computer Aided Embroidery & Designing', 'Apparel', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3, 24),
  ('DGT/1020', 'Dress Making', 'Apparel', 'NON_ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 2.0', 2.5, 20),
  ('DGT/1011', 'Sewing Technology', 'Apparel', 'NON_ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 2.0', 2.5, 20),
  ('DGT/1032', 'Driver cum Mechanic (LMV)', 'Automotive', 'NON_ENGINEERING', 6, '8TH', 'ANY', 18, 'CTS 2.0', 2, 20),
  ('DGT/1064', 'Mechanic Agricultural Machinery', 'Automotive', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS', 14, 'CTS 3.0', 4, 24),
  ('MECHANIC-AUTO-BODY-PAINTING', 'Mechanic Auto Body Painting', 'Automotive', 'ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 20),
  ('MECHANIC-AUTO-BODY-REPAIR', 'Mechanic Auto Body Repair', 'Automotive', 'ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 20),
  ('DGT/1006', 'Mechanic Diesel', 'Automotive', 'ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 3.0', 3.5, 24),
  ('DGT/1008', 'Mechanic Motor Vehicle', 'Automotive', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 3.0', 4, 24),
  ('MECHANIC-TRACTOR', 'Mechanic Tractor', 'Automotive', 'ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 3.0', 3.5, 20),
  ('MECHANIC-TWO-THREE-WHEELER', 'Mechanic Two & Three Wheeler', 'Automotive', 'ENGINEERING', 12, '10TH', 'SCIENCE_MATHS', 14, 'CTS 2.0', 3.5, 20),
  ('DGT/1044', 'Pump Operator Cum Mechanic', 'Automotive', 'ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 3.5, 20),
  ('COSMETOLOGY', 'Cosmetology', 'Beauty & Wellness', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('HAIR-SKIN-CARE', 'Hair & Skin Care', 'Beauty & Wellness', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 12),
  ('DGT/1092', 'Spa Therapy', 'Beauty & Wellness', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 3.0', 3.5, 24),
  ('DGT/1080', 'Finance Executive', 'BFSI (Banking, Finance Service & Insurance)', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/2009', 'Additive Manufacturing Technician (3D Printing)', 'Capital Goods & Manufacturing', 'ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, NULL, 3.5, 20),
  ('MARINE-ENGINE-FITTER', 'Marine Engine Fitter', 'Capital Goods & Manufacturing', 'ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 3.5, 20),
  ('DGT/1095', 'Marine Fitter', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 20),
  ('DGT/1043', 'Mechanic Machine Tool Maintenance', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 24),
  ('DGT/1075', 'Operator Advanced Machine Tool', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 16),
  ('DGT/1071', 'Architectural Draughtsman', 'Construction', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 24),
  ('DGT/1109', 'Central Air Condition Plant Mechanic', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, NULL, 4, 24),
  ('DGT/1015', 'Draughtsman Mechanical', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 20),
  ('DGT/1002', 'Fitter', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 3.0', 4, 20),
  ('DGT/1031', 'Foundryman', 'Capital Goods & Manufacturing', 'ENGINEERING', 12, '10TH', 'ANY', 14, NULL, 3.5, 24),
  ('DGT/1016', 'Machinist', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 3.0', 4, 20),
  ('DGT/1033', 'Machinist Grinder', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, NULL, 4, 20),
  ('DGT/1027', 'Sheet Metal Worker', 'Capital Goods & Manufacturing', 'ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 3.0', 2.5, 20),
  ('DGT/1052', 'Tool & Die Maker (Dies & Moulds)', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 24),
  ('DGT/1039', 'Tool & Die Maker (Press Tools, Jigs & Fixtures)', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 24),
  ('DGT/1013', 'Turner', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, NULL, 4, 20),
  ('DGT/1004', 'Welder', 'Capital Goods & Manufacturing', 'ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 3.0', 2.5, 20),
  ('DGT/1073', 'Welder (Fabrication & Fitting)', 'Capital Goods & Manufacturing', 'ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 2.0', 2.5, 20),
  ('DGT/1061', 'Welder (GMAW & GTAW)', 'Capital Goods & Manufacturing', 'ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 3.0', 2.5, 20),
  ('DGT/1085', 'Welder (Pipe)', 'Capital Goods & Manufacturing', 'ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 2.0', 2.5, 20),
  ('DGT/1123', 'Welder (Structural)', 'Capital Goods & Manufacturing', 'ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 2.0', 2.5, 20),
  ('DGT/1098', 'Welder (Welding & Inspection)', 'Capital Goods & Manufacturing', 'ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 2.0', 3, 20),
  ('DGT/1046', 'Attendant Operator (Chemical Plant)', 'Chemicals & Petrochemicals', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 24),
  ('DGT/1057', 'Instrument Mechanic (Chemical Plant)', 'Chemicals & Petrochemicals', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 20),
  ('DGT/1062', 'Laboratory Assistant (Chemical Plant)', 'Chemicals & Petrochemicals', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 20),
  ('DGT/1055', 'Maintenance Mechanic (Chemical Plant)', 'Chemicals & Petrochemicals', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 20),
  ('PLASTIC-PROCESSING-OPERATOR', 'Plastic Processing Operator', 'Chemicals & Petrochemicals', 'ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 3.5, 20),
  ('DGT/1022', 'Wood Work Technician', 'Wood & Carpentry', 'ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 3.0', 2.5, 24),
  ('DGT/1088', 'Civil Engineering Assistant', 'Construction', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 24),
  ('DGT/1112', 'Domestic Painter', 'Construction', 'ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/1007', 'Draughtsman (Civil)', 'Construction', 'ENGINEERING', 24, '10TH', 'ANY', 14, 'CTS 3.0', 4, 24),
  ('INDUSTRIAL-PAINTER', 'Industrial Painter', 'Construction', 'ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('INTERIOR-DESIGN-DECORATION', 'Interior Design & Decoration', 'Construction', 'ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/1035', 'Mason (Building Constructor)', 'Construction', 'ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 3.0', 2.5, 24),
  ('DGT/1030', 'Painter (General)', 'Construction', 'ENGINEERING', 24, '8TH', 'ANY', 14, 'CTS 2.0', 3, 20),
  ('DGT/1018', 'Surveyor', 'Construction', 'ENGINEERING', 24, '10TH', 'ANY', 14, 'CTS 2.0', 4, 24),
  ('DGT/1048', 'Early Childhood Educator', 'Education, Training & Research', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/2011', 'Electrician - Power Distribution', 'Power', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS', 14, 'CTS 2.0', 4, 20),
  ('DGT/1005', 'Electronics Mechanic', 'Electronics & Hardware', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 3.0', 4, 24),
  ('DGT/1065', 'Electroplater', 'Chemicals & Petrochemicals', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 20),
  ('DGT/1024', 'Instrument Mechanic', 'Electronics & Hardware', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 24),
  ('DGT/1066', 'Mechanic Consumer Electronic Appliances', 'Electronics & Hardware', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 3.0', 4, 24),
  ('DGT/1010', 'Refrigeration and Air Conditioning Technician', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 3.0', 4, 24),
  ('DGT/2005', 'IoT Technician (Smart Agriculture)', 'IT & ITeS', 'NON_ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 3.0', 3.5, 24),
  ('DGT/2007', 'IoT Technician (Smart City)', 'IT & ITeS', 'NON_ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 3.0', 3.5, 24),
  ('DGT/2006', 'IoT Technician (Smart Healthcare)', 'IT & ITeS', 'NON_ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 3.0', 3.5, 24),
  ('DGT/2004', 'Smartphone Technician Cum App Tester', 'Electronics & Hardware', 'NON_ENGINEERING', 6, '10TH', 'ANY', 14, 'CTS 2.0', 3, 24),
  ('DGT/1067', 'Technician Power Electronic Systems', 'Electronics & Hardware', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 24),
  ('DGT/2003', 'Solar Technician (Electrical)', 'Power', 'ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 20),
  ('BAKER-CONFECTIONER', 'Baker & Confectioner', 'Food Industry', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('DAIRYING', 'Dairying', 'Food Industry', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('AGRO-PROCESSING', 'Agro Processing', 'Food Industry', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/1056', 'Food & Beverages Service Assistant', 'Tourism & Hospitality', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 20),
  ('DGT/1069', 'Food Beverage', 'Food Industry', 'NON_ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/1041', 'Fruits and Vegetables Processing', 'Food Industry', 'NON_ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 3.5, 24),
  ('MILK-MILK-PRODUCT-TECHNICIAN', 'Milk & Milk Product Technician', 'Food Industry', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('MARKETING-EXECUTIVE', 'Marketing Executive', 'Office Administration & Facility Management', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/1108', 'Bamboo Works', 'Handicrafts & Carpets', 'NON_ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 3.0', 2.5, 24),
  ('DGT/1059', 'Radiology Technician', 'Healthcare', 'NON_ENGINEERING', 24, '10TH', 'ANY', 14, 'CTS 2.0', 5, 20),
  ('DGT/1047', 'Dental Laboratory Equipment Technician', 'Healthcare', 'NON_ENGINEERING', 24, '10TH', 'ANY', 14, 'CTS 3.0', 4, 24),
  ('DGT/1012', 'Health Sanitary Inspector', 'Healthcare', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 3.0', 3.5, 24),
  ('DGT/3324', 'Physiotherapy Technician', 'Healthcare', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('GERIATRIC-CARE', 'Geriatric (Old Age) Care', 'Healthcare', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, NULL, 3.5, 24),
  ('DGT/1070', 'Technician Medical Electronics', 'Electronics & Hardware', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 3.0', 4, 24),
  ('DGT/1117', 'Refractory Technician', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 24),
  ('DGT/1019', 'Information & Communication Technology System Maintenance', 'IT & ITeS', 'ENGINEERING', 24, '10TH', 'ANY', 14, 'CTS 3.0', 4, 24),
  ('DGT/1054', 'Information Technology', 'IT & ITeS', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS', 14, 'CTS 2.0', 4, 24),
  ('DGT/2012', 'Geo-Informatics Assistant', 'IT & ITeS', 'NON_ENGINEERING', 12, '12TH', 'ANY', 14, 'CTS 2.0', 4.5, 24),
  ('COMPUTER-HARDWARE-NETWORK-MAIN', 'Computer Hardware & Network Maintenance', 'IT & ITeS', 'NON_ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/1003', 'Computer Operator and Programming Assistant (COPA)', 'IT & ITeS', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 3.0', 3.5, 24),
  ('DATABASE-SYSTEM-ASSISTANT', 'Database System Assistant', 'IT & ITeS', 'NON_ENGINEERING', 12, '12TH', 'ANY', 14, 'CTS 2.0', 4.5, 24),
  ('DESKTOP-PUBLISHING-OPERATOR', 'Desktop Publishing Operator', 'IT & ITeS', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('MULTIMEDIA-ANIMATION-SPECIAL-E', 'Multimedia, Animation & Special Effects', 'IT & ITeS', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/1119', 'Software Testing Assistant', 'IT & ITeS', 'NON_ENGINEERING', 12, '12TH', 'ANY', 14, 'CTS 2.0', 4.5, 24),
  ('DGT/1091', 'Footwear Maker', 'Leather', 'NON_ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 2.0', 2.5, 20),
  ('LEATHER-GOODS-MAKER', 'Leather Goods Maker', 'Leather', 'NON_ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 2.0', 2.5, 20),
  ('DGT/1034', 'Secretarial Practice (English)', 'Office Administration & Facility Management', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 3.0', 3.5, 24),
  ('DGT/1082', 'Digital Photographer', 'Media & Entertainment', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/1094', 'Photographer', 'Media & Entertainment', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 3.0', 3.5, 24),
  ('DGT/1122', 'Video Cameraman', 'Media & Entertainment', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 3.0', 3.5, 24),
  ('DGT/1114', 'Mechanic Mining Machinery', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 24),
  ('DGT/1120', 'Stone Mining Machine Operator', 'Mining', 'ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/1121', 'Stone Processing Machine Operator', 'Mining', 'ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('HUMAN-RESOURCE-EXECUTIVE', 'Human Resource Executive', 'Office Administration & Facility Management', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/1021', 'Stenographer Secretarial Assistant (English)', 'Office Administration & Facility Management', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 3.0', 3.5, 24),
  ('MECHANIC-LENS-PRISM-GRINDING', 'Mechanic Lens/Prism Grinding', 'Capital Goods & Manufacturing', 'ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 3.5, 16),
  ('DGT/1014', 'Plumber', 'Plumbing', 'ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 3.0', 2.5, 24),
  ('DGT/1001', 'Electrician', 'Power', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 3.0', 4, 20),
  ('WIREMAN', 'Wireman', 'Power', 'ENGINEERING', 24, '8TH', 'ANY', 14, 'CTS 3.0', 3, 20),
  ('FIRE-TECHNOLOGY-AND-INDUSTRIAL', 'Fire Technology and Industrial Safety Management', 'Safety & Security', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/2008', 'Fireman', 'Private Security', 'NON_ENGINEERING', 6, '10TH', 'ANY', 14, 'CTS 2.0', 3, 24),
  ('DGT/1049', 'Health, Safety & Environment', 'Healthcare', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3, 24),
  ('DGT/1118', 'Rubber Technician', 'Rubber Industry', 'ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 3.5, 24),
  ('VESSEL-NAVIGATOR', 'Vessel Navigator', 'Transportation, Logistics & Warehouse', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 3.0', 4, 20),
  ('DGT/1096', 'Spinning Technician', 'Textile & Handloom', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 20),
  ('DGT/1103', 'Textile Mechatronics', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 24),
  ('DGT/1077', 'Textile Wet Processing Technician', 'Textile & Handloom', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 20),
  ('DGT/1101', 'Weaving Technician', 'Textile & Handloom', 'ENGINEERING', 12, '10TH', 'ANY', 14, NULL, 4, 24),
  ('DGT/1025', 'Surface Ornamentation Techniques (Embroidery)', 'Apparel', 'NON_ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 2.0', 2.5, 20),
  ('DGT/1100', 'Weaving Technician for Silk & Woolen Fabrics', 'Textile & Handloom', 'NON_ENGINEERING', 12, '8TH', 'ANY', 14, 'CTS 2.0', 3, 20),
  ('DGT/1051', 'Front Office Assistant', 'Tourism & Hospitality', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('CATERING-HOSPITALITY-ASSISTANT', 'Catering & Hospitality Assistant', 'Tourism & Hospitality', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 20),
  ('DGT/1042', 'Food Production (General)', 'Food Industry', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('HOSPITAL-HOUSEKEEPING', 'Hospital Housekeeping', 'Tourism & Hospitality', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('HOUSEKEEPER', 'Housekeeper', 'Tourism & Hospitality', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/1089', 'Tourist Guide', 'Tourism & Hospitality', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/1093', 'Travel & Tour Assistant', 'Tourism & Hospitality', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 24),
  ('DGT/1074', 'Lift and Escalator Mechanic', 'Power', 'ENGINEERING', 24, '10TH', 'ANY', 14, 'CTS 2.0', 4, 24),
  ('DGT/2013', 'Aeronautical Structure and Equipment Fitter', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 20),
  ('DGT/2001', 'Technician Mechatronics', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 4, 24),
  ('DGT/2015', 'Data Entry Operator', 'IT & ITeS', 'NON_ENGINEERING', 6, '10TH', 'ANY', 14, 'CTS 2.0', 3, 24),
  ('IN-PLANT-LOGISTICS-ASSISTANT', 'In Plant Logistics Assistant', 'Logistics', 'ENGINEERING', 12, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, 'CTS 2.0', 3.5, 20),
  ('DGT/2016', 'Warehouse Technician', 'Logistics', 'ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 20),
  ('DGT/2018', 'Technician Electronics System Design and Repair', 'Electronics & Hardware', 'ENGINEERING', 24, '10TH', 'ANY', 16, NULL, 4, 24),
  ('DGT/2017', 'Fiber To Home Technician', 'Telecom', 'NON_ENGINEERING', 6, '10TH', 'ANY', 16, 'CTS 2.0', 3, 24),
  ('DGT/2019', 'Drone Technician', 'Aerospace & Aviation', 'NON_ENGINEERING', 6, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 15, 'CTS 3.0', 3, 24),
  ('ENGINEERING-DESIGN-TECHNICIAN', 'Engineering Design Technician', 'Capital Goods & Manufacturing', 'ENGINEERING', 12, '10TH', 'ANY', 14, NULL, 3.5, 10),
  ('DGT/2025', 'Virtual Analysis and Designer (Finite Element Method)', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'ANY', 14, NULL, 4, 24),
  ('INDUSTRIAL-ROBOTICS-DIGITAL-MA', 'Industrial Robotics & Digital Manufacturing Technician', 'Capital Goods & Manufacturing', 'ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 3.0', 3.5, 20),
  ('MANUFACTURING-PROCESS-CONTROL', 'Manufacturing Process Control and Automation Technician', 'Capital Goods & Manufacturing', 'ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 3.0', 3.5, 20),
  ('CNC-MACHINING-TECHNICIAN', 'CNC Machining Technician', 'Capital Goods & Manufacturing', 'ENGINEERING', 24, '10TH', 'ANY', 14, NULL, 4, 24),
  ('DGT/2026', 'Mechanic Electric Vehicle', 'Automotive', 'ENGINEERING', 24, '10TH', 'ANY', 14, 'CTS 2.0', 4, 24),
  ('DGT/2022', 'Honey Processing Technician', 'Food Industry', 'NON_ENGINEERING', 6, '10TH', 'ANY', 14, 'CTS 2.0', 3, 24),
  ('STENOGRAPHER-SECRETARIAL-ASSIS', 'Stenographer Secretarial Assistant (Hindi)', 'Office Administration & Facility Management', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 3.0', 3, 24),
  ('DGT/2028', 'Small Hydro Power Plant Technician', 'Power', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS', 14, 'CTS 2.0', 4, 20),
  ('DGT/2020', 'Wind Plant Technician', 'Power', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS', 14, NULL, 4, 20),
  ('DGT/1026', 'Fashion Design & Technology', 'Apparel', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, 'CTS 2.0', 3.5, 20),
  ('5G-NETWORK-TECHNICIAN', '5G Network Technician', 'Telecom', 'NON_ENGINEERING', 12, '12TH', 'ANY', 14, NULL, 4.5, 24),
  ('COMPUTER-AIDED-MANUFACTURING-P', 'Computer Aided Manufacturing (CAM) Programmer', 'Capital Goods & Manufacturing', 'ENGINEERING', 12, '10TH', 'ANY', 14, NULL, 3.5, 20),
  ('DGT/2033', 'Data Annotation Assistant', 'IT & ITeS', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, NULL, 3.5, 24),
  ('CYBER-SECURITY-ASSISTANT', 'Cyber Security Assistant', 'IT & ITeS', 'NON_ENGINEERING', 12, '10TH', 'ANY', 18, NULL, 3.5, 24),
  ('ARTIFICIAL-INTELLIGENCE-PROGRA', 'Artificial Intelligence Programming Assistant', 'IT & ITeS', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, NULL, 3.5, 24),
  ('SEMICONDUCTOR-TECHNICIAN', 'Semiconductor Technician', 'Electronics & Hardware', 'ENGINEERING', 12, '12TH', 'ANY', 14, NULL, 4.5, 24),
  ('BASOHLI-PAINTING-ARTIST', 'Basohli Painting Artist', 'Handicrafts & Carpets', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, NULL, 3.5, 20),
  ('CARPET-WEAVING-ARTISAN-HANDLOO', 'Carpet Weaving Artisan - Handloom', 'Handicrafts & Carpets', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, NULL, 3.5, 20),
  ('HAND-EMBROIDERY-ARTISAN', 'Hand Embroidery Artisan', 'Handicrafts & Carpets', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, NULL, 3.5, 20),
  ('SHAWL-WEAVING-ARTISAN', 'Shawl Weaving Artisan', 'Handicrafts & Carpets', 'NON_ENGINEERING', 12, '10TH', 'ANY', 16, NULL, 3.5, 20),
  ('WOOD-CARVING-ARTISAN', 'Wood Carving Artisan', 'Handicrafts & Carpets', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, NULL, 3.5, 20),
  ('PAPER-MACHE-ARTISAN', 'Paper Mache Artisan', 'Handicrafts & Carpets', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, NULL, 3.5, 20),
  ('TRADITIONAL-PHULKARI-ARTISAN', 'Traditional Phulkari Artisan', 'Handicrafts & Carpets', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, NULL, 3.5, 20),
  ('NURSERY-ORCHARD-TECHNICIAN', 'Nursery & Orchard Technician', 'Agriculture', 'NON_ENGINEERING', 12, '10TH', 'ANY', 14, NULL, 3.5, 20),
  ('GREEN-HYDROGEN-PRODUCTION-TECH', 'Green Hydrogen Production Technician', 'Environmental Science', 'ENGINEERING', 12, '10TH', 'SCIENCE_MATHS', 14, NULL, 3.5, 20),
  ('INDUSTRIAL-INTERNET-OF-THINGS', 'Industrial Internet of Things (IIoT) Technician', 'IT & ITeS', 'NON_ENGINEERING', 24, '10TH', 'SCIENCE_MATHS', 14, NULL, 4, 20),
  ('FOOD-PROCESSING-EQUIPMENT-TECH', 'Food Processing Equipment Technician', 'Food Industry', 'ENGINEERING', 12, '10TH', 'ANY', 14, NULL, 3.5, 24),
  ('DGT/2049', 'Nuclear Power Plant Technician', 'Power', 'ENGINEERING', 24, '10TH', 'SCIENCE_MATHS_OR_VOCATIONAL', 14, NULL, 4, 24);

-- Bihar: minimum age 17 (DET Bihar, https://det.bihar.gov.in/assets/img/doc/about-detpdf-en.pdf)
INSERT IGNORE INTO state_trade_eligibility (state_id, cts_trade_id, min_age_years, source_reference)
SELECT s.id, t.id, 17, 'DET Bihar, About DET'
FROM states s JOIN cts_trades t ON t.dgt_trade_code IN ('DGT/1008', 'MECHANIC-TRACTOR')
WHERE s.code = 'BR';

-- Exam subjects, for every trade that has none yet.
-- * Trade Theory 100 (Workshop Calculation & Science and Engineering Drawing are part of it) and Employability Skills 50,
--   pass 33%: DGT guidelines for the AITT of July 2026, 5(d). Both papers in each year.
-- * Practical 250 and Formative Assessment 200, pass 60%: DGT Guidelines for Examination in ITIs, 7.2 and 9.
-- * OJT or project work 100 (50 by the mentor or ITI, 50 by the examiner), 1- and 2-year trades only: DGT circular of
--   03.07.2026. It gives a grade; below 60 is "Satisfactory", so there is no pass mark.
INSERT INTO trade_subjects (cts_trade_id, course_year, subject_code, name, assessment_type, max_marks, pass_marks)
SELECT t.id, y.course_year, p.code, p.name, p.assessment_type, p.max_marks, p.pass_marks
FROM cts_trades t
JOIN (SELECT 1 AS course_year UNION ALL SELECT 2) y ON y.course_year <= t.course_years
JOIN (
  SELECT 1 AS n, 'TT' AS code, 'Trade Theory' AS name, 'TRADE_THEORY' AS assessment_type, 100 AS max_marks, 33 AS pass_marks
  UNION ALL SELECT 2, 'ES', 'Employability Skills', 'EMPLOYABILITY_SKILLS', 50, 17
  UNION ALL SELECT 3, 'TP', 'Trade Practical', 'TRADE_PRACTICAL', 250, 150
  UNION ALL SELECT 4, 'FA', 'Formative Assessment', 'FORMATIVE', 200, 120
  UNION ALL SELECT 5, 'OJT', 'On-the-Job Training / Project Work', 'OJT_PROJECT', 100, 0
) p ON p.code <> 'OJT' OR t.duration_months > 6
LEFT JOIN trade_subjects have ON have.cts_trade_id = t.id
WHERE have.id IS NULL
ORDER BY t.id, y.course_year, p.n;
