-- =====================================================================
--  MULTI-INSTITUTE ITI ERP — SaaS DATABASE SCHEMA
--  Database : MySQL 8.0+  (InnoDB, utf8mb4)
--  Customer : Society / Trust (organization) that runs one or more ITIs
--
--  Layers
--   A. Platform & SaaS billing   — plans, organizations, subscriptions
--   B. Global masters            — states, CTS trades, DGT calendar,
--                                  AITT exam cycles
--   C. Auth & access             — users, roles, permissions, memberships
--   D. Institute setup           — institutes, shifts, trade units (ITSU)
--   D2. Regulatory (institute)   — instructors (NIMS), DST MoUs,
--                                  affiliation events (Norms 2025)
--   E. Academic                  — batches, course years
--   F. Student & admission       — students, qualifications, admissions,
--                                  enrollments
--   F2. Regulatory (trainee)     — SIDH verification (Aadhaar / Non-Aadhaar),
--                                  attendance + makeup, formative assessment,
--                                  exam fee, hall-ticket eligibility
--   G. Examination               — attempts, subject results, corrections
--   H. Certificates              — NTC / marksheet / TC tracking
--   I. Fee management            — structures, accounts, ledger, payments,
--                                  receipts, waivers, refunds, cash drawer
--   J. Common                    — files, numbering, outbox, bulk jobs,
--                                  SIDH sync, audit
--
--  Tenant isolation rules
--   * Every customer table carries organization_id.
--   * Institute-level tables also carry institute_id and reference
--     institutes(organization_id, id) through a composite FK, so a row
--     can never point to an ITI of another organization.
--   * Child rows reference parents through (institute_id, id) or
--     (organization_id, id) composite keys, never through id alone.
--   * Global masters (section B) have no organization_id and are
--     maintained only by platform admins.
--   * The API must still filter every query by the caller's
--     organization and institute memberships.
--
--  Money is DECIMAL(12,2). Posted financial rows are never updated in
--  substance or deleted: corrections are new rows (adjustment, reversal).
-- =====================================================================

CREATE DATABASE IF NOT EXISTS iti_erp
  DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE iti_erp;
SET default_storage_engine = InnoDB;


-- =====================================================================
-- A. PLATFORM & SaaS BILLING
-- =====================================================================

CREATE TABLE plans (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code             VARCHAR(40)  NOT NULL,
  name             VARCHAR(100) NOT NULL,
  billing_cycle    ENUM('MONTHLY','QUARTERLY','YEARLY') NOT NULL,
  price            DECIMAL(12,2) NOT NULL,                -- before GST
  currency         CHAR(3) NOT NULL DEFAULT 'INR',
  max_institutes   SMALLINT UNSIGNED NULL,                -- NULL = unlimited
  max_students     INT UNSIGNED NULL,
  max_users        INT UNSIGNED NULL,
  trial_days       SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  is_public        BOOLEAN NOT NULL DEFAULT TRUE,
  status           ENUM('ACTIVE','RETIRED') NOT NULL DEFAULT 'ACTIVE',
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_plan_code (code),
  CONSTRAINT chk_plan_price CHECK (price >= 0)
);

-- Module switches and numeric limits per plan (EXAM, CERTIFICATE, SMS ...)
CREATE TABLE plan_features (
  plan_id          BIGINT UNSIGNED NOT NULL,
  feature_code     VARCHAR(60) NOT NULL,
  is_enabled       BOOLEAN NOT NULL DEFAULT TRUE,
  limit_value      INT UNSIGNED NULL,
  PRIMARY KEY (plan_id, feature_code),
  CONSTRAINT fk_plan_feature_plan FOREIGN KEY (plan_id) REFERENCES plans(id)
);

CREATE TABLE states (
  id               SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code             CHAR(2) NOT NULL,                      -- BR, UP ...
  name             VARCHAR(80) NOT NULL,
  gst_state_code   CHAR(2) NULL,
  UNIQUE KEY uq_state_code (code)
);

CREATE TABLE districts (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  state_id         SMALLINT UNSIGNED NOT NULL,
  name             VARCHAR(100) NOT NULL,
  lgd_code         SMALLINT UNSIGNED NULL,                -- Local Government Directory; stays the same when a district is renamed
  UNIQUE KEY uq_district (state_id, name),
  UNIQUE KEY uq_district_lgd (lgd_code),
  -- lets other tables require that a district belongs to the state they name
  UNIQUE KEY uq_district_state (state_id, id),
  CONSTRAINT fk_district_state FOREIGN KEY (state_id) REFERENCES states(id)
);

-- The SaaS customer: a society, trust or company running ITIs
CREATE TABLE organizations (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code             VARCHAR(40)  NOT NULL,                 -- short slug, used in URLs
  legal_name       VARCHAR(200) NOT NULL,
  display_name     VARCHAR(200) NOT NULL,
  org_type         ENUM('SOCIETY','TRUST','COMPANY','INDIVIDUAL','GOVERNMENT') NOT NULL,
  registration_no  VARCHAR(100) NULL,
  pan              CHAR(10) NULL,
  gstin            CHAR(15) NULL,
  address_line     VARCHAR(255) NULL,
  state_id         SMALLINT UNSIGNED NULL,
  district_id      INT UNSIGNED NULL,
  pin_code         CHAR(6) NULL,
  contact_name     VARCHAR(150) NULL,
  contact_mobile   VARCHAR(15) NULL,
  contact_email    VARCHAR(191) NULL,
  status           ENUM('TRIAL','ACTIVE','SUSPENDED','CANCELLED') NOT NULL DEFAULT 'TRIAL',
  suspended_reason VARCHAR(255) NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_org_code (code),
  CONSTRAINT fk_org_state    FOREIGN KEY (state_id)    REFERENCES states(id),
  CONSTRAINT fk_org_district FOREIGN KEY (state_id, district_id) REFERENCES districts(state_id, id),
  CONSTRAINT chk_org_district_state CHECK (district_id IS NULL OR state_id IS NOT NULL),
  CONSTRAINT chk_org_pin CHECK (pin_code IS NULL OR pin_code REGEXP '^[0-9]{6}$')
);

CREATE TABLE organization_settings (
  organization_id  BIGINT UNSIGNED NOT NULL,
  setting_key      VARCHAR(80) NOT NULL,                  -- e.g. receipt.footer, sms.sender_id
  setting_value    JSON NOT NULL,
  updated_by       BIGINT UNSIGNED NULL,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (organization_id, setting_key),
  CONSTRAINT fk_org_setting_org FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE subscriptions (
  id                   BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id      BIGINT UNSIGNED NOT NULL,
  plan_id              BIGINT UNSIGNED NOT NULL,
  status               ENUM('TRIALING','ACTIVE','PAST_DUE','CANCELLED','EXPIRED') NOT NULL,
  -- Snapshot of the plan when subscribed, so a plan price change does not alter it
  price                DECIMAL(12,2) NOT NULL,
  billing_cycle        ENUM('MONTHLY','QUARTERLY','YEARLY') NOT NULL,
  max_institutes       SMALLINT UNSIGNED NULL,
  max_students         INT UNSIGNED NULL,
  max_users            INT UNSIGNED NULL,
  trial_ends_at        DATETIME NULL,
  current_period_start DATE NOT NULL,
  current_period_end   DATE NOT NULL,
  auto_renew           BOOLEAN NOT NULL DEFAULT TRUE,
  cancelled_at         DATETIME NULL,
  cancel_reason        VARCHAR(255) NULL,
  created_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Only one live subscription per organization
  live_org_id          BIGINT UNSIGNED GENERATED ALWAYS AS
                       (CASE WHEN status IN ('TRIALING','ACTIVE','PAST_DUE') THEN organization_id END) STORED,
  UNIQUE KEY uq_subscription_live (live_org_id),
  UNIQUE KEY uq_subscription_tenant (organization_id, id),
  CONSTRAINT fk_sub_org  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_sub_plan FOREIGN KEY (plan_id) REFERENCES plans(id),
  CONSTRAINT chk_sub_period CHECK (current_period_end >= current_period_start)
);

CREATE TABLE subscription_invoices (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NOT NULL,
  subscription_id  BIGINT UNSIGNED NOT NULL,
  plan_id          BIGINT UNSIGNED NULL,
  invoice_number   VARCHAR(40) NOT NULL,                  -- platform-wide GST invoice series
  period_start     DATE NOT NULL,
  period_end       DATE NOT NULL,
  subtotal         DECIMAL(12,2) NOT NULL,
  gst_rate_pct     DECIMAL(5,2) NOT NULL DEFAULT 0,       -- 0 while the platform has no GSTIN
  cgst             DECIMAL(12,2) NOT NULL DEFAULT 0,
  sgst             DECIMAL(12,2) NOT NULL DEFAULT 0,
  igst             DECIMAL(12,2) NOT NULL DEFAULT 0,
  total            DECIMAL(12,2) NOT NULL,
  -- Both parties as they were on the day of the invoice
  supplier_name    VARCHAR(200) NULL,
  supplier_address VARCHAR(500) NULL,
  supplier_gstin   CHAR(15) NULL,
  sac_code         VARCHAR(8) NULL,
  billed_name      VARCHAR(200) NULL,
  billed_address   VARCHAR(500) NULL,
  billed_gstin     CHAR(15) NULL,
  supply_state_code CHAR(2) NULL,                         -- GST state code of the place of supply
  status           ENUM('DRAFT','ISSUED','PAID','VOID') NOT NULL DEFAULT 'DRAFT',
  due_date         DATE NULL,
  issued_at        DATETIME NULL,
  paid_at          DATETIME NULL,
  void_reason      VARCHAR(255) NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_invoice_number (invoice_number),
  UNIQUE KEY uq_invoice_tenant (organization_id, id),
  CONSTRAINT fk_inv_sub FOREIGN KEY (organization_id, subscription_id)
             REFERENCES subscriptions(organization_id, id),
  CONSTRAINT fk_inv_plan FOREIGN KEY (plan_id) REFERENCES plans(id),
  CONSTRAINT chk_inv_total CHECK (total = subtotal + cgst + sgst + igst),
  CONSTRAINT chk_inv_tax   CHECK ((igst = 0 OR (cgst = 0 AND sgst = 0)) AND cgst = sgst),
  CONSTRAINT chk_inv_void  CHECK (status <> 'VOID' OR void_reason IS NOT NULL)
);

CREATE TABLE subscription_payments (
  id                 BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id    BIGINT UNSIGNED NOT NULL,
  invoice_id         BIGINT UNSIGNED NOT NULL,
  amount             DECIMAL(12,2) NOT NULL,
  method             ENUM('GATEWAY','UPI','BANK_TRANSFER','CHEQUE','OTHER') NOT NULL,
  gateway            VARCHAR(40) NULL,                    -- razorpay, payu ...
  gateway_order_id   VARCHAR(100) NULL,
  gateway_payment_id VARCHAR(100) NULL,
  reference_number   VARCHAR(100) NULL,
  status             ENUM('PENDING','SUCCESS','FAILED','REFUNDED') NOT NULL DEFAULT 'PENDING',
  paid_at            DATETIME NULL,
  cancel_reason      VARCHAR(255) NULL,                   -- FAILED: bounced cheque, wrong entry
  recorded_by        BIGINT UNSIGNED NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_sub_payment_gateway (gateway, gateway_payment_id),
  CONSTRAINT fk_subpay_invoice FOREIGN KEY (organization_id, invoice_id)
             REFERENCES subscription_invoices(organization_id, id),
  CONSTRAINT chk_subpay_amount CHECK (amount > 0)
);

-- Daily counts used for plan-limit checks and usage reports
CREATE TABLE organization_usage_snapshots (
  organization_id  BIGINT UNSIGNED NOT NULL,
  snapshot_date    DATE NOT NULL,
  institutes       SMALLINT UNSIGNED NOT NULL,
  active_students  INT UNSIGNED NOT NULL,
  users            INT UNSIGNED NOT NULL,
  storage_mb       INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (organization_id, snapshot_date),
  CONSTRAINT fk_usage_org FOREIGN KEY (organization_id) REFERENCES organizations(id)
);


-- =====================================================================
-- B. GLOBAL MASTERS  (platform admin only; no organization_id)
-- =====================================================================

CREATE TABLE cts_trades (
  id                 BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  dgt_trade_code     VARCHAR(30)  NOT NULL,
  name               VARCHAR(150) NOT NULL,
  name_hi            VARCHAR(150) NULL,
  sector             VARCHAR(100) NULL,
  trade_type         ENUM('ENGINEERING','NON_ENGINEERING') NOT NULL,
  duration_months    TINYINT UNSIGNED NOT NULL,           -- 6, 12, 24
  course_years       TINYINT UNSIGNED GENERATED ALWAYS AS (CASE WHEN duration_months > 12 THEN 2 ELSE 1 END) STORED,
  min_qualification  ENUM('8TH','10TH','12TH') NOT NULL,
  -- What class 10 must have included; the vocational subject has to be in the same sector as the trade
  tenth_subject_rule ENUM('ANY','SCIENCE_MATHS','SCIENCE_MATHS_OR_VOCATIONAL') NOT NULL DEFAULT 'ANY',
  min_age_years      TINYINT UNSIGNED NOT NULL DEFAULT 14,
  curriculum_version VARCHAR(30) NULL,                    -- e.g. CTS 2.0 (CTS 2.0 curricula: no grace marks)
  nsqf_level         DECIMAL(2,1) NULL,                   -- 2.5, 3, 3.5 ...
  seats_per_unit     SMALLINT UNSIGNED NOT NULL,
  status             ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  UNIQUE KEY uq_cts_trade_code (dgt_trade_code),
  CONSTRAINT chk_trade_duration CHECK (duration_months IN (6, 12, 24))
);

-- Admission rules of a State or UT, from its own prospectus. No row, or NOT_SET: no official source was read, so the
-- software refuses nothing on that point.
CREATE TABLE state_admission_policies (
  state_id             SMALLINT UNSIGNED PRIMARY KEY,
  authority_name       VARCHAR(200) NULL,                 -- who runs the admission (BCECEB, DTTE Delhi ...)
  portal_url           VARCHAR(255) NULL,
  counselling_name     VARCHAR(60) NULL,                  -- name of the State's counselling, e.g. ITICAT
  -- CERTIFICATE: residence certificate at approval; COUNSELLING_SEATS: seats of the counselling only for residents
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

-- State overrides of trade entry rules (Bihar DET: minimum age 17 for Mechanic Motor Vehicle and Mechanic Tractor)
CREATE TABLE state_trade_eligibility (
  state_id           SMALLINT UNSIGNED NOT NULL,
  cts_trade_id       BIGINT UNSIGNED NOT NULL,
  min_age_years      TINYINT UNSIGNED NULL,
  min_qualification  ENUM('8TH','10TH','12TH') NULL,
  science_required   BOOLEAN NOT NULL DEFAULT FALSE,
  source_reference   VARCHAR(255) NOT NULL,
  PRIMARY KEY (state_id, cts_trade_id),
  CONSTRAINT fk_ste_state FOREIGN KEY (state_id) REFERENCES states(id),
  CONSTRAINT fk_ste_trade FOREIGN KEY (cts_trade_id) REFERENCES cts_trades(id)
);

CREATE TABLE trade_subjects (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  cts_trade_id     BIGINT UNSIGNED NOT NULL,
  course_year      TINYINT UNSIGNED NOT NULL,
  subject_code     VARCHAR(30) NOT NULL,
  name             VARCHAR(150) NOT NULL,
  assessment_type  ENUM('TRADE_THEORY','WORKSHOP_CALC_SCIENCE','ENGINEERING_DRAWING','EMPLOYABILITY_SKILLS',
                        'TRADE_PRACTICAL','FORMATIVE','OJT_PROJECT','OTHER') NOT NULL,
  max_marks        SMALLINT UNSIGNED NOT NULL,
  pass_marks       SMALLINT UNSIGNED NOT NULL,
  effective_from_session_id BIGINT UNSIGNED NULL,         -- syllabus revision
  status           ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  UNIQUE KEY uq_trade_subject (cts_trade_id, course_year, subject_code),
  CONSTRAINT fk_subject_trade FOREIGN KEY (cts_trade_id) REFERENCES cts_trades(id),
  CONSTRAINT chk_subject_year  CHECK (course_year IN (1, 2)),
  CONSTRAINT chk_subject_marks CHECK (pass_marks <= max_marks)
);

CREATE TABLE reservation_categories (
  id               SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  state_id         SMALLINT UNSIGNED NULL,                -- NULL = central list
  code             VARCHAR(20) NOT NULL,                  -- GEN, EWS, BC, EBC, SC, ST ...
  name             VARCHAR(100) NOT NULL,
  -- SIDH accepts only four categories; state categories (BC, EBC ...) map to one of them
  sidh_category    ENUM('GENERAL','OBC','SC','ST') NOT NULL,
  scope_state_id   SMALLINT UNSIGNED GENERATED ALWAYS AS (COALESCE(state_id, 0)) STORED,
  UNIQUE KEY uq_reservation_category (scope_state_id, code),
  CONSTRAINT fk_resv_state FOREIGN KEY (state_id) REFERENCES states(id)
);

-- Horizontal quotas cut across categories (Bihar: ex-servicemen, disabled, land donor ...)
CREATE TABLE horizontal_quotas (
  id               SMALLINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  state_id         SMALLINT UNSIGNED NULL,
  code             VARCHAR(20) NOT NULL,                  -- SMQ, DQ, LDQ ...
  name             VARCHAR(100) NOT NULL,
  is_disability    BOOLEAN NOT NULL DEFAULT FALSE,        -- seats of this quota need a disability certificate
  scope_state_id   SMALLINT UNSIGNED GENERATED ALWAYS AS (COALESCE(state_id, 0)) STORED,
  UNIQUE KEY uq_horizontal_quota (scope_state_id, code),
  CONSTRAINT fk_hq_state FOREIGN KEY (state_id) REFERENCES states(id)
);

-- Reservation percentages as notified for a state and admission year (e.g. ITICAT prospectus)
CREATE TABLE state_reservation_rules (
  id                      INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  state_id                SMALLINT UNSIGNED NOT NULL,
  admission_year          SMALLINT UNSIGNED NOT NULL,
  reservation_category_id SMALLINT UNSIGNED NULL,
  horizontal_quota_id     SMALLINT UNSIGNED NULL,
  percentage              DECIMAL(5,2) NOT NULL,
  source_reference        VARCHAR(255) NOT NULL,
  scope_category_id       SMALLINT UNSIGNED GENERATED ALWAYS AS (COALESCE(reservation_category_id, 0)) STORED,
  scope_quota_id          SMALLINT UNSIGNED GENERATED ALWAYS AS (COALESCE(horizontal_quota_id, 0)) STORED,
  -- one percentage per state, year and category (or quota); the 100% total is checked by the API
  UNIQUE KEY uq_reservation_rule (state_id, admission_year, scope_category_id, scope_quota_id),
  CONSTRAINT fk_srr_state FOREIGN KEY (state_id) REFERENCES states(id),
  CONSTRAINT fk_srr_cat   FOREIGN KEY (reservation_category_id) REFERENCES reservation_categories(id),
  CONSTRAINT fk_srr_hq    FOREIGN KEY (horizontal_quota_id) REFERENCES horizontal_quotas(id),
  CONSTRAINT chk_srr_one  CHECK ((reservation_category_id IS NULL) <> (horizontal_quota_id IS NULL)),
  CONSTRAINT chk_srr_pct  CHECK (percentage > 0 AND percentage <= 100)
);

-- Normative (maximum) annual training fee per trainee for private ITIs under CTS.
-- Source: DGT letter DGE&T-19/19/2012-CD (Pt) dated 06.04.2022:
--   * categories are only Engineering and Non-Engineering; rural = urban
--   * uniform escalation of 5% per annum starting from 2024; review after five years
--   * a State/UT may fix its own norms with adequate justification (state_id set)
-- Charging above the applicable fee is a de-affiliation ground (Affiliation Norms 2025, 7.2(vi)).
CREATE TABLE normative_fee_caps (
  id                     INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  state_id               SMALLINT UNSIGNED NULL,          -- NULL = DGT national norm
  trade_type             ENUM('ENGINEERING','NON_ENGINEERING') NOT NULL,
  base_annual_fee        DECIMAL(12,2) NOT NULL,          -- per trainee per year
  escalation_pct         DECIMAL(5,2) NOT NULL DEFAULT 0, -- per annum
  escalation_start_year  SMALLINT UNSIGNED NULL,
  -- The 2022 letter says "uniform escalation of 5% per annum" without saying simple or compound; the seed uses SIMPLE.
  -- NOT_SPECIFIED: only the base fee, or the yearly amount below, applies
  escalation_method      ENUM('SIMPLE','COMPOUND','NOT_SPECIFIED') NOT NULL DEFAULT 'NOT_SPECIFIED',
  effective_from         DATE NOT NULL,
  effective_to           DATE NULL,
  review_due_year        SMALLINT UNSIGNED NULL,
  source_order_reference VARCHAR(255) NOT NULL,
  scope_state_id         SMALLINT UNSIGNED GENERATED ALWAYS AS (COALESCE(state_id, 0)) STORED,
  UNIQUE KEY uq_normative_fee (scope_state_id, trade_type, effective_from),
  CONSTRAINT fk_nfc_state   FOREIGN KEY (state_id) REFERENCES states(id),
  CONSTRAINT chk_nfc_amount CHECK (base_annual_fee > 0),
  CONSTRAINT chk_nfc_esc    CHECK (escalation_pct = 0 OR escalation_start_year IS NOT NULL),
  CONSTRAINT chk_nfc_dates  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

-- The amount actually applicable to a private ITI for a given year, once confirmed with the
-- State Directorate (avoids guessing how the escalation is applied)
CREATE TABLE normative_fee_yearly (
  normative_fee_cap_id   INT UNSIGNED NOT NULL,
  fee_year               SMALLINT UNSIGNED NOT NULL,
  annual_fee             DECIMAL(12,2) NOT NULL,
  confirmation_reference VARCHAR(255) NOT NULL,           -- State order / DGT clarification
  PRIMARY KEY (normative_fee_cap_id, fee_year),
  CONSTRAINT fk_nfy_cap FOREIGN KEY (normative_fee_cap_id) REFERENCES normative_fee_caps(id),
  CONSTRAINT chk_nfy_amount CHECK (annual_fee > 0)
);

-- Official DGT session; the code comes from the DGT order, never derived from the year
CREATE TABLE academic_sessions (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  session_year     SMALLINT UNSIGNED NOT NULL,
  session_code     VARCHAR(20) NOT NULL,
  label            VARCHAR(20) NOT NULL,                  -- 2026-27
  UNIQUE KEY uq_session_year (session_year),
  UNIQUE KEY uq_session_code (session_code)
);

-- trade_subjects is created before academic_sessions, so its session link is added here
ALTER TABLE trade_subjects
  ADD CONSTRAINT fk_subject_session FOREIGN KEY (effective_from_session_id) REFERENCES academic_sessions(id);

-- One intake cycle per session and training pattern, dates as per DGT/State orders
CREATE TABLE academic_intakes (
  id                       BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  academic_session_id      BIGINT UNSIGNED NOT NULL,
  training_pattern         ENUM('REGULAR','BATCH_I','BATCH_II') NOT NULL,
  admission_start_date     DATE NULL,
  admission_end_date       DATE NOT NULL,
  training_start_date      DATE NOT NULL,
  training_period_end_date DATE NOT NULL,
  expected_exam_period     VARCHAR(80) NULL,
  age_cutoff_date          DATE NULL,                     -- age must exceed the minimum on this date (SIDH 2026: 2026-08-17)
  verification_start_date  DATE NULL,                     -- SIDH trainee verification window
  prn_cutoff_date          DATE NULL,                     -- no PRN by this date: record deactivated
  no_transfer_from         DATE NULL,                     -- admitted on or after this date (extended period): no change of ITI
  source_order_reference   VARCHAR(255) NOT NULL,
  status                   ENUM('PLANNED','ACTIVE','COMPLETED') NOT NULL DEFAULT 'PLANNED',
  created_at               TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at               TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_intake_session_pattern (academic_session_id, training_pattern),
  CONSTRAINT fk_intake_session FOREIGN KEY (academic_session_id) REFERENCES academic_sessions(id),
  CONSTRAINT chk_intake_adm_dates CHECK (admission_start_date IS NULL OR admission_end_date >= admission_start_date),
  CONSTRAINT chk_intake_trn_dates CHECK (training_period_end_date >= training_start_date)
);

-- Events published in the DGT calendar other than the intake dates (exams, results ...)
CREATE TABLE academic_calendar_events (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  academic_intake_id     BIGINT UNSIGNED NOT NULL,
  course_year            TINYINT UNSIGNED NULL,           -- NULL = both years
  event_type             ENUM('EXAM_FORM','CBT_EXAM','PRACTICAL_EXAM','RESULT','HOLIDAY','OTHER') NOT NULL,
  title                  VARCHAR(150) NOT NULL,
  start_date             DATE NOT NULL,
  end_date               DATE NULL,
  source_order_reference VARCHAR(255) NULL,
  CONSTRAINT fk_cal_event_intake FOREIGN KEY (academic_intake_id) REFERENCES academic_intakes(id),
  CONSTRAINT chk_cal_event_dates CHECK (end_date IS NULL OR end_date >= start_date)
);

-- One AITT examination cycle (Mains / Supplementary) with the eligibility rules of its DGT circular.
-- Thresholds are stored per cycle because DGT can relax them (e.g. a one-time attendance relaxation).
CREATE TABLE exam_cycles (
  id                        BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code                      VARCHAR(40) NOT NULL,           -- AITT-2026-07-MAINS
  name                      VARCHAR(150) NOT NULL,
  cycle_type                ENUM('MAINS','SUPPLEMENTARY','LEFTOVER') NOT NULL,
  training_pattern          ENUM('REGULAR','BATCH_I','BATCH_II','ALL') NOT NULL DEFAULT 'ALL',
  eligibility_entry_start   DATE NOT NULL,                  -- attendance / FA entry window on SIDH
  eligibility_entry_end     DATE NOT NULL,
  exam_start_date           DATE NULL,
  exam_end_date             DATE NULL,
  min_attendance_pct        DECIMAL(5,2) NOT NULL DEFAULT 80.00,
  min_makeup_attendance_pct DECIMAL(5,2) NULL,              -- e.g. 50.00 when makeup is allowed
  min_fa_pct                DECIMAL(5,2) NOT NULL DEFAULT 60.00,
  fa_max_marks              SMALLINT UNSIGNED NULL,         -- as stated in the cycle's circular, if stated
  cbt_fee_required          BOOLEAN NOT NULL DEFAULT TRUE,
  cbt_fee_per_trainee       DECIMAL(8,2) NULL,              -- e.g. 213.00 for Mains 2026
  min_learning_hours        SMALLINT UNSIGNED NULL,         -- e.g. 1200 per year
  min_ojt_hours             SMALLINT UNSIGNED NULL,         -- e.g. 150 OJT / project work
  practical_fee_required    BOOLEAN NOT NULL DEFAULT TRUE,
  source_order_reference    VARCHAR(255) NOT NULL,
  created_at                TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_exam_cycle_code (code),
  CONSTRAINT chk_ec_entry CHECK (eligibility_entry_end >= eligibility_entry_start),
  CONSTRAINT chk_ec_exam  CHECK (exam_end_date IS NULL OR exam_start_date IS NULL OR exam_end_date >= exam_start_date),
  CONSTRAINT chk_ec_pct   CHECK (min_attendance_pct BETWEEN 0 AND 100 AND min_fa_pct BETWEEN 0 AND 100
                               AND (min_makeup_attendance_pct IS NULL OR min_makeup_attendance_pct <= min_attendance_pct))
);

-- Every official date revision stays as an audit row
CREATE TABLE academic_intake_date_history (
  id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  academic_intake_id    BIGINT UNSIGNED NOT NULL,
  field_name            VARCHAR(40) NOT NULL,
  old_value             DATE NULL,
  new_value             DATE NULL,
  source_order_reference VARCHAR(255) NOT NULL,
  change_reason         VARCHAR(255) NOT NULL,
  changed_by            BIGINT UNSIGNED NULL,
  changed_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_intake_history (academic_intake_id, changed_at),
  CONSTRAINT fk_intake_hist_intake FOREIGN KEY (academic_intake_id) REFERENCES academic_intakes(id)
);

CREATE TABLE certificate_issuing_authorities (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code             VARCHAR(30) NOT NULL,
  name             VARCHAR(200) NOT NULL,                 -- DGT / NCVT, State SCVT ...
  authority_type   ENUM('NCVT','SCVT','INSTITUTE','OTHER') NOT NULL,
  state_id         SMALLINT UNSIGNED NULL,
  UNIQUE KEY uq_cert_authority (code),
  CONSTRAINT fk_cert_auth_state FOREIGN KEY (state_id) REFERENCES states(id)
);


-- =====================================================================
-- C. AUTH & ACCESS
-- =====================================================================

-- One global identity per person; access comes only from memberships
CREATE TABLE users (
  id                 BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name               VARCHAR(150) NOT NULL,
  email              VARCHAR(191) NULL,
  mobile             VARCHAR(15)  NULL,
  password_hash      VARCHAR(255) NULL,                   -- NULL until invitation accepted
  user_type          ENUM('STAFF','STUDENT','PLATFORM') NOT NULL DEFAULT 'STAFF',
  mfa_secret_enc     VARBINARY(255) NULL,                 -- authenticator app, encrypted with MFA_SECRET_KEY
  mfa_enabled_at     DATETIME NULL,
  mfa_last_step      BIGINT UNSIGNED NULL,                -- time step of the last code, so a code works once
  email_verified_at  DATETIME NULL,
  last_login_at      DATETIME NULL,
  password_changed_at DATETIME NULL,
  status             ENUM('ACTIVE','LOCKED','DISABLED') NOT NULL DEFAULT 'ACTIVE',
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_user_email  (email),
  UNIQUE KEY uq_user_mobile (mobile),
  CONSTRAINT chk_user_contact CHECK (email IS NOT NULL OR mobile IS NOT NULL)
);

ALTER TABLE subscription_payments
  ADD CONSTRAINT fk_subpay_by FOREIGN KEY (recorded_by) REFERENCES users(id);

CREATE TABLE permissions (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code             VARCHAR(80) NOT NULL,                  -- fees.collect, fees.approve ...
  module           VARCHAR(40) NOT NULL,
  description      VARCHAR(255) NULL,
  UNIQUE KEY uq_permission_code (code)
);

-- organization_id NULL = built-in role available to all customers
CREATE TABLE roles (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NULL,
  code             VARCHAR(50) NOT NULL,                  -- ORG_ADMIN, PRINCIPAL, ACCOUNTANT, CLERK ...
  name             VARCHAR(100) NOT NULL,
  scope            ENUM('PLATFORM','ORGANIZATION','INSTITUTE') NOT NULL,
  is_system        BOOLEAN NOT NULL DEFAULT FALSE,
  scope_org_id     BIGINT UNSIGNED GENERATED ALWAYS AS (COALESCE(organization_id, 0)) STORED,
  UNIQUE KEY uq_role_code (scope_org_id, code),
  CONSTRAINT fk_role_org FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

CREATE TABLE role_permissions (
  role_id          BIGINT UNSIGNED NOT NULL,
  permission_id    INT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, permission_id),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_id) REFERENCES roles(id),
  CONSTRAINT fk_rp_perm FOREIGN KEY (permission_id) REFERENCES permissions(id)
);


-- =====================================================================
-- D. INSTITUTE SETUP
-- =====================================================================

CREATE TABLE institutes (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NOT NULL,
  official_name    VARCHAR(200) NOT NULL,
  short_name       VARCHAR(60)  NULL,
  mis_code         VARCHAR(30)  NOT NULL,                 -- NCVT MIS / SIDH institute code
  ownership        ENUM('GOVT','PRIVATE') NOT NULL,
  address_line     VARCHAR(255) NOT NULL,
  village_city     VARCHAR(150) NOT NULL,
  block_locality   VARCHAR(150) NULL,
  district_id      INT UNSIGNED NOT NULL,
  state_id         SMALLINT UNSIGNED NOT NULL,
  pin_code         CHAR(6) NOT NULL,
  contact_number   VARCHAR(15) NULL,
  email            VARCHAR(191) NULL,
  logo_file_id     BIGINT UNSIGNED NULL,
  established_year SMALLINT UNSIGNED NULL,
  -- Affiliation is valid six years from grant; apply for renewal one year before expiry
  affiliation_granted_on DATE NULL,
  affiliation_valid_until DATE NULL,
  status           ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_institute_mis (mis_code),
  UNIQUE KEY uq_institute_tenant (organization_id, id),
  CONSTRAINT fk_inst_org      FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_inst_district FOREIGN KEY (state_id, district_id) REFERENCES districts(state_id, id),
  CONSTRAINT fk_inst_state    FOREIGN KEY (state_id) REFERENCES states(id),
  CONSTRAINT chk_inst_pin CHECK (pin_code REGEXP '^[0-9]{6}$')
);

-- A user's role in an organization (institute_id NULL = all ITIs of that organization)
CREATE TABLE memberships (
  id                 BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id            BIGINT UNSIGNED NOT NULL,
  organization_id    BIGINT UNSIGNED NOT NULL,
  institute_id       BIGINT UNSIGNED NULL,
  role_id            BIGINT UNSIGNED NOT NULL,
  status             ENUM('INVITED','ACTIVE','REVOKED') NOT NULL DEFAULT 'INVITED',
  invited_by         BIGINT UNSIGNED NULL,
  revoked_by         BIGINT UNSIGNED NULL,
  revoked_at         DATETIME NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  scope_institute_id BIGINT UNSIGNED GENERATED ALWAYS AS (COALESCE(institute_id, 0)) STORED,
  UNIQUE KEY uq_membership (user_id, organization_id, scope_institute_id, role_id),
  KEY idx_membership_org (organization_id, institute_id, status),
  CONSTRAINT fk_mem_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_mem_org  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_mem_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_mem_role FOREIGN KEY (role_id) REFERENCES roles(id),
  CONSTRAINT fk_mem_invited_by FOREIGN KEY (invited_by) REFERENCES users(id),
  CONSTRAINT fk_mem_revoked_by FOREIGN KEY (revoked_by) REFERENCES users(id)
);

-- Extra or removed permissions for one membership on top of its role
CREATE TABLE membership_permission_overrides (
  membership_id    BIGINT UNSIGNED NOT NULL,
  permission_id    INT UNSIGNED NOT NULL,
  effect           ENUM('GRANT','DENY') NOT NULL,
  granted_by       BIGINT UNSIGNED NOT NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (membership_id, permission_id),
  CONSTRAINT fk_mpo_mem  FOREIGN KEY (membership_id) REFERENCES memberships(id),
  CONSTRAINT fk_mpo_perm FOREIGN KEY (permission_id) REFERENCES permissions(id),
  CONSTRAINT fk_mpo_by   FOREIGN KEY (granted_by) REFERENCES users(id)
);

CREATE TABLE invitations (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NOT NULL,
  institute_id     BIGINT UNSIGNED NULL,
  email            VARCHAR(191) NULL,
  mobile           VARCHAR(15) NULL,
  role_id          BIGINT UNSIGNED NOT NULL,
  token_hash       CHAR(64) NOT NULL,
  expires_at       DATETIME NOT NULL,
  accepted_at      DATETIME NULL,
  accepted_user_id BIGINT UNSIGNED NULL,
  invited_by       BIGINT UNSIGNED NOT NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_invitation_token (token_hash),
  CONSTRAINT fk_invite_org  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_invite_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_invite_role FOREIGN KEY (role_id) REFERENCES roles(id),
  CONSTRAINT fk_invite_user FOREIGN KEY (accepted_user_id) REFERENCES users(id),
  CONSTRAINT fk_invite_by   FOREIGN KEY (invited_by) REFERENCES users(id),
  CONSTRAINT chk_invite_contact CHECK (email IS NOT NULL OR mobile IS NOT NULL)
);

CREATE TABLE auth_sessions (
  id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id               BIGINT UNSIGNED NOT NULL,
  token_hash            CHAR(64) NOT NULL,
  active_organization_id BIGINT UNSIGNED NULL,           -- context the user switched to
  active_institute_id   BIGINT UNSIGNED NULL,
  ip_address            VARCHAR(45) NULL,
  user_agent            VARCHAR(255) NULL,
  step_up_until         DATETIME NULL,                    -- re-auth window for sensitive actions
  created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at          DATETIME NULL,
  expires_at            DATETIME NOT NULL,
  revoked_at            DATETIME NULL,
  UNIQUE KEY uq_auth_session_token (token_hash),
  KEY idx_auth_session_user (user_id, revoked_at),
  CONSTRAINT fk_auth_session_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_auth_session_org  FOREIGN KEY (active_organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_auth_session_inst FOREIGN KEY (active_organization_id, active_institute_id)
             REFERENCES institutes(organization_id, id)
);

CREATE TABLE password_reset_tokens (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id          BIGINT UNSIGNED NOT NULL,
  token_hash       CHAR(64) NOT NULL,
  expires_at       DATETIME NOT NULL,
  used_at          DATETIME NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_reset_token (token_hash),
  CONSTRAINT fk_reset_user FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE login_attempts (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  login_identifier VARCHAR(191) NOT NULL,                 -- email / mobile as typed
  user_id          BIGINT UNSIGNED NULL,
  ip_address       VARCHAR(45) NOT NULL,
  succeeded        BOOLEAN NOT NULL,
  failure_reason   VARCHAR(60) NULL,
  attempted_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_login_identifier (login_identifier, attempted_at),
  KEY idx_login_ip (ip_address, attempted_at),
  CONSTRAINT fk_login_user FOREIGN KEY (user_id) REFERENCES users(id)
);

CREATE TABLE shifts (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NOT NULL,
  institute_id     BIGINT UNSIGNED NOT NULL,
  code             VARCHAR(20) NOT NULL,                  -- S1, S2
  name             VARCHAR(60) NOT NULL,
  start_time       TIME NOT NULL,
  end_time         TIME NOT NULL,
  UNIQUE KEY uq_shift_code (institute_id, code),
  UNIQUE KEY uq_shift_tenant (institute_id, id),
  CONSTRAINT fk_shift_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id)
);

-- ITSU: one affiliated unit of a trade in one shift of an institute
CREATE TABLE trade_units (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  cts_trade_id           BIGINT UNSIGNED NOT NULL,
  shift_id               BIGINT UNSIGNED NOT NULL,
  -- SIDH shift number (verified, CTS 2026 upload validation): 1/2/3 for 1- and 2-year trades and
  -- 6-month session I; 6/7/8 for 6-month session II. DGT does not publish what 6/7/8 stand for.
  sidh_shift_no          TINYINT UNSIGNED NOT NULL,
  unit_no                TINYINT UNSIGNED NOT NULL,
  itsu_code              VARCHAR(50) NULL,                -- as on NCVT MIS
  affiliation_body       ENUM('NCVT','SCVT') NOT NULL,         -- NCVT = central affiliation (now under NCVET)
  -- DST = Dual System of Training with an industry partner (see dst_mous)
  training_mode          ENUM('REGULAR','DST') NOT NULL DEFAULT 'REGULAR',
  affiliation_order_ref  VARCHAR(255) NULL,
  affiliated_from        DATE NULL,
  affiliated_to          DATE NULL,
  sanctioned_seats       SMALLINT UNSIGNED NOT NULL,
  status                 ENUM('ACTIVE','SUSPENDED','DE_AFFILIATED') NOT NULL DEFAULT 'ACTIVE',
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_trade_unit (institute_id, cts_trade_id, shift_id, unit_no),
  UNIQUE KEY uq_trade_unit_tenant (institute_id, id),
  CONSTRAINT fk_tu_inst  FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_tu_trade FOREIGN KEY (cts_trade_id) REFERENCES cts_trades(id),
  CONSTRAINT fk_tu_shift FOREIGN KEY (institute_id, shift_id) REFERENCES shifts(institute_id, id),
  CONSTRAINT chk_tu_dates CHECK (affiliated_to IS NULL OR affiliated_from IS NULL OR affiliated_to >= affiliated_from),
  CONSTRAINT chk_tu_shift CHECK (sidh_shift_no IN (1, 2, 3, 6, 7, 8)),
  CONSTRAINT chk_tu_unit  CHECK (unit_no BETWEEN 1 AND 40),
  CONSTRAINT chk_tu_seats CHECK (sanctioned_seats BETWEEN 1 AND 60),
  -- Affiliation Norms 2025 (2.1(iii)): third shift is permitted only in DST mode.
  -- Shift 3 is checked here; whether 6-month session II shift 8 is a third shift is not stated by DGT,
  -- so the API decides that from configuration.
  CONSTRAINT chk_tu_third_shift_dst CHECK (sidh_shift_no <> 3 OR training_mode = 'DST')
);

-- Seats per trade unit per session as generated on SIDH from NIMS instructor mapping
CREATE TABLE trade_unit_seat_matrix (
  id                   BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id      BIGINT UNSIGNED NOT NULL,
  institute_id         BIGINT UNSIGNED NOT NULL,
  trade_unit_id        BIGINT UNSIGNED NOT NULL,
  academic_session_id  BIGINT UNSIGNED NOT NULL,
  seats_in_matrix      SMALLINT UNSIGNED NOT NULL,       -- 0 when no approved instructor is mapped
  mapped_instructors   TINYINT UNSIGNED NOT NULL DEFAULT 0,
  source               ENUM('SIDH_SYNC','MANUAL_ENTRY') NOT NULL,
  captured_at          DATETIME NOT NULL,
  captured_by          BIGINT UNSIGNED NULL,
  UNIQUE KEY uq_seat_matrix (institute_id, trade_unit_id, academic_session_id),
  CONSTRAINT fk_tusm_inst    FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_tusm_unit    FOREIGN KEY (institute_id, trade_unit_id) REFERENCES trade_units(institute_id, id),
  CONSTRAINT fk_tusm_session FOREIGN KEY (academic_session_id) REFERENCES academic_sessions(id),
  CONSTRAINT fk_tusm_by      FOREIGN KEY (captured_by) REFERENCES users(id)
);

CREATE TABLE trade_unit_affiliation_history (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  trade_unit_id          BIGINT UNSIGNED NOT NULL,
  previous_status        ENUM('ACTIVE','SUSPENDED','DE_AFFILIATED') NULL,
  new_status             ENUM('ACTIVE','SUSPENDED','DE_AFFILIATED') NOT NULL,
  affiliation_order_ref  VARCHAR(255) NOT NULL,
  effective_date         DATE NOT NULL,
  remarks                VARCHAR(255) NULL,
  changed_by             BIGINT UNSIGNED NOT NULL,
  changed_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_tuah_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_tuah_tu   FOREIGN KEY (institute_id, trade_unit_id) REFERENCES trade_units(institute_id, id),
  CONSTRAINT fk_tuah_by   FOREIGN KEY (changed_by) REFERENCES users(id)
);


-- =====================================================================
-- E. ACADEMIC
-- =====================================================================

-- A batch = one trade unit taking one global intake
CREATE TABLE batches (
  id                 BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id    BIGINT UNSIGNED NOT NULL,
  institute_id       BIGINT UNSIGNED NOT NULL,
  trade_unit_id      BIGINT UNSIGNED NOT NULL,
  academic_intake_id BIGINT UNSIGNED NOT NULL,
  batch_code         VARCHAR(50) NOT NULL,
  seat_capacity      SMALLINT UNSIGNED NOT NULL,          -- copied from unit at creation
  status             ENUM('PLANNED','ACTIVE','COMPLETED','CANCELLED') NOT NULL DEFAULT 'PLANNED',
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_batch_code (institute_id, batch_code),
  UNIQUE KEY uq_batch_unit_intake (institute_id, trade_unit_id, academic_intake_id),
  UNIQUE KEY uq_batch_tenant (institute_id, id),
  CONSTRAINT fk_batch_inst   FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_batch_unit   FOREIGN KEY (institute_id, trade_unit_id) REFERENCES trade_units(institute_id, id),
  CONSTRAINT fk_batch_intake FOREIGN KEY (academic_intake_id) REFERENCES academic_intakes(id)
);

-- Year 1 links to the batch intake; Year 2 to the next session's REGULAR intake
CREATE TABLE batch_course_years (
  id                 BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id    BIGINT UNSIGNED NOT NULL,
  institute_id       BIGINT UNSIGNED NOT NULL,
  batch_id           BIGINT UNSIGNED NOT NULL,
  course_year        TINYINT UNSIGNED NOT NULL,
  academic_intake_id BIGINT UNSIGNED NULL,
  training_start_date DATE NULL,
  expected_end_date  DATE NULL,
  planning_status    ENUM('PLANNED','CONFIRMED','COMPLETED') NOT NULL DEFAULT 'PLANNED',
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_batch_course_year (batch_id, course_year),
  UNIQUE KEY uq_bcy_tenant (institute_id, id),
  CONSTRAINT fk_bcy_inst   FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_bcy_batch  FOREIGN KEY (institute_id, batch_id) REFERENCES batches(institute_id, id),
  CONSTRAINT fk_bcy_intake FOREIGN KEY (academic_intake_id) REFERENCES academic_intakes(id),
  CONSTRAINT chk_bcy_year  CHECK (course_year IN (1, 2)),
  CONSTRAINT chk_bcy_dates CHECK ((training_start_date IS NULL AND expected_end_date IS NULL)
                               OR (training_start_date IS NOT NULL AND expected_end_date IS NOT NULL
                                   AND expected_end_date >= training_start_date)),
  CONSTRAINT chk_bcy_confirmed CHECK (planning_status = 'PLANNED' OR training_start_date IS NOT NULL)
);


-- =====================================================================
-- J1. COMMON (needed by later sections)
-- =====================================================================

CREATE TABLE files (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NOT NULL,
  institute_id     BIGINT UNSIGNED NULL,
  storage_key      VARCHAR(255) NOT NULL,                 -- object-storage path, never public
  original_name    VARCHAR(255) NOT NULL,
  mime_type        VARCHAR(100) NOT NULL,
  size_bytes       INT UNSIGNED NOT NULL,
  sha256           CHAR(64) NOT NULL,
  uploaded_by      BIGINT UNSIGNED NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at       DATETIME NULL,
  UNIQUE KEY uq_file_key (storage_key),
  UNIQUE KEY uq_file_tenant (organization_id, id),
  CONSTRAINT fk_file_org  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_file_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_file_by   FOREIGN KEY (uploaded_by) REFERENCES users(id)
);

ALTER TABLE institutes
  ADD CONSTRAINT fk_inst_logo FOREIGN KEY (organization_id, logo_file_id) REFERENCES files(organization_id, id);

-- Gap-free numbering per institute, document type and period (financial year etc.)
-- Lock the row with SELECT ... FOR UPDATE inside the posting transaction.
CREATE TABLE document_sequences (
  organization_id  BIGINT UNSIGNED NOT NULL,
  institute_id     BIGINT UNSIGNED NOT NULL,
  doc_type         ENUM('APPLICATION','STUDENT','PAYMENT','RECEIPT','WAIVER','ADJUSTMENT',
                        'REFUND','REVERSAL','CERTIFICATE') NOT NULL,
  period_key       VARCHAR(9) NOT NULL DEFAULT '-',       -- '2026-27' or '-' for never resetting
  prefix           VARCHAR(40) NOT NULL,                  -- RCT/{MIS}/2026-27/
  last_number      INT UNSIGNED NOT NULL DEFAULT 0,
  pad_length       TINYINT UNSIGNED NOT NULL DEFAULT 6,
  PRIMARY KEY (institute_id, doc_type, period_key),
  CONSTRAINT fk_docseq_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id)
);


-- =====================================================================
-- D2. REGULATORY: INSTRUCTORS, DST, AFFILIATION EVENTS
-- =====================================================================

-- Teaching and office staff; instructors are mirrored to DGT's National
-- Instructor Management System (NIMS) on SIDH
CREATE TABLE staff_members (
  id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id       BIGINT UNSIGNED NOT NULL,
  institute_id          BIGINT UNSIGNED NOT NULL,
  employee_code         VARCHAR(40) NOT NULL,
  full_name             VARCHAR(150) NOT NULL,
  father_name           VARCHAR(150) NULL,
  date_of_birth         DATE NULL,
  gender                ENUM('MALE','FEMALE','OTHERS') NULL,
  mobile                VARCHAR(15) NOT NULL,
  email                 VARCHAR(191) NULL,
  staff_type            ENUM('PRINCIPAL','TRADE_INSTRUCTOR','WORKSHOP_CALC_SCIENCE','ENGINEERING_DRAWING',
                             'EMPLOYABILITY_SKILLS','OFFICE','OTHER') NOT NULL,
  designation           VARCHAR(100) NOT NULL,
  highest_qualification VARCHAR(150) NULL,
  technical_qualification VARCHAR(150) NULL,               -- degree / diploma / NTC / NAC in trade
  cits_certificate_no   VARCHAR(80) NULL,                  -- CITS / NCIC
  experience_years      DECIMAL(4,1) NULL,
  aadhaar_vault_ref     VARCHAR(64) NULL,
  aadhaar_last4         CHAR(4) NULL,
  -- NIMS on SIDH: ITI approver registers, the instructor reports with original certificates to the
  -- chosen Authorized ITI, which approves or sends back; approval issues the IPRN
  nims_status           ENUM('NOT_REGISTERED','REGISTERED','SENT_BACK','APPROVED','REJECTED')
                        NOT NULL DEFAULT 'NOT_REGISTERED',
  authorized_iti_mis_code VARCHAR(30) NULL,
  iprn                  VARCHAR(40) NULL,                  -- Instructor Permanent Registration Number
  nims_registered_at    DATETIME NULL,
  nims_approved_at      DATETIME NULL,
  employment_type       ENUM('REGULAR','CONTRACT','GUEST') NOT NULL,
  joining_date          DATE NOT NULL,
  relieving_date        DATE NULL,
  user_id               BIGINT UNSIGNED NULL,              -- ERP login, if any
  photo_file_id         BIGINT UNSIGNED NULL,
  status                ENUM('ACTIVE','RELIEVED') NOT NULL DEFAULT 'ACTIVE',
  created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_staff_code (institute_id, employee_code),
  UNIQUE KEY uq_staff_iprn (iprn),
  UNIQUE KEY uq_staff_tenant (institute_id, id),
  CONSTRAINT fk_staff_inst  FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_staff_user  FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_staff_photo FOREIGN KEY (organization_id, photo_file_id) REFERENCES files(organization_id, id),
  CONSTRAINT chk_staff_dates CHECK (relieving_date IS NULL OR relieving_date >= joining_date),
  CONSTRAINT chk_staff_status CHECK ((status = 'RELIEVED') = (relieving_date IS NOT NULL)),
  CONSTRAINT chk_staff_iprn   CHECK (nims_status <> 'APPROVED' OR iprn IS NOT NULL)
);

-- Which instructor teaches which trade unit, and in what capacity, for which period
CREATE TABLE instructor_assignments (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NOT NULL,
  institute_id     BIGINT UNSIGNED NOT NULL,
  staff_member_id  BIGINT UNSIGNED NOT NULL,
  trade_unit_id    BIGINT UNSIGNED NOT NULL,
  subject_role     ENUM('TRADE','WORKSHOP_CALC_SCIENCE','ENGINEERING_DRAWING','EMPLOYABILITY_SKILLS') NOT NULL,
  assigned_from    DATE NOT NULL,
  assigned_to      DATE NULL,
  nims_mapping_status ENUM('NOT_MAPPED','MAPPED','UNMAPPED') NOT NULL DEFAULT 'NOT_MAPPED',
  nims_mapped_at   DATETIME NULL,
  assigned_by      BIGINT UNSIGNED NOT NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_assignment_unit (institute_id, trade_unit_id, subject_role, assigned_from),
  CONSTRAINT fk_ia_inst  FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_ia_staff FOREIGN KEY (institute_id, staff_member_id) REFERENCES staff_members(institute_id, id),
  CONSTRAINT fk_ia_unit  FOREIGN KEY (institute_id, trade_unit_id) REFERENCES trade_units(institute_id, id),
  CONSTRAINT fk_ia_by    FOREIGN KEY (assigned_by) REFERENCES users(id),
  CONSTRAINT chk_ia_dates CHECK (assigned_to IS NULL OR assigned_to >= assigned_from)
);

-- Industry MoU for a trade unit run in Dual System of Training (DST) mode
CREATE TABLE dst_mous (
  id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id       BIGINT UNSIGNED NOT NULL,
  institute_id          BIGINT UNSIGNED NOT NULL,
  trade_unit_id         BIGINT UNSIGNED NOT NULL,
  industry_name         VARCHAR(200) NOT NULL,
  industry_address      VARCHAR(500) NOT NULL,
  industry_district_id  INT UNSIGNED NULL,
  industry_state_id     SMALLINT UNSIGNED NOT NULL,
  industry_contact_name VARCHAR(150) NULL,
  industry_contact_mobile VARCHAR(15) NULL,
  industry_pan          CHAR(10) NULL,
  industry_gstin        CHAR(15) NULL,
  industry_registration_no VARCHAR(100) NULL,
  industry_employees    INT UNSIGNED NULL,                 -- Table 13: >= 40 engineering, >= 6 non-engineering
  industry_avg_turnover DECIMAL(15,2) NULL,                -- Table 13: >= 1 crore (3 yrs) / >= 10 lakh (2 yrs)
  trade_type            ENUM('ENGINEERING','NON_ENGINEERING') NOT NULL,   -- snapshot of the trade
  ojt_plan_file_id      BIGINT UNSIGNED NULL,              -- signed by Principal, Trade Instructor, Company Supervisor
  mou_start_date        DATE NOT NULL,
  mou_end_date          DATE NOT NULL,
  conversion_type       ENUM('CONVERSION_OF_EXISTING_UNIT','NEW_UNIT') NOT NULL,
  dgt_order_reference   VARCHAR(255) NULL,                 -- SCAA / DGT recommendation order
  mou_file_id           BIGINT UNSIGNED NULL,
  status                ENUM('DRAFT','SUBMITTED','APPROVED','REJECTED','EXPIRED','TERMINATED') NOT NULL DEFAULT 'DRAFT',
  created_by            BIGINT UNSIGNED NOT NULL,
  created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_dst_unit (institute_id, trade_unit_id, status),
  CONSTRAINT fk_dst_inst     FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_dst_unit     FOREIGN KEY (institute_id, trade_unit_id) REFERENCES trade_units(institute_id, id),
  CONSTRAINT fk_dst_district FOREIGN KEY (industry_state_id, industry_district_id) REFERENCES districts(state_id, id),
  CONSTRAINT fk_dst_state    FOREIGN KEY (industry_state_id) REFERENCES states(id),
  CONSTRAINT fk_dst_file     FOREIGN KEY (organization_id, mou_file_id) REFERENCES files(organization_id, id),
  CONSTRAINT fk_dst_by       FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_dst_ojt_plan FOREIGN KEY (organization_id, ojt_plan_file_id) REFERENCES files(organization_id, id),
  -- Clause 4.3(vii): MoU at least 3 years (engineering) or 2 years (non-engineering)
  CONSTRAINT chk_dst_dates   CHECK (mou_end_date >= DATE_ADD(mou_start_date,
                                     INTERVAL (CASE WHEN trade_type = 'ENGINEERING' THEN 3 ELSE 2 END) YEAR) - INTERVAL 1 DAY),
  CONSTRAINT chk_dst_turnover CHECK (status NOT IN ('SUBMITTED','APPROVED')
                                     OR (industry_employees IS NOT NULL AND industry_avg_turnover IS NOT NULL
                                         AND ojt_plan_file_id IS NOT NULL AND mou_file_id IS NOT NULL)),
  CONSTRAINT chk_dst_order   CHECK (status <> 'APPROVED' OR dgt_order_reference IS NOT NULL)
);

-- Institute-level affiliation processes under Affiliation Norms 2025 and later orders
CREATE TABLE institute_affiliation_events (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  event_type             ENUM('NEW_AFFILIATION','ADD_TRADE_UNIT','SHIFTING_LOCATION','NAME_CHANGE','MERGER',
                              'SCVT_TO_NCVET_CONVERSION','DST_CONVERSION','RENEWAL','DE_AFFILIATION',
                              'GRADING','INSPECTION','OTHER') NOT NULL,
  trade_unit_id          BIGINT UNSIGNED NULL,             -- when the event is about one unit
  merged_into_institute_id BIGINT UNSIGNED NULL,           -- MERGER only
  portal_application_no  VARCHAR(80) NULL,                 -- DGT affiliation portal
  applied_on             DATE NULL,
  order_number           VARCHAR(255) NULL,
  order_date             DATE NULL,
  effective_date         DATE NULL,
  old_value              JSON NULL,                        -- e.g. old name / address / grade
  new_value              JSON NULL,
  status                 ENUM('DRAFT','APPLIED','UNDER_INSPECTION','APPROVED','REJECTED','WITHDRAWN') NOT NULL DEFAULT 'DRAFT',
  remarks                VARCHAR(500) NULL,
  order_file_id          BIGINT UNSIGNED NULL,
  created_by             BIGINT UNSIGNED NOT NULL,
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_aff_event (institute_id, event_type, status),
  CONSTRAINT fk_iae_inst   FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_iae_unit   FOREIGN KEY (institute_id, trade_unit_id) REFERENCES trade_units(institute_id, id),
  CONSTRAINT fk_iae_merge  FOREIGN KEY (organization_id, merged_into_institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_iae_file   FOREIGN KEY (organization_id, order_file_id) REFERENCES files(organization_id, id),
  CONSTRAINT fk_iae_by     FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT chk_iae_approved CHECK (status <> 'APPROVED' OR (order_number IS NOT NULL AND order_date IS NOT NULL)),
  CONSTRAINT chk_iae_merger   CHECK ((event_type = 'MERGER') = (merged_into_institute_id IS NOT NULL))
);


-- Documents and logs an ITI must keep (Affiliation Norms 2025, Chapter 10 and Annexure 17)
CREATE TABLE institute_compliance_records (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NOT NULL,
  institute_id     BIGINT UNSIGNED NOT NULL,
  record_type      ENUM('WATER_QUALITY_TEST','WATER_DISINFECTION_LOG','EVACUATION_DRILL','EVACUATION_TEAM_TRAINING',
                        'STRUCTURAL_AUDIT','STRUCTURAL_SAFETY_CERTIFICATE','FIRE_SAFETY_CERTIFICATE','LAND_LEASE_DEED',
                        'ELECTRICITY_BILL','STAFF_SALARY_PROOF','GEO_TAGGED_PHOTOS','OTHER') NOT NULL,
  title            VARCHAR(200) NOT NULL,
  record_date      DATE NOT NULL,
  valid_until      DATE NULL,                             -- e.g. lease deed, fire certificate
  next_due_date    DATE NULL,                             -- e.g. water test every three months
  issued_by        VARCHAR(200) NULL,
  file_id          BIGINT UNSIGNED NULL,
  remarks          VARCHAR(500) NULL,
  created_by       BIGINT UNSIGNED NOT NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_compliance_due (institute_id, record_type, next_due_date),
  CONSTRAINT fk_icr_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_icr_file FOREIGN KEY (organization_id, file_id) REFERENCES files(organization_id, id),
  CONSTRAINT fk_icr_by   FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT chk_icr_dates CHECK (valid_until IS NULL OR valid_until >= record_date)
);

-- DGT grading score per academic year (used for adding units, renewal, and admitting private candidates)
CREATE TABLE institute_gradings (
  organization_id     BIGINT UNSIGNED NOT NULL,
  institute_id        BIGINT UNSIGNED NOT NULL,
  academic_session_id BIGINT UNSIGNED NOT NULL,
  grading_score       DECIMAL(4,2) NOT NULL,
  source_reference    VARCHAR(255) NOT NULL,
  recorded_by         BIGINT UNSIGNED NOT NULL,
  recorded_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (institute_id, academic_session_id),
  CONSTRAINT fk_ig_inst    FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_ig_session FOREIGN KEY (academic_session_id) REFERENCES academic_sessions(id),
  CONSTRAINT fk_ig_by      FOREIGN KEY (recorded_by) REFERENCES users(id),
  CONSTRAINT chk_ig_score  CHECK (grading_score >= 0)
);


-- =====================================================================
-- F. STUDENT & ADMISSION
-- =====================================================================

-- A student belongs to the organization, so a transfer between its ITIs keeps one record
CREATE TABLE students (
  id                 BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id    BIGINT UNSIGNED NOT NULL,
  home_institute_id  BIGINT UNSIGNED NOT NULL,            -- ITI that first admitted the student
  student_code       VARCHAR(40) NOT NULL,
  full_name          VARCHAR(99) NOT NULL,               -- SIDH: under 100 characters
  full_name_hi       VARCHAR(150) NULL,
  father_name        VARCHAR(99) NOT NULL,
  mother_name        VARCHAR(99) NOT NULL,               -- SIDH upload requires it
  guardian_name      VARCHAR(150) NULL,
  guardian_relation  VARCHAR(40) NULL,
  date_of_birth      DATE NOT NULL,
  gender             ENUM('MALE','FEMALE','OTHERS') NOT NULL,      -- SIDH values
  reservation_category_id SMALLINT UNSIGNED NOT NULL,
  is_ews             BOOLEAN NOT NULL DEFAULT FALSE,     -- SIDH EconomicWeakerSection
  is_pwd             BOOLEAN NOT NULL DEFAULT FALSE,
  pwd_category       ENUM('BLIND','DEAF','MOTOR_DISABILITY','MENTAL_DISABILITY') NULL,  -- SIDH values
  -- The five values SIDH accepts for highest qualification
  sidh_highest_qualification ENUM('8TH','10TH','12TH','DIPLOMA','GRADUATE_AND_ABOVE') NOT NULL,
  tenth_subjects     ENUM('SCIENCE_MATHS','VOCATIONAL','OTHER') NULL,  -- class 10 subjects, from the marksheet
  -- Aadhaar is kept only as an encrypted vault reference plus last 4 digits
  aadhaar_vault_ref  VARCHAR(64) NULL,
  aadhaar_last4      CHAR(4) NULL,
  apaar_id           VARCHAR(20) NULL,
  apaar_consent_at   DATETIME NULL,
  mobile             VARCHAR(15) NOT NULL,
  email              VARCHAR(191) NULL,
  address_line       VARCHAR(255) NOT NULL,
  village_city       VARCHAR(150) NOT NULL,
  district_id        INT UNSIGNED NOT NULL,
  state_id           SMALLINT UNSIGNED NOT NULL,
  pin_code           CHAR(6) NOT NULL,
  domicile_state_id  SMALLINT UNSIGNED NULL,             -- e.g. Bihar residence for reservation / eligibility
  photo_file_id      BIGINT UNSIGNED NULL,
  signature_file_id  BIGINT UNSIGNED NULL,
  portal_user_id     BIGINT UNSIGNED NULL,                -- trainee login
  created_by         BIGINT UNSIGNED NOT NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_student_code (organization_id, student_code),
  UNIQUE KEY uq_student_aadhaar (organization_id, aadhaar_vault_ref),
  UNIQUE KEY uq_student_apaar (apaar_id),
  UNIQUE KEY uq_student_portal_user (portal_user_id),
  UNIQUE KEY uq_student_tenant (organization_id, id),
  KEY idx_student_name (organization_id, full_name),
  -- SIDH rejects a mobile number shared with another trainee
  UNIQUE KEY uq_student_mobile (organization_id, mobile),
  UNIQUE KEY uq_student_email (organization_id, email),
  CONSTRAINT fk_student_inst     FOREIGN KEY (organization_id, home_institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_student_category FOREIGN KEY (reservation_category_id) REFERENCES reservation_categories(id),
  CONSTRAINT fk_student_district FOREIGN KEY (state_id, district_id) REFERENCES districts(state_id, id),
  CONSTRAINT fk_student_state    FOREIGN KEY (state_id) REFERENCES states(id),
  CONSTRAINT fk_student_domicile FOREIGN KEY (domicile_state_id) REFERENCES states(id),
  CONSTRAINT fk_student_photo    FOREIGN KEY (organization_id, photo_file_id) REFERENCES files(organization_id, id),
  CONSTRAINT fk_student_sign     FOREIGN KEY (organization_id, signature_file_id) REFERENCES files(organization_id, id),
  CONSTRAINT fk_student_portal   FOREIGN KEY (portal_user_id) REFERENCES users(id),
  CONSTRAINT fk_student_by       FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT chk_student_pin     CHECK (pin_code REGEXP '^[0-9]{6}$'),
  CONSTRAINT chk_student_aadhaar CHECK (aadhaar_last4 IS NULL OR aadhaar_last4 REGEXP '^[0-9]{4}$'),
  CONSTRAINT chk_student_mobile  CHECK (mobile REGEXP '^[1-9][0-9]{9}$'),   -- 10 digits, no +91 / 0
  CONSTRAINT chk_student_pwd     CHECK ((is_pwd = TRUE) = (pwd_category IS NOT NULL))
);

CREATE TABLE student_qualifications (
  id                 BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id    BIGINT UNSIGNED NOT NULL,
  student_id         BIGINT UNSIGNED NOT NULL,
  level              ENUM('8TH','10TH','12TH','ITI','DIPLOMA','GRADUATE','OTHER') NOT NULL,
  board_university   VARCHAR(200) NOT NULL,
  institution_name   VARCHAR(200) NULL,
  passing_year       SMALLINT UNSIGNED NOT NULL,
  roll_number        VARCHAR(50) NULL,
  result_type        ENUM('MARKS','CGPA','GRADE') NOT NULL,
  marks_obtained     DECIMAL(7,2) NULL,
  max_marks          DECIMAL(7,2) NULL,
  cgpa               DECIMAL(4,2) NULL,
  grade              VARCHAR(10) NULL,
  percentage         DECIMAL(5,2) NULL,                    -- as computed / declared
  certificate_file_id BIGINT UNSIGNED NULL,
  verified_by        BIGINT UNSIGNED NULL,
  verified_at        DATETIME NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_student_qual (student_id, level, passing_year),
  CONSTRAINT fk_qual_student FOREIGN KEY (organization_id, student_id) REFERENCES students(organization_id, id),
  CONSTRAINT fk_qual_file    FOREIGN KEY (organization_id, certificate_file_id) REFERENCES files(organization_id, id),
  CONSTRAINT fk_qual_by      FOREIGN KEY (verified_by) REFERENCES users(id),
  CONSTRAINT chk_qual_marks  CHECK (result_type <> 'MARKS' OR (marks_obtained IS NOT NULL AND max_marks > 0 AND marks_obtained <= max_marks)),
  CONSTRAINT chk_qual_cgpa   CHECK (result_type <> 'CGPA' OR cgpa IS NOT NULL)
);

CREATE TABLE student_documents (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NOT NULL,
  student_id       BIGINT UNSIGNED NOT NULL,
  doc_type         ENUM('PHOTO','SIGNATURE','AADHAAR','CASTE','INCOME','RESIDENCE','EWS',
                        'PWD','MARKSHEET','TC','MIGRATION','OTHER') NOT NULL,
  document_number  VARCHAR(100) NULL,
  issued_by        VARCHAR(150) NULL,
  issue_date       DATE NULL,
  file_id          BIGINT UNSIGNED NOT NULL,
  status           ENUM('UPLOADED','VERIFIED','REJECTED') NOT NULL DEFAULT 'UPLOADED',
  remarks          VARCHAR(255) NULL,
  verified_by      BIGINT UNSIGNED NULL,
  verified_at      DATETIME NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_student_doc (student_id, doc_type),
  CONSTRAINT fk_sdoc_student FOREIGN KEY (organization_id, student_id) REFERENCES students(organization_id, id),
  CONSTRAINT fk_sdoc_file    FOREIGN KEY (organization_id, file_id) REFERENCES files(organization_id, id),
  CONSTRAINT fk_sdoc_by      FOREIGN KEY (verified_by) REFERENCES users(id)
);

CREATE TABLE admissions (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  student_id             BIGINT UNSIGNED NOT NULL,
  batch_id               BIGINT UNSIGNED NOT NULL,
  application_number     VARCHAR(60) NOT NULL,
  state_reg_number       VARCHAR(40) NULL,                -- SIDH StateRegNumber, alphanumeric, unique
  trainee_type           ENUM('REGULAR','PRIVATE') NOT NULL DEFAULT 'REGULAR',  -- SIDH TraineeType
  application_date       DATE NOT NULL,
  admission_date         DATE NULL,                       -- set on approval; drives fee structure
  -- Bihar: Govt ITIs admit through ITICAT; private ITI enrollment is done by the Directorate of Training
  admission_mode         ENUM('MERIT','ITICAT','COUNSELLING','DIRECTORATE_ENROLLMENT','DIRECT','MANAGEMENT') NOT NULL,
  iticat_roll_number     VARCHAR(40) NULL,
  merit_rank             INT UNSIGNED NULL,
  seat_category_id       SMALLINT UNSIGNED NOT NULL,       -- seat allotted under
  horizontal_quota_id    SMALLINT UNSIGNED NULL,           -- ex-servicemen / disabled ... if allotted under one
  seat_pool              ENUM('DISTRICT','OPEN','DIRECT','MANAGEMENT','NOT_APPLICABLE','STATE','OTHER_STATE') NOT NULL DEFAULT 'NOT_APPLICABLE',  -- DISTRICT/OPEN: Bihar
  counselling_round      ENUM('ONLINE','MOP_UP','SPOT','NOT_APPLICABLE','ROUND_1','ROUND_2','ROUND_3','ROUND_4','ROUND_5','ROUND_6') NOT NULL DEFAULT 'NOT_APPLICABLE',
  allotment_reference    VARCHAR(80) NULL,                 -- BCECEB allotment letter / number
  seat_district_id       INT UNSIGNED NULL,                -- district whose 75% district seats were used
  medical_fit_on         DATE NULL,                        -- needed where state_admission_policies.medical_rule says so
  medical_certificate_file_id BIGINT UNSIGNED NULL,
  status                 ENUM('DRAFT','SUBMITTED','UNDER_REVIEW','RETURNED','APPROVED','REJECTED','CANCELLED')
                         NOT NULL DEFAULT 'DRAFT',
  reviewed_by            BIGINT UNSIGNED NULL,
  reviewed_at            DATETIME NULL,
  review_remarks         VARCHAR(500) NULL,
  created_by             BIGINT UNSIGNED NOT NULL,
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_application_number (institute_id, application_number),
  -- One open admission per ITICAT roll number and year, and per state registration number; a rejected or
  -- cancelled admission gives its numbers free, so the applicant can be entered again
  live_iticat_roll       VARCHAR(40) GENERATED ALWAYS AS
                         (CASE WHEN status NOT IN ('REJECTED','CANCELLED') THEN iticat_roll_number END) STORED,
  application_year       SMALLINT UNSIGNED GENERATED ALWAYS AS (YEAR(application_date)) STORED,
  live_state_reg_number  VARCHAR(40) GENERATED ALWAYS AS
                         (CASE WHEN status NOT IN ('REJECTED','CANCELLED') THEN state_reg_number END) STORED,
  UNIQUE KEY uq_iticat_roll (institute_id, application_year, live_iticat_roll),
  UNIQUE KEY uq_state_reg_number (live_state_reg_number),
  UNIQUE KEY uq_admission_tenant (institute_id, id),
  UNIQUE KEY uq_admission_student (institute_id, id, student_id),
  KEY idx_admission_batch_status (institute_id, batch_id, status),
  CONSTRAINT fk_adm_inst     FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_adm_student  FOREIGN KEY (organization_id, student_id) REFERENCES students(organization_id, id),
  CONSTRAINT fk_adm_batch    FOREIGN KEY (institute_id, batch_id) REFERENCES batches(institute_id, id),
  CONSTRAINT fk_adm_category FOREIGN KEY (seat_category_id) REFERENCES reservation_categories(id),
  CONSTRAINT fk_adm_hquota   FOREIGN KEY (horizontal_quota_id) REFERENCES horizontal_quotas(id),
  CONSTRAINT fk_adm_seat_district FOREIGN KEY (seat_district_id) REFERENCES districts(id),
  CONSTRAINT fk_adm_medical  FOREIGN KEY (organization_id, medical_certificate_file_id) REFERENCES files(organization_id, id),
  CONSTRAINT chk_adm_district_pool CHECK (seat_pool <> 'DISTRICT' OR seat_district_id IS NOT NULL),
  CONSTRAINT chk_adm_counselling CHECK ((admission_mode NOT IN ('ITICAT','COUNSELLING') OR counselling_round <> 'NOT_APPLICABLE')
                                        AND (admission_mode <> 'ITICAT' OR seat_pool IN ('DISTRICT','OPEN'))),
  CONSTRAINT fk_adm_reviewer FOREIGN KEY (reviewed_by) REFERENCES users(id),
  CONSTRAINT fk_adm_by       FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT chk_adm_approved CHECK (status <> 'APPROVED' OR (admission_date IS NOT NULL AND reviewed_by IS NOT NULL)),
  CONSTRAINT chk_adm_iticat  CHECK (admission_mode <> 'ITICAT' OR iticat_roll_number IS NOT NULL),
  CONSTRAINT chk_adm_state_reg CHECK (state_reg_number IS NULL OR state_reg_number REGEXP '^[A-Za-z0-9]+$')
);

CREATE TABLE admission_status_history (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NOT NULL,
  institute_id     BIGINT UNSIGNED NOT NULL,
  admission_id     BIGINT UNSIGNED NOT NULL,
  from_status      VARCHAR(20) NULL,
  to_status        VARCHAR(20) NOT NULL,
  remarks          VARCHAR(500) NULL,
  changed_by       BIGINT UNSIGNED NULL,                  -- NULL = trainee portal
  changed_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_adm_hist (institute_id, admission_id, changed_at),
  CONSTRAINT fk_admh_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_admh_adm  FOREIGN KEY (institute_id, admission_id) REFERENCES admissions(institute_id, id),
  CONSTRAINT fk_admh_by   FOREIGN KEY (changed_by) REFERENCES users(id)
);

-- The trainee's live place in a batch; created from an approved admission
CREATE TABLE enrollments (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  admission_id           BIGINT UNSIGNED NOT NULL,
  student_id             BIGINT UNSIGNED NOT NULL,
  batch_id               BIGINT UNSIGNED NOT NULL,
  current_course_year    TINYINT UNSIGNED NOT NULL DEFAULT 1,
  prn                    VARCHAR(30) NULL,                -- from SIDH / NCVT MIS after verification
  -- DEACTIVATED = no PRN by the intake's PRN cut-off; SIDH deactivates such records
  status                 ENUM('PROVISIONAL','ACTIVE','COMPLETED','WITHDRAWN','CANCELLED','TRANSFERRED_OUT','DEACTIVATED')
                         NOT NULL DEFAULT 'PROVISIONAL',
  enrolled_at            DATETIME NOT NULL,
  confirmed_at           DATETIME NULL,
  confirmed_by           BIGINT UNSIGNED NULL,
  ended_at               DATETIME NULL,
  ended_by               BIGINT UNSIGNED NULL,
  ended_reason           VARCHAR(255) NULL,
  seat_released          BOOLEAN NOT NULL DEFAULT FALSE,
  -- Registration expires after 1 regular + 3 supplementary attempts, or 1.5 years after training,
  -- whichever is earlier (State notification citing DGT); set by the API from the training end date
  aitt_registration_expires_on DATE NULL,
  transferred_from_enrollment_id BIGINT UNSIGNED NULL,    -- may be another ITI of the same organization
  created_by             BIGINT UNSIGNED NOT NULL,
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  -- A student can be live in only one enrollment across the whole platform
  live_student_id        BIGINT UNSIGNED GENERATED ALWAYS AS
                         (CASE WHEN status IN ('PROVISIONAL','ACTIVE') THEN student_id END) STORED,
  -- The PRN is permanent: it moves on with a transfer and stays readable on the enrollment that was left
  current_prn            VARCHAR(30) GENERATED ALWAYS AS
                         (CASE WHEN status <> 'TRANSFERRED_OUT' THEN prn END) STORED,
  UNIQUE KEY uq_enrollment_admission (institute_id, admission_id),
  UNIQUE KEY uq_enrollment_prn (current_prn),
  UNIQUE KEY uq_enrollment_live (live_student_id),
  UNIQUE KEY uq_enrollment_tenant (institute_id, id),
  UNIQUE KEY uq_enrollment_org (organization_id, id),
  KEY idx_enrollment_batch (institute_id, batch_id, status),
  CONSTRAINT fk_enr_inst      FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_enr_admission FOREIGN KEY (institute_id, admission_id, student_id) REFERENCES admissions(institute_id, id, student_id),
  CONSTRAINT fk_enr_batch     FOREIGN KEY (institute_id, batch_id) REFERENCES batches(institute_id, id),
  CONSTRAINT fk_enr_transfer  FOREIGN KEY (organization_id, transferred_from_enrollment_id) REFERENCES enrollments(organization_id, id),
  CONSTRAINT fk_enr_confirmed FOREIGN KEY (confirmed_by) REFERENCES users(id),
  CONSTRAINT fk_enr_ended     FOREIGN KEY (ended_by) REFERENCES users(id),
  CONSTRAINT fk_enr_by        FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT chk_enr_year     CHECK (current_course_year IN (1, 2)),
  CONSTRAINT chk_enr_end      CHECK ((status IN ('PROVISIONAL','ACTIVE') AND ended_at IS NULL AND ended_reason IS NULL)
                                  OR (status NOT IN ('PROVISIONAL','ACTIVE') AND ended_at IS NOT NULL AND ended_by IS NOT NULL AND ended_reason IS NOT NULL)),
  CONSTRAINT chk_enr_confirm  CHECK (status NOT IN ('ACTIVE','COMPLETED') OR (confirmed_at IS NOT NULL AND prn IS NOT NULL))
);

CREATE TABLE enrollment_status_history (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NOT NULL,
  institute_id     BIGINT UNSIGNED NOT NULL,
  enrollment_id    BIGINT UNSIGNED NOT NULL,
  from_status      VARCHAR(20) NULL,
  to_status        VARCHAR(20) NOT NULL,
  from_course_year TINYINT UNSIGNED NULL,
  to_course_year   TINYINT UNSIGNED NULL,
  reason           VARCHAR(255) NULL,
  changed_by       BIGINT UNSIGNED NOT NULL,
  changed_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_enr_hist (institute_id, enrollment_id, changed_at),
  CONSTRAINT fk_enrh_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_enrh_enr  FOREIGN KEY (institute_id, enrollment_id) REFERENCES enrollments(institute_id, id),
  CONSTRAINT fk_enrh_by   FOREIGN KEY (changed_by) REFERENCES users(id)
);


-- =====================================================================
-- F2. REGULATORY: TRAINEE VERIFICATION, ATTENDANCE, FORMATIVE ASSESSMENT
-- =====================================================================

-- SIDH trainee verification that yields the PRN (Aadhaar e-KYC, APAAR, or Non-Aadhaar via a Nodal ITI)
CREATE TABLE trainee_verifications (
  id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id       BIGINT UNSIGNED NOT NULL,
  institute_id          BIGINT UNSIGNED NOT NULL,
  enrollment_id         BIGINT UNSIGNED NOT NULL,
  attempt_no            TINYINT UNSIGNED NOT NULL,
  method                ENUM('AADHAAR','APAAR','NON_AADHAAR') NOT NULL,
  -- Nodal ITI may belong to another organization or to none in this ERP, so keep its MIS code
  nodal_iti_mis_code    VARCHAR(30) NULL,
  non_aadhaar_reason    VARCHAR(255) NULL,
  -- Consent form must be collected before Aadhaar e-KYC; refusing APAAR / Aadhaar never blocks verification
  consent_collected_at  DATETIME NULL,
  consent_file_id       BIGINT UNSIGNED NULL,
  status                ENUM('PENDING','VERIFIED','FAILED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  prn_issued            VARCHAR(30) NULL,
  failure_reason        VARCHAR(255) NULL,
  initiated_by          BIGINT UNSIGNED NOT NULL,
  initiated_at          DATETIME NOT NULL,
  completed_at          DATETIME NULL,
  UNIQUE KEY uq_verification_attempt (institute_id, enrollment_id, attempt_no),
  CONSTRAINT fk_tv_institute FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_tv_enr  FOREIGN KEY (institute_id, enrollment_id) REFERENCES enrollments(institute_id, id),
  CONSTRAINT fk_tv_by   FOREIGN KEY (initiated_by) REFERENCES users(id),
  CONSTRAINT fk_tv_consent FOREIGN KEY (organization_id, consent_file_id) REFERENCES files(organization_id, id),
  CONSTRAINT chk_tv_consent  CHECK (method = 'NON_AADHAAR' OR status IN ('PENDING','CANCELLED') OR consent_collected_at IS NOT NULL),
  CONSTRAINT chk_tv_nodal    CHECK (method <> 'NON_AADHAAR' OR (nodal_iti_mis_code IS NOT NULL AND non_aadhaar_reason IS NOT NULL)),
  CONSTRAINT chk_tv_verified CHECK (status <> 'VERIFIED' OR (prn_issued IS NOT NULL AND completed_at IS NOT NULL))
);

-- Working days of a batch course year (holidays excluded); the attendance denominator.
-- States may decide how working days are counted, so the ITI records them explicitly.
CREATE TABLE batch_working_days (
  organization_id       BIGINT UNSIGNED NOT NULL,
  institute_id          BIGINT UNSIGNED NOT NULL,
  batch_course_year_id  BIGINT UNSIGNED NOT NULL,
  work_date             DATE NOT NULL,
  day_type              ENUM('WORKING','HOLIDAY','EXAM','OJT') NOT NULL DEFAULT 'WORKING',
  remarks               VARCHAR(150) NULL,
  PRIMARY KEY (institute_id, batch_course_year_id, work_date),
  CONSTRAINT fk_bwd_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_bwd_bcy  FOREIGN KEY (institute_id, batch_course_year_id) REFERENCES batch_course_years(institute_id, id)
);

-- Daily attendance per trainee
CREATE TABLE trainee_attendance (
  organization_id       BIGINT UNSIGNED NOT NULL,
  institute_id          BIGINT UNSIGNED NOT NULL,
  enrollment_id         BIGINT UNSIGNED NOT NULL,
  batch_course_year_id  BIGINT UNSIGNED NOT NULL,
  attendance_date       DATE NOT NULL,
  status                ENUM('PRESENT','ABSENT','LEAVE','HALF_DAY','OJT_PRESENT') NOT NULL,
  marked_by             BIGINT UNSIGNED NOT NULL,
  marked_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  correction_reason     VARCHAR(255) NULL,                 -- required when edited after the day
  PRIMARY KEY (institute_id, enrollment_id, attendance_date),
  KEY idx_attendance_bcy_date (institute_id, batch_course_year_id, attendance_date),
  CONSTRAINT fk_att_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_att_enr  FOREIGN KEY (institute_id, enrollment_id) REFERENCES enrollments(institute_id, id),
  CONSTRAINT fk_att_day  FOREIGN KEY (institute_id, batch_course_year_id, attendance_date)
                         REFERENCES batch_working_days(institute_id, batch_course_year_id, work_date),
  CONSTRAINT fk_att_by   FOREIGN KEY (marked_by) REFERENCES users(id)
);

-- Monthly totals, for ITIs that keep a paper register and enter only month totals
CREATE TABLE trainee_attendance_monthly (
  organization_id       BIGINT UNSIGNED NOT NULL,
  institute_id          BIGINT UNSIGNED NOT NULL,
  enrollment_id         BIGINT UNSIGNED NOT NULL,
  batch_course_year_id  BIGINT UNSIGNED NOT NULL,
  month_start           DATE NOT NULL,                     -- first day of the month
  working_days          TINYINT UNSIGNED NOT NULL,
  present_days          DECIMAL(4,1) NOT NULL,
  entered_by            BIGINT UNSIGNED NOT NULL,
  entered_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (institute_id, enrollment_id, batch_course_year_id, month_start),
  CONSTRAINT fk_attm_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_attm_enr  FOREIGN KEY (institute_id, enrollment_id) REFERENCES enrollments(institute_id, id),
  CONSTRAINT fk_attm_bcy  FOREIGN KEY (institute_id, batch_course_year_id) REFERENCES batch_course_years(institute_id, id),
  CONSTRAINT fk_attm_by   FOREIGN KEY (entered_by) REFERENCES users(id),
  CONSTRAINT chk_attm_days  CHECK (present_days >= 0 AND present_days <= working_days),
  CONSTRAINT chk_attm_month CHECK (DAYOFMONTH(month_start) = 1)
);

-- Extra classes to make up an attendance shortage (allowed above the makeup floor of the exam cycle)
CREATE TABLE attendance_makeups (
  id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id       BIGINT UNSIGNED NOT NULL,
  institute_id          BIGINT UNSIGNED NOT NULL,
  enrollment_id         BIGINT UNSIGNED NOT NULL,
  batch_course_year_id  BIGINT UNSIGNED NOT NULL,
  exam_cycle_id         BIGINT UNSIGNED NOT NULL,
  attendance_pct_before DECIMAL(5,2) NOT NULL,
  makeup_days           DECIMAL(4,1) NOT NULL,
  from_date             DATE NOT NULL,
  to_date               DATE NOT NULL,
  remarks               VARCHAR(255) NULL,
  status                ENUM('PLANNED','COMPLETED','CANCELLED') NOT NULL DEFAULT 'PLANNED',
  approved_by           BIGINT UNSIGNED NOT NULL,          -- Principal
  created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_makeup (institute_id, enrollment_id, exam_cycle_id, batch_course_year_id),
  CONSTRAINT fk_mk_inst  FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_mk_enr   FOREIGN KEY (institute_id, enrollment_id) REFERENCES enrollments(institute_id, id),
  CONSTRAINT fk_mk_bcy   FOREIGN KEY (institute_id, batch_course_year_id) REFERENCES batch_course_years(institute_id, id),
  CONSTRAINT fk_mk_cycle FOREIGN KEY (exam_cycle_id) REFERENCES exam_cycles(id),
  CONSTRAINT fk_mk_by    FOREIGN KEY (approved_by) REFERENCES users(id),
  CONSTRAINT chk_mk_days  CHECK (makeup_days > 0),
  CONSTRAINT chk_mk_dates CHECK (to_date >= from_date)
);

-- Formative (sessional) assessment marks; their total out of fa_max_marks decides exam eligibility
CREATE TABLE formative_assessment_marks (
  id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id       BIGINT UNSIGNED NOT NULL,
  institute_id          BIGINT UNSIGNED NOT NULL,
  enrollment_id         BIGINT UNSIGNED NOT NULL,
  batch_course_year_id  BIGINT UNSIGNED NOT NULL,
  trade_subject_id      BIGINT UNSIGNED NULL,              -- NULL when entered as one total
  assessment_component  VARCHAR(80) NOT NULL,              -- as in the trade's assessment scheme
  -- DST: formative assessment is done by the ITI and the industry partner with equal weightage
  assessed_by_party     ENUM('ITI','INDUSTRY') NOT NULL DEFAULT 'ITI',
  max_marks             DECIMAL(6,2) NOT NULL,
  marks_obtained        DECIMAL(6,2) NOT NULL,
  assessed_on           DATE NULL,
  assessed_by_staff_id  BIGINT UNSIGNED NULL,
  entered_by            BIGINT UNSIGNED NOT NULL,
  locked_at             DATETIME NULL,                     -- after upload to SIDH
  created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_fa_component (institute_id, enrollment_id, batch_course_year_id, assessment_component, assessed_by_party),
  CONSTRAINT fk_fa_inst    FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_fa_enr     FOREIGN KEY (institute_id, enrollment_id) REFERENCES enrollments(institute_id, id),
  CONSTRAINT fk_fa_bcy     FOREIGN KEY (institute_id, batch_course_year_id) REFERENCES batch_course_years(institute_id, id),
  CONSTRAINT fk_fa_subject FOREIGN KEY (trade_subject_id) REFERENCES trade_subjects(id),
  CONSTRAINT fk_fa_staff   FOREIGN KEY (institute_id, assessed_by_staff_id) REFERENCES staff_members(institute_id, id),
  CONSTRAINT fk_fa_by      FOREIGN KEY (entered_by) REFERENCES users(id),
  CONSTRAINT chk_fa_marks  CHECK (max_marks > 0 AND marks_obtained >= 0 AND marks_obtained <= max_marks)
);

-- CBT / practical exam fee paid by the ITI on SIDH (usually one transaction for many trainees)
CREATE TABLE exam_fee_payments (
  id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id       BIGINT UNSIGNED NOT NULL,
  institute_id          BIGINT UNSIGNED NOT NULL,
  exam_cycle_id         BIGINT UNSIGNED NOT NULL,
  fee_type              ENUM('CBT','PRACTICAL') NOT NULL,
  payer_type            ENUM('ITI','TRAINEE') NOT NULL DEFAULT 'ITI',
  -- NIMI bulk deposit is valid only for Government ITIs without online payment (checked by the API)
  payment_channel       ENUM('SIDH_ONLINE','NIMI_BULK_DEPOSIT') NOT NULL DEFAULT 'SIDH_ONLINE',
  sidh_transaction_ref  VARCHAR(100) NOT NULL,
  total_amount          DECIMAL(12,2) NOT NULL,
  paid_on               DATE NOT NULL,
  paid_by               BIGINT UNSIGNED NOT NULL,
  receipt_file_id       BIGINT UNSIGNED NULL,
  created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_exam_fee_txn (institute_id, sidh_transaction_ref),
  UNIQUE KEY uq_exam_fee_tenant (institute_id, id),
  CONSTRAINT fk_efp_inst  FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_efp_cycle FOREIGN KEY (exam_cycle_id) REFERENCES exam_cycles(id),
  CONSTRAINT fk_efp_by    FOREIGN KEY (paid_by) REFERENCES users(id),
  CONSTRAINT fk_efp_file  FOREIGN KEY (organization_id, receipt_file_id) REFERENCES files(organization_id, id),
  CONSTRAINT chk_efp_amount CHECK (total_amount > 0 OR (fee_type = 'PRACTICAL' AND total_amount = 0)),
  CONSTRAINT chk_efp_proof  CHECK (payment_channel <> 'NIMI_BULK_DEPOSIT' OR receipt_file_id IS NOT NULL)
);

CREATE TABLE exam_fee_payment_items (
  id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institute_id          BIGINT UNSIGNED NOT NULL,
  exam_fee_payment_id   BIGINT UNSIGNED NOT NULL,
  enrollment_id         BIGINT UNSIGNED NOT NULL,
  amount                DECIMAL(10,2) NOT NULL,
  UNIQUE KEY uq_exam_fee_item (exam_fee_payment_id, enrollment_id),
  CONSTRAINT fk_efpi_payment FOREIGN KEY (institute_id, exam_fee_payment_id) REFERENCES exam_fee_payments(institute_id, id),
  CONSTRAINT fk_efpi_enr     FOREIGN KEY (institute_id, enrollment_id) REFERENCES enrollments(institute_id, id),
  CONSTRAINT chk_efpi_amount CHECK (amount >= 0)
);

-- Hall-ticket eligibility per trainee per exam cycle, as computed and as uploaded to SIDH.
-- The figures are a snapshot taken when eligibility is finalised.
CREATE TABLE exam_eligibility (
  id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id       BIGINT UNSIGNED NOT NULL,
  institute_id          BIGINT UNSIGNED NOT NULL,
  enrollment_id         BIGINT UNSIGNED NOT NULL,
  exam_cycle_id         BIGINT UNSIGNED NOT NULL,
  course_year           TINYINT UNSIGNED NOT NULL,
  working_days          SMALLINT UNSIGNED NOT NULL,
  present_days          DECIMAL(5,1) NOT NULL,
  makeup_days           DECIMAL(4,1) NOT NULL DEFAULT 0,
  attendance_pct        DECIMAL(5,2) NOT NULL,
  fa_marks              DECIMAL(6,2) NOT NULL,
  fa_max_marks          DECIMAL(6,2) NOT NULL,             -- from the cycle, or the trade's assessment scheme
  fa_pct                DECIMAL(5,2) NOT NULL,
  learning_hours        SMALLINT UNSIGNED NULL,
  ojt_hours             SMALLINT UNSIGNED NULL,
  cbt_fee_paid          BOOLEAN NOT NULL DEFAULT FALSE,
  practical_fee_paid    BOOLEAN NOT NULL DEFAULT FALSE,
  computed_status       ENUM('ELIGIBLE','ELIGIBLE_WITH_MAKEUP','NOT_ELIGIBLE') NOT NULL,
  not_eligible_reasons  JSON NULL,                         -- ["ATTENDANCE","FA","CBT_FEE"]
  declared_eligible_by  BIGINT UNSIGNED NULL,              -- Principal's declaration (makeup cases)
  declared_at           DATETIME NULL,
  sidh_uploaded_at      DATETIME NULL,
  hall_ticket_number    VARCHAR(60) NULL,
  finalised_at          DATETIME NULL,
  created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_eligibility (institute_id, enrollment_id, exam_cycle_id, course_year),
  KEY idx_eligibility_cycle (institute_id, exam_cycle_id, computed_status),
  CONSTRAINT fk_el_inst  FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_el_enr   FOREIGN KEY (institute_id, enrollment_id) REFERENCES enrollments(institute_id, id),
  CONSTRAINT fk_el_cycle FOREIGN KEY (exam_cycle_id) REFERENCES exam_cycles(id),
  CONSTRAINT fk_el_by    FOREIGN KEY (declared_eligible_by) REFERENCES users(id),
  CONSTRAINT chk_el_year CHECK (course_year IN (1, 2)),
  CONSTRAINT chk_el_pct  CHECK (attendance_pct BETWEEN 0 AND 100 AND fa_pct BETWEEN 0 AND 100
                              AND fa_marks <= fa_max_marks AND present_days <= working_days),
  CONSTRAINT chk_el_makeup CHECK (computed_status <> 'ELIGIBLE_WITH_MAKEUP'
                                  OR (makeup_days > 0 AND declared_eligible_by IS NOT NULL AND declared_at IS NOT NULL)),
  CONSTRAINT chk_el_reasons CHECK (computed_status <> 'NOT_ELIGIBLE' OR not_eligible_reasons IS NOT NULL)
);


-- =====================================================================
-- G. EXAMINATION  (every attempt kept; results never overwritten)
-- =====================================================================

CREATE TABLE exam_attempts (
  id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id     BIGINT UNSIGNED NOT NULL,
  institute_id        BIGINT UNSIGNED NOT NULL,
  enrollment_id       BIGINT UNSIGNED NOT NULL,
  course_year         TINYINT UNSIGNED NOT NULL,
  attempt_no          TINYINT UNSIGNED NOT NULL,
  attempt_type        ENUM('MAIN','SUPPLEMENTARY','RE_EXAM') NOT NULL,
  exam_cycle_id       BIGINT UNSIGNED NOT NULL,
  academic_session_id BIGINT UNSIGNED NOT NULL,           -- exam held in
  exam_roll_number    VARCHAR(40) NULL,
  cbt_centre_name     VARCHAR(200) NULL,                  -- mapped by State Directorate
  practical_centre_name VARCHAR(200) NULL,                -- usually the ITI itself
  total_marks         DECIMAL(7,2) NULL,
  max_marks           DECIMAL(7,2) NULL,
  percentage          DECIMAL(5,2) NULL,
  result              ENUM('PENDING','PASS','FAIL','ABSENT','WITHHELD') NOT NULL DEFAULT 'PENDING',
  result_declared_on  DATE NULL,
  source_reference    VARCHAR(255) NULL,                  -- result order / NCVT MIS
  entered_by          BIGINT UNSIGNED NOT NULL,
  created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_exam_attempt (enrollment_id, course_year, attempt_no),
  UNIQUE KEY uq_exam_attempt_tenant (institute_id, id),
  CONSTRAINT fk_ea_inst    FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_ea_enr     FOREIGN KEY (institute_id, enrollment_id) REFERENCES enrollments(institute_id, id),
  CONSTRAINT fk_ea_session FOREIGN KEY (academic_session_id) REFERENCES academic_sessions(id),
  CONSTRAINT fk_ea_cycle   FOREIGN KEY (exam_cycle_id) REFERENCES exam_cycles(id),
  CONSTRAINT fk_ea_by      FOREIGN KEY (entered_by) REFERENCES users(id),
  CONSTRAINT chk_ea_year   CHECK (course_year IN (1, 2)),
  -- DGT: three supplementary attempts are permitted after the main attempt
  CONSTRAINT chk_ea_attempts CHECK (attempt_no BETWEEN 1 AND 4 AND (attempt_no = 1) = (attempt_type = 'MAIN')),
  CONSTRAINT chk_ea_result CHECK (result IN ('PENDING','ABSENT','WITHHELD') OR result_declared_on IS NOT NULL)
);

CREATE TABLE exam_subject_results (
  id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id   BIGINT UNSIGNED NOT NULL,
  institute_id      BIGINT UNSIGNED NOT NULL,
  exam_attempt_id   BIGINT UNSIGNED NOT NULL,
  trade_subject_id  BIGINT UNSIGNED NOT NULL,
  marks_obtained    DECIMAL(6,2) NULL,
  max_marks         DECIMAL(6,2) NOT NULL,                -- snapshot from trade_subjects
  pass_marks        DECIMAL(6,2) NOT NULL,
  is_absent         BOOLEAN NOT NULL DEFAULT FALSE,     -- no practical marks on SIDH = absent
  marks_source      ENUM('CBT','PRACTICAL_EXAMINER','ITI_OJT_PROJECT','ITI_FORMATIVE') NOT NULL,
  result            ENUM('PASS','FAIL','ABSENT','PENDING') NOT NULL DEFAULT 'PENDING',
  UNIQUE KEY uq_subject_result (exam_attempt_id, trade_subject_id),
  UNIQUE KEY uq_subject_result_tenant (institute_id, id),
  CONSTRAINT fk_esr_inst    FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_esr_attempt FOREIGN KEY (institute_id, exam_attempt_id) REFERENCES exam_attempts(institute_id, id),
  CONSTRAINT fk_esr_subject FOREIGN KEY (trade_subject_id) REFERENCES trade_subjects(id),
  CONSTRAINT chk_esr_marks  CHECK (marks_obtained IS NULL OR (marks_obtained >= 0 AND marks_obtained <= max_marks)),
  CONSTRAINT chk_esr_absent CHECK (is_absent = FALSE OR marks_obtained IS NULL)
);

CREATE TABLE exam_result_corrections (
  id                    BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id       BIGINT UNSIGNED NOT NULL,
  institute_id          BIGINT UNSIGNED NOT NULL,
  exam_subject_result_id BIGINT UNSIGNED NOT NULL,
  old_marks             DECIMAL(6,2) NULL,
  new_marks             DECIMAL(6,2) NULL,
  old_result            VARCHAR(10) NOT NULL,
  new_result            VARCHAR(10) NOT NULL,
  reason                VARCHAR(255) NOT NULL,
  order_reference       VARCHAR(255) NOT NULL,            -- re-evaluation / correction order
  corrected_by          BIGINT UNSIGNED NOT NULL,
  corrected_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_erc_inst   FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_erc_result FOREIGN KEY (institute_id, exam_subject_result_id) REFERENCES exam_subject_results(institute_id, id),
  CONSTRAINT fk_erc_by     FOREIGN KEY (corrected_by) REFERENCES users(id)
);


-- =====================================================================
-- H. CERTIFICATES
-- =====================================================================

CREATE TABLE student_certificates (
  id                   BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id      BIGINT UNSIGNED NOT NULL,
  institute_id         BIGINT UNSIGNED NOT NULL,
  enrollment_id        BIGINT UNSIGNED NOT NULL,
  certificate_type     ENUM('NTC','PROVISIONAL_NTC','MARKSHEET','TC','CHARACTER','BONAFIDE','MIGRATION') NOT NULL,
  course_year          TINYINT UNSIGNED NULL,             -- marksheets
  certificate_number   VARCHAR(80) NULL,                  -- NULL while DRAFT
  issuing_authority_id BIGINT UNSIGNED NOT NULL,
  issue_date           DATE NULL,
  status               ENUM('DRAFT','RECEIVED','ISSUED','HANDED_OVER','CANCELLED') NOT NULL DEFAULT 'DRAFT',
  received_at          DATE NULL,                         -- NTC received from DGT portal / office
  handed_over_to       VARCHAR(150) NULL,
  handed_over_relation VARCHAR(40) NULL,
  handed_over_at       DATETIME NULL,
  file_id              BIGINT UNSIGNED NULL,
  cancel_reason        VARCHAR(255) NULL,
  created_by           BIGINT UNSIGNED NOT NULL,
  created_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at           TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  -- A cancelled certificate (lost, wrong) frees its number for the duplicate copy
  live_certificate_number VARCHAR(80) GENERATED ALWAYS AS
                       (CASE WHEN status <> 'CANCELLED' THEN certificate_number END) STORED,
  UNIQUE KEY uq_cert_live_number (issuing_authority_id, certificate_type, live_certificate_number),
  KEY idx_cert_enrollment (institute_id, enrollment_id, certificate_type),
  CONSTRAINT fk_cert_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_cert_enr  FOREIGN KEY (institute_id, enrollment_id) REFERENCES enrollments(institute_id, id),
  CONSTRAINT fk_cert_auth FOREIGN KEY (issuing_authority_id) REFERENCES certificate_issuing_authorities(id),
  CONSTRAINT fk_cert_file FOREIGN KEY (organization_id, file_id) REFERENCES files(organization_id, id),
  CONSTRAINT fk_cert_by   FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT chk_cert_issued CHECK (status IN ('DRAFT','CANCELLED') OR (certificate_number IS NOT NULL AND issue_date IS NOT NULL)),
  CONSTRAINT chk_cert_handed CHECK (status <> 'HANDED_OVER' OR (handed_over_to IS NOT NULL AND handed_over_at IS NOT NULL))
);


-- =====================================================================
-- I. FEE MANAGEMENT
-- =====================================================================

-- Fee heads are defined once per organization, so head-wise reports work across all its ITIs
CREATE TABLE fee_heads (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NOT NULL,
  head_code        VARCHAR(40) NOT NULL,
  head_name        VARCHAR(150) NOT NULL,
  is_refundable    BOOLEAN NOT NULL DEFAULT FALSE,        -- caution money
  sort_order       SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  status           ENUM('ACTIVE','INACTIVE') NOT NULL DEFAULT 'ACTIVE',
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_fee_head_code (organization_id, head_code),
  UNIQUE KEY uq_fee_head_tenant (organization_id, id),
  CONSTRAINT fk_fee_head_org FOREIGN KEY (organization_id) REFERENCES organizations(id)
);

-- Versioned rate card per (institute, CTS trade).
-- institute_id NULL = organization template that institutes copy from.
-- The version in force on the admission date is pinned to the student account.
CREATE TABLE fee_structures (
  id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id     BIGINT UNSIGNED NOT NULL,
  institute_id        BIGINT UNSIGNED NULL,
  cts_trade_id        BIGINT UNSIGNED NOT NULL,
  reservation_category_id SMALLINT UNSIGNED NULL,         -- NULL = all categories (Bihar Govt ITI fee varies by category)
  structure_code      VARCHAR(50) NOT NULL,
  structure_name      VARCHAR(150) NOT NULL,
  version_no          SMALLINT UNSIGNED NOT NULL,
  effective_from      DATE NOT NULL,
  effective_to        DATE NULL,
  copied_from_id      BIGINT UNSIGNED NULL,
  status              ENUM('DRAFT','ACTIVE','INACTIVE') NOT NULL DEFAULT 'DRAFT',
  created_by          BIGINT UNSIGNED NOT NULL,
  activated_by        BIGINT UNSIGNED NULL,
  activated_at        DATETIME NULL,
  created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  scope_institute_id  BIGINT UNSIGNED GENERATED ALWAYS AS (COALESCE(institute_id, 0)) STORED,
  scope_category_id   SMALLINT UNSIGNED GENERATED ALWAYS AS (COALESCE(reservation_category_id, 0)) STORED,
  UNIQUE KEY uq_fee_structure_version (organization_id, scope_institute_id, cts_trade_id, scope_category_id, version_no),
  UNIQUE KEY uq_fee_structure_code (organization_id, scope_institute_id, structure_code, version_no),
  UNIQUE KEY uq_fee_structure_org (organization_id, id),
  KEY idx_fee_structure_lookup (organization_id, institute_id, cts_trade_id, status, effective_from),
  CONSTRAINT fk_fs_org    FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_fs_inst   FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_fs_trade  FOREIGN KEY (cts_trade_id) REFERENCES cts_trades(id),
  CONSTRAINT fk_fs_category FOREIGN KEY (reservation_category_id) REFERENCES reservation_categories(id),
  CONSTRAINT fk_fs_copy   FOREIGN KEY (organization_id, copied_from_id) REFERENCES fee_structures(organization_id, id),
  CONSTRAINT fk_fs_by     FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_fs_act_by FOREIGN KEY (activated_by) REFERENCES users(id),
  CONSTRAINT chk_fs_version CHECK (version_no > 0),
  CONSTRAINT chk_fs_dates   CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT chk_fs_active  CHECK (status <> 'ACTIVE' OR (activated_by IS NOT NULL AND activated_at IS NOT NULL))
);

-- course_year lets a 2-year trade charge Year 2 fees only when Year 2 starts
CREATE TABLE fee_structure_items (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NOT NULL,
  fee_structure_id BIGINT UNSIGNED NOT NULL,
  fee_head_id      BIGINT UNSIGNED NOT NULL,
  course_year      TINYINT UNSIGNED NOT NULL DEFAULT 1,
  amount           DECIMAL(12,2) NOT NULL,
  UNIQUE KEY uq_fsi (fee_structure_id, fee_head_id, course_year),
  UNIQUE KEY uq_fsi_org (organization_id, id),
  CONSTRAINT fk_fsi_structure FOREIGN KEY (organization_id, fee_structure_id) REFERENCES fee_structures(organization_id, id),
  CONSTRAINT fk_fsi_head      FOREIGN KEY (organization_id, fee_head_id) REFERENCES fee_heads(organization_id, id),
  CONSTRAINT chk_fsi_year     CHECK (course_year IN (1, 2)),
  CONSTRAINT chk_fsi_amount   CHECK (amount >= 0)
);

-- One account per enrollment; batch and session are stored for fast reporting only
CREATE TABLE student_fee_accounts (
  id                  BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id     BIGINT UNSIGNED NOT NULL,
  institute_id        BIGINT UNSIGNED NOT NULL,
  enrollment_id       BIGINT UNSIGNED NOT NULL,
  fee_structure_id    BIGINT UNSIGNED NOT NULL,
  batch_id            BIGINT UNSIGNED NOT NULL,
  academic_session_id BIGINT UNSIGNED NOT NULL,
  account_status      ENUM('OPEN','CLOSED') NOT NULL DEFAULT 'OPEN',
  next_due_date       DATE NULL,
  opening_reason      VARCHAR(255) NULL,                  -- only for late / recovery opening
  created_by          BIGINT UNSIGNED NOT NULL,
  created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_fee_account_enrollment (institute_id, enrollment_id),
  UNIQUE KEY uq_fee_account_tenant (institute_id, id),
  KEY idx_fee_account_report (organization_id, academic_session_id, institute_id),
  KEY idx_fee_account_due (institute_id, account_status, next_due_date),
  CONSTRAINT fk_sfa_inst      FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_sfa_enr       FOREIGN KEY (institute_id, enrollment_id) REFERENCES enrollments(institute_id, id),
  CONSTRAINT fk_sfa_structure FOREIGN KEY (organization_id, fee_structure_id) REFERENCES fee_structures(organization_id, id),
  CONSTRAINT fk_sfa_batch     FOREIGN KEY (institute_id, batch_id) REFERENCES batches(institute_id, id),
  CONSTRAINT fk_sfa_session   FOREIGN KEY (academic_session_id) REFERENCES academic_sessions(id),
  CONSTRAINT fk_sfa_by        FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE student_fee_charges (
  id                       BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id          BIGINT UNSIGNED NOT NULL,
  institute_id             BIGINT UNSIGNED NOT NULL,
  student_fee_account_id   BIGINT UNSIGNED NOT NULL,
  fee_head_id              BIGINT UNSIGNED NOT NULL,
  source_structure_item_id BIGINT UNSIGNED NULL,          -- NULL for manual / fine charges
  batch_course_year_id     BIGINT UNSIGNED NULL,
  course_year              TINYINT UNSIGNED NOT NULL DEFAULT 1,
  charge_type              ENUM('STRUCTURE','LATE_FINE','MISC') NOT NULL DEFAULT 'STRUCTURE',
  description              VARCHAR(255) NULL,
  amount                   DECIMAL(12,2) NOT NULL,
  charged_at               DATETIME NOT NULL,
  created_by               BIGINT UNSIGNED NOT NULL,
  created_at               TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- A structure item is charged to an account only once
  structure_charge_key     BIGINT UNSIGNED GENERATED ALWAYS AS
                           (CASE WHEN charge_type = 'STRUCTURE' THEN source_structure_item_id END) STORED,
  UNIQUE KEY uq_charge_structure_item (student_fee_account_id, structure_charge_key),
  UNIQUE KEY uq_charge_tenant (institute_id, id),
  KEY idx_charge_account (institute_id, student_fee_account_id),
  CONSTRAINT fk_sfc_inst    FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_sfc_account FOREIGN KEY (institute_id, student_fee_account_id) REFERENCES student_fee_accounts(institute_id, id),
  CONSTRAINT fk_sfc_head    FOREIGN KEY (organization_id, fee_head_id) REFERENCES fee_heads(organization_id, id),
  CONSTRAINT fk_sfc_item    FOREIGN KEY (organization_id, source_structure_item_id) REFERENCES fee_structure_items(organization_id, id),
  CONSTRAINT fk_sfc_bcy     FOREIGN KEY (institute_id, batch_course_year_id) REFERENCES batch_course_years(institute_id, id),
  CONSTRAINT fk_sfc_by      FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT chk_sfc_amount CHECK (amount > 0),
  CONSTRAINT chk_sfc_year   CHECK (course_year IN (1, 2)),
  CONSTRAINT chk_sfc_source CHECK (charge_type <> 'STRUCTURE' OR source_structure_item_id IS NOT NULL)
);

CREATE TABLE student_fee_charge_adjustments (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  student_fee_charge_id  BIGINT UNSIGNED NOT NULL,
  adjustment_number      VARCHAR(60) NOT NULL,
  adjustment_type        ENUM('DEBIT','CREDIT') NOT NULL,
  amount                 DECIMAL(12,2) NOT NULL,
  reason                 TEXT NOT NULL,
  status                 ENUM('PENDING','APPROVED','REJECTED') NOT NULL DEFAULT 'PENDING',
  decision_reason        TEXT NULL,
  requested_by           BIGINT UNSIGNED NOT NULL,
  decided_by             BIGINT UNSIGNED NULL,
  decided_at             DATETIME NULL,
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_adjustment_number (institute_id, adjustment_number),
  UNIQUE KEY uq_adjustment_tenant (institute_id, id),
  CONSTRAINT fk_adj_inst   FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_adj_charge FOREIGN KEY (institute_id, student_fee_charge_id) REFERENCES student_fee_charges(institute_id, id),
  CONSTRAINT fk_adj_req    FOREIGN KEY (requested_by) REFERENCES users(id),
  CONSTRAINT fk_adj_dec    FOREIGN KEY (decided_by) REFERENCES users(id),
  CONSTRAINT chk_adj_amount CHECK (amount > 0),
  CONSTRAINT chk_adj_decision CHECK (status = 'PENDING' OR (decided_by IS NOT NULL AND decided_at IS NOT NULL)),
  CONSTRAINT chk_adj_reject   CHECK (status <> 'REJECTED' OR decision_reason IS NOT NULL)
);

CREATE TABLE cash_drawer_sessions (
  id                       BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id          BIGINT UNSIGNED NOT NULL,
  institute_id             BIGINT UNSIGNED NOT NULL,
  opened_by                BIGINT UNSIGNED NOT NULL,
  opened_at                DATETIME NOT NULL,
  opening_balance          DECIMAL(12,2) NOT NULL,
  status                   ENUM('OPEN','CLOSED') NOT NULL DEFAULT 'OPEN',
  closed_by                BIGINT UNSIGNED NULL,
  closed_at                DATETIME NULL,
  expected_closing_balance DECIMAL(12,2) NULL,
  actual_closing_balance   DECIMAL(12,2) NULL,
  difference_amount        DECIMAL(12,2) NULL,
  closing_note             TEXT NULL,
  -- One open drawer per collector per institute
  open_collector_id        BIGINT UNSIGNED GENERATED ALWAYS AS (CASE WHEN status = 'OPEN' THEN opened_by END) STORED,
  UNIQUE KEY uq_open_drawer (institute_id, open_collector_id),
  UNIQUE KEY uq_drawer_tenant (institute_id, id),
  CONSTRAINT fk_cds_inst      FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_cds_opened_by FOREIGN KEY (opened_by) REFERENCES users(id),
  CONSTRAINT fk_cds_closed_by FOREIGN KEY (closed_by) REFERENCES users(id),
  CONSTRAINT chk_cds_opening  CHECK (opening_balance >= 0),
  CONSTRAINT chk_cds_close    CHECK ((status = 'OPEN' AND closed_at IS NULL AND actual_closing_balance IS NULL)
                                  OR (status = 'CLOSED' AND closed_at IS NOT NULL AND closed_by IS NOT NULL
                                      AND expected_closing_balance IS NOT NULL AND actual_closing_balance IS NOT NULL
                                      AND difference_amount = actual_closing_balance - expected_closing_balance
                                      AND (difference_amount = 0 OR closing_note IS NOT NULL)))
);

CREATE TABLE fee_payments (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  student_fee_account_id BIGINT UNSIGNED NOT NULL,
  payment_number         VARCHAR(60) NOT NULL,
  idempotency_key        VARCHAR(100) NOT NULL,
  request_fingerprint    CHAR(64) NULL,
  amount                 DECIMAL(12,2) NOT NULL,
  payment_method         ENUM('CASH','UPI','BANK_TRANSFER','CARD','CHEQUE','DD','OTHER') NOT NULL,
  reference_number       VARCHAR(100) NULL,               -- UTR / cheque no.
  payer_name             VARCHAR(150) NULL,               -- as told at the counter
  payment_date           DATETIME NOT NULL,
  status                 ENUM('POSTED','REVERSED') NOT NULL DEFAULT 'POSTED',
  collected_by           BIGINT UNSIGNED NOT NULL,
  cash_drawer_session_id BIGINT UNSIGNED NULL,
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_payment_number (institute_id, payment_number),
  UNIQUE KEY uq_payment_idempotency (institute_id, idempotency_key),
  UNIQUE KEY uq_payment_tenant (institute_id, id),
  KEY idx_payment_date (institute_id, payment_date),
  KEY idx_payment_reference (institute_id, payment_method, reference_number),
  CONSTRAINT fk_pay_inst    FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_pay_account FOREIGN KEY (institute_id, student_fee_account_id) REFERENCES student_fee_accounts(institute_id, id),
  CONSTRAINT fk_pay_drawer  FOREIGN KEY (institute_id, cash_drawer_session_id) REFERENCES cash_drawer_sessions(institute_id, id),
  CONSTRAINT fk_pay_by      FOREIGN KEY (collected_by) REFERENCES users(id),
  CONSTRAINT chk_pay_amount CHECK (amount > 0),
  CONSTRAINT chk_pay_drawer CHECK ((payment_method = 'CASH') = (cash_drawer_session_id IS NOT NULL)),
  CONSTRAINT chk_pay_ref    CHECK (payment_method = 'CASH' OR reference_number IS NOT NULL)
);

CREATE TABLE fee_payment_allocations (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  fee_payment_id         BIGINT UNSIGNED NOT NULL,
  student_fee_charge_id  BIGINT UNSIGNED NOT NULL,
  allocated_amount       DECIMAL(12,2) NOT NULL,
  UNIQUE KEY uq_payment_charge (fee_payment_id, student_fee_charge_id),
  CONSTRAINT fk_fpa_inst    FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_fpa_payment FOREIGN KEY (institute_id, fee_payment_id) REFERENCES fee_payments(institute_id, id),
  CONSTRAINT fk_fpa_charge  FOREIGN KEY (institute_id, student_fee_charge_id) REFERENCES student_fee_charges(institute_id, id),
  CONSTRAINT chk_fpa_amount CHECK (allocated_amount > 0)
);

-- Immutable receipt snapshot; void keeps the original
CREATE TABLE fee_receipts (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  fee_payment_id         BIGINT UNSIGNED NOT NULL,
  receipt_number         VARCHAR(60) NOT NULL,            -- RCT/{MIS}/{FY}/{000001}
  receipt_book_number    VARCHAR(60) NULL,                -- printed book cross-reference
  received_amount        DECIMAL(12,2) NOT NULL,
  payment_method         VARCHAR(20) NOT NULL,
  payment_reference      VARCHAR(100) NULL,
  student_name_snapshot  VARCHAR(150) NOT NULL,
  trade_snapshot         VARCHAR(150) NOT NULL,
  head_breakup_snapshot  JSON NOT NULL,                   -- [{head, amount}]
  issued_at              DATETIME NOT NULL,
  issued_by              BIGINT UNSIGNED NOT NULL,
  status                 ENUM('ISSUED','VOID') NOT NULL DEFAULT 'ISSUED',
  voided_by              BIGINT UNSIGNED NULL,
  voided_at              DATETIME NULL,
  void_reason            VARCHAR(500) NULL,
  print_count            SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  UNIQUE KEY uq_receipt_number (institute_id, receipt_number),
  UNIQUE KEY uq_receipt_payment (fee_payment_id),
  CONSTRAINT fk_rcpt_inst    FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_rcpt_payment FOREIGN KEY (institute_id, fee_payment_id) REFERENCES fee_payments(institute_id, id),
  CONSTRAINT fk_rcpt_issued  FOREIGN KEY (issued_by) REFERENCES users(id),
  CONSTRAINT fk_rcpt_voided  FOREIGN KEY (voided_by) REFERENCES users(id),
  CONSTRAINT chk_rcpt_amount CHECK (received_amount > 0),
  CONSTRAINT chk_rcpt_void   CHECK ((status = 'ISSUED' AND voided_at IS NULL AND voided_by IS NULL)
                                 OR (status = 'VOID' AND voided_at IS NOT NULL AND voided_by IS NOT NULL AND void_reason IS NOT NULL))
);

CREATE TABLE fee_due_updates (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  student_fee_account_id BIGINT UNSIGNED NOT NULL,
  fee_payment_id         BIGINT UNSIGNED NULL,
  previous_due_date      DATE NULL,
  next_due_date          DATE NULL,
  change_source          ENUM('ACCOUNT_OPEN','PAYMENT','MANUAL','POLICY','SETTLEMENT','REVERSAL',
                              'WAIVER','ADJUSTMENT','YEAR2_CHARGE') NOT NULL,
  reason                 VARCHAR(500) NULL,
  updated_by             BIGINT UNSIGNED NOT NULL,
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_due_account (institute_id, student_fee_account_id, created_at),
  CONSTRAINT fk_fdu_inst    FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_fdu_account FOREIGN KEY (institute_id, student_fee_account_id) REFERENCES student_fee_accounts(institute_id, id),
  CONSTRAINT fk_fdu_payment FOREIGN KEY (institute_id, fee_payment_id) REFERENCES fee_payments(institute_id, id),
  CONSTRAINT fk_fdu_by      FOREIGN KEY (updated_by) REFERENCES users(id)
);

-- A waiver covers the whole account and is split over unpaid charges on approval
CREATE TABLE fee_waivers (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  student_fee_account_id BIGINT UNSIGNED NOT NULL,
  waiver_number          VARCHAR(60) NOT NULL,
  waiver_type            ENUM('CONCESSION','SCHOLARSHIP','HARDSHIP','OTHER') NOT NULL,
  scheme_name            VARCHAR(150) NULL,               -- post-matric scholarship etc.
  amount                 DECIMAL(12,2) NOT NULL,
  reason                 TEXT NOT NULL,
  supporting_file_id     BIGINT UNSIGNED NULL,
  status                 ENUM('PENDING','APPROVED','REJECTED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  decision_reason        TEXT NULL,
  requested_by           BIGINT UNSIGNED NOT NULL,
  decided_by             BIGINT UNSIGNED NULL,
  decided_at             DATETIME NULL,
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_waiver_number (institute_id, waiver_number),
  UNIQUE KEY uq_waiver_tenant (institute_id, id),
  CONSTRAINT fk_wv_inst    FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_wv_account FOREIGN KEY (institute_id, student_fee_account_id) REFERENCES student_fee_accounts(institute_id, id),
  CONSTRAINT fk_wv_file    FOREIGN KEY (organization_id, supporting_file_id) REFERENCES files(organization_id, id),
  CONSTRAINT fk_wv_req     FOREIGN KEY (requested_by) REFERENCES users(id),
  CONSTRAINT fk_wv_dec     FOREIGN KEY (decided_by) REFERENCES users(id),
  CONSTRAINT chk_wv_amount CHECK (amount > 0),
  CONSTRAINT chk_wv_decision CHECK (status IN ('PENDING','CANCELLED') OR (decided_by IS NOT NULL AND decided_at IS NOT NULL)),
  CONSTRAINT chk_wv_reject   CHECK (status <> 'REJECTED' OR decision_reason IS NOT NULL)
);

CREATE TABLE fee_waiver_allocations (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  fee_waiver_id          BIGINT UNSIGNED NOT NULL,
  student_fee_charge_id  BIGINT UNSIGNED NOT NULL,
  allocated_amount       DECIMAL(12,2) NOT NULL,
  UNIQUE KEY uq_waiver_charge (fee_waiver_id, student_fee_charge_id),
  CONSTRAINT fk_fwa_inst   FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_fwa_waiver FOREIGN KEY (institute_id, fee_waiver_id) REFERENCES fee_waivers(institute_id, id),
  CONSTRAINT fk_fwa_charge FOREIGN KEY (institute_id, student_fee_charge_id) REFERENCES student_fee_charges(institute_id, id),
  CONSTRAINT chk_fwa_amount CHECK (allocated_amount > 0)
);

CREATE TABLE fee_refunds (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  student_fee_account_id BIGINT UNSIGNED NOT NULL,
  refund_number          VARCHAR(60) NOT NULL,
  amount                 DECIMAL(12,2) NOT NULL,
  refund_method          ENUM('CASH','UPI','BANK_TRANSFER','CHEQUE','OTHER') NOT NULL,
  reference_number       VARCHAR(100) NULL,
  reason                 TEXT NOT NULL,
  status                 ENUM('PENDING','APPROVED','REJECTED','PAID','CANCELLED') NOT NULL DEFAULT 'PENDING',
  decision_reason        TEXT NULL,
  cancelled_reason       TEXT NULL,
  requested_by           BIGINT UNSIGNED NOT NULL,
  decided_by             BIGINT UNSIGNED NULL,
  decided_at             DATETIME NULL,
  paid_by                BIGINT UNSIGNED NULL,
  refunded_at            DATETIME NULL,
  cancelled_by           BIGINT UNSIGNED NULL,
  cancelled_at           DATETIME NULL,
  cash_drawer_session_id BIGINT UNSIGNED NULL,
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_refund_number (institute_id, refund_number),
  UNIQUE KEY uq_refund_tenant (institute_id, id),
  CONSTRAINT fk_rf_inst    FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_rf_account FOREIGN KEY (institute_id, student_fee_account_id) REFERENCES student_fee_accounts(institute_id, id),
  CONSTRAINT fk_rf_drawer  FOREIGN KEY (institute_id, cash_drawer_session_id) REFERENCES cash_drawer_sessions(institute_id, id),
  CONSTRAINT fk_rf_req     FOREIGN KEY (requested_by) REFERENCES users(id),
  CONSTRAINT fk_rf_dec     FOREIGN KEY (decided_by) REFERENCES users(id),
  CONSTRAINT fk_rf_paid    FOREIGN KEY (paid_by) REFERENCES users(id),
  CONSTRAINT fk_rf_cancel  FOREIGN KEY (cancelled_by) REFERENCES users(id),
  CONSTRAINT chk_rf_amount CHECK (amount > 0),
  CONSTRAINT chk_rf_paid   CHECK (status <> 'PAID' OR (decided_by IS NOT NULL AND paid_by IS NOT NULL AND refunded_at IS NOT NULL)),
  CONSTRAINT chk_rf_cash   CHECK ((refund_method = 'CASH' AND (status <> 'PAID' OR cash_drawer_session_id IS NOT NULL))
                               OR (refund_method <> 'CASH' AND cash_drawer_session_id IS NULL)),
  CONSTRAINT chk_rf_ref    CHECK (status <> 'PAID' OR refund_method = 'CASH' OR reference_number IS NOT NULL)
);

CREATE TABLE fee_refund_allocations (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  fee_refund_id          BIGINT UNSIGNED NOT NULL,
  student_fee_charge_id  BIGINT UNSIGNED NOT NULL,
  allocated_amount       DECIMAL(12,2) NOT NULL,
  UNIQUE KEY uq_refund_charge (fee_refund_id, student_fee_charge_id),
  CONSTRAINT fk_fra_inst   FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_fra_refund FOREIGN KEY (institute_id, fee_refund_id) REFERENCES fee_refunds(institute_id, id),
  CONSTRAINT fk_fra_charge FOREIGN KEY (institute_id, student_fee_charge_id) REFERENCES student_fee_charges(institute_id, id),
  CONSTRAINT chk_fra_amount CHECK (allocated_amount > 0)
);

CREATE TABLE fee_payment_reversals (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  original_payment_id    BIGINT UNSIGNED NOT NULL,
  reversal_number        VARCHAR(60) NOT NULL,
  reason                 TEXT NOT NULL,
  status                 ENUM('PENDING','APPROVED','REJECTED','EXECUTED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  decision_reason        TEXT NULL,
  cancelled_reason       TEXT NULL,
  requested_by           BIGINT UNSIGNED NOT NULL,
  decided_by             BIGINT UNSIGNED NULL,
  decided_at             DATETIME NULL,
  executed_by            BIGINT UNSIGNED NULL,
  executed_at            DATETIME NULL,
  cancelled_by           BIGINT UNSIGNED NULL,
  cancelled_at           DATETIME NULL,
  cash_drawer_session_id BIGINT UNSIGNED NULL,
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- At most one open and one executed reversal per payment
  open_payment_id        BIGINT UNSIGNED GENERATED ALWAYS AS
                         (CASE WHEN status IN ('PENDING','APPROVED') THEN original_payment_id END) STORED,
  executed_payment_id    BIGINT UNSIGNED GENERATED ALWAYS AS
                         (CASE WHEN status = 'EXECUTED' THEN original_payment_id END) STORED,
  UNIQUE KEY uq_reversal_number (institute_id, reversal_number),
  UNIQUE KEY uq_reversal_open (institute_id, open_payment_id),
  UNIQUE KEY uq_reversal_executed (institute_id, executed_payment_id),
  UNIQUE KEY uq_reversal_tenant (institute_id, id),
  CONSTRAINT fk_rv_inst    FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_rv_payment FOREIGN KEY (institute_id, original_payment_id) REFERENCES fee_payments(institute_id, id),
  CONSTRAINT fk_rv_drawer  FOREIGN KEY (institute_id, cash_drawer_session_id) REFERENCES cash_drawer_sessions(institute_id, id),
  CONSTRAINT fk_rv_req     FOREIGN KEY (requested_by) REFERENCES users(id),
  CONSTRAINT fk_rv_dec     FOREIGN KEY (decided_by) REFERENCES users(id),
  CONSTRAINT fk_rv_exec    FOREIGN KEY (executed_by) REFERENCES users(id),
  CONSTRAINT fk_rv_cancel  FOREIGN KEY (cancelled_by) REFERENCES users(id),
  CONSTRAINT chk_rv_exec   CHECK (status <> 'EXECUTED' OR (decided_by IS NOT NULL AND executed_by IS NOT NULL AND executed_at IS NOT NULL))
);

CREATE TABLE cash_drawer_movements (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  cash_drawer_session_id BIGINT UNSIGNED NOT NULL,
  movement_type          ENUM('PAYMENT_IN','REFUND_OUT','REVERSAL_OUT','ADJUSTMENT_IN','ADJUSTMENT_OUT','BANK_DEPOSIT_OUT') NOT NULL,
  source_type            ENUM('PAYMENT','REFUND','REVERSAL','MANUAL','BANK_DEPOSIT') NOT NULL,
  source_id              BIGINT UNSIGNED NULL,
  amount                 DECIMAL(12,2) NOT NULL,
  reason                 VARCHAR(255) NULL,
  created_by             BIGINT UNSIGNED NOT NULL,
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_drawer_source (institute_id, source_type, source_id, movement_type),
  KEY idx_drawer_movements (institute_id, cash_drawer_session_id),
  CONSTRAINT fk_cdm_inst   FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_cdm_drawer FOREIGN KEY (institute_id, cash_drawer_session_id) REFERENCES cash_drawer_sessions(institute_id, id),
  CONSTRAINT fk_cdm_by     FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT chk_cdm_amount CHECK (amount > 0),
  CONSTRAINT chk_cdm_manual CHECK (source_type NOT IN ('MANUAL','BANK_DEPOSIT') OR reason IS NOT NULL)
);

-- The accounting source of truth: balance = SUM(debit) - SUM(credit)
CREATE TABLE student_fee_ledger_entries (
  id                     BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id        BIGINT UNSIGNED NOT NULL,
  institute_id           BIGINT UNSIGNED NOT NULL,
  student_fee_account_id BIGINT UNSIGNED NOT NULL,
  entry_type             ENUM('CHARGE','PAYMENT','WAIVER','REFUND','REVERSAL','ADJUSTMENT') NOT NULL,
  source_type            ENUM('CHARGE','PAYMENT','WAIVER','REFUND','REVERSAL','ADJUSTMENT') NOT NULL,
  source_id              BIGINT UNSIGNED NOT NULL,
  debit_amount           DECIMAL(12,2) NOT NULL DEFAULT 0,
  credit_amount          DECIMAL(12,2) NOT NULL DEFAULT 0,
  narration              VARCHAR(255) NULL,
  posted_at              DATETIME NOT NULL,
  posted_by              BIGINT UNSIGNED NOT NULL,
  created_at             TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ledger_source (institute_id, entry_type, source_type, source_id),
  KEY idx_ledger_account (institute_id, student_fee_account_id, posted_at),
  KEY idx_ledger_report (organization_id, posted_at),
  CONSTRAINT fk_led_inst    FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_led_account FOREIGN KEY (institute_id, student_fee_account_id) REFERENCES student_fee_accounts(institute_id, id),
  CONSTRAINT fk_led_by      FOREIGN KEY (posted_by) REFERENCES users(id),
  CONSTRAINT chk_led_side   CHECK ((debit_amount > 0 AND credit_amount = 0) OR (credit_amount > 0 AND debit_amount = 0))
);


-- =====================================================================
-- J2. COMMON
-- =====================================================================

-- Automatic messages of an institute; no row = switched off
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

CREATE TABLE notification_outbox (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NULL,                  -- NULL = platform mail
  institute_id     BIGINT UNSIGNED NULL,
  channel          ENUM('EMAIL','SMS','WHATSAPP') NOT NULL,
  recipient        VARCHAR(191) NOT NULL,
  template_code    VARCHAR(80) NOT NULL,                  -- FEE_DUE, PASSWORD_RESET ...
  reference_id     BIGINT UNSIGNED NULL,                  -- FEE_DUE: fee account; COMPLIANCE_DIGEST: user
  payload          JSON NOT NULL,
  status           ENUM('PENDING','SENDING','SENT','FAILED','CANCELLED') NOT NULL DEFAULT 'PENDING',
  attempts         TINYINT UNSIGNED NOT NULL DEFAULT 0,
  last_error       VARCHAR(500) NULL,
  send_after       DATETIME NOT NULL,
  sent_at          DATETIME NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_outbox_queue (status, send_after),
  KEY idx_outbox_reference (institute_id, template_code, reference_id, created_at),
  CONSTRAINT fk_outbox_org  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_outbox_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id)
);

CREATE TABLE bulk_operations (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NOT NULL,
  institute_id     BIGINT UNSIGNED NOT NULL,
  operation_type   VARCHAR(60) NOT NULL,                  -- YEAR2_FEE_POSTING, PROMOTE_YEAR2 ...
  parameters       JSON NOT NULL,
  status           ENUM('QUEUED','RUNNING','COMPLETED','PARTIAL','FAILED','CANCELLED') NOT NULL DEFAULT 'QUEUED',
  total_items      INT UNSIGNED NOT NULL DEFAULT 0,
  succeeded_items  INT UNSIGNED NOT NULL DEFAULT 0,
  failed_items     INT UNSIGNED NOT NULL DEFAULT 0,
  requested_by     BIGINT UNSIGNED NOT NULL,
  started_at       DATETIME NULL,
  finished_at      DATETIME NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_bulk_tenant (institute_id, id),
  CONSTRAINT fk_bulk_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_bulk_by   FOREIGN KEY (requested_by) REFERENCES users(id)
);

CREATE TABLE bulk_operation_items (
  id                BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  institute_id      BIGINT UNSIGNED NOT NULL,
  bulk_operation_id BIGINT UNSIGNED NOT NULL,
  entity_type       VARCHAR(40) NOT NULL,
  entity_id         BIGINT UNSIGNED NOT NULL,
  status            ENUM('PENDING','SUCCEEDED','FAILED','SKIPPED') NOT NULL DEFAULT 'PENDING',
  error_code        VARCHAR(60) NULL,
  error_message     VARCHAR(500) NULL,
  processed_at      DATETIME NULL,
  UNIQUE KEY uq_bulk_item (bulk_operation_id, entity_type, entity_id),
  CONSTRAINT fk_bulk_item_op FOREIGN KEY (institute_id, bulk_operation_id) REFERENCES bulk_operations(institute_id, id)
);

-- Calls to SIDH / NCVT MIS (trainee verification, PRN, results)
CREATE TABLE sidh_sync_log (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NOT NULL,
  institute_id     BIGINT UNSIGNED NOT NULL,
  entity_type      VARCHAR(40) NOT NULL,
  entity_id        BIGINT UNSIGNED NOT NULL,
  operation        VARCHAR(60) NOT NULL,
  direction        ENUM('PUSH','PULL') NOT NULL,
  request_payload  JSON NULL,                             -- never store raw Aadhaar here
  response_payload JSON NULL,
  http_status      SMALLINT UNSIGNED NULL,
  status           ENUM('SUCCESS','FAILED','RETRYING') NOT NULL,
  error_message    VARCHAR(500) NULL,
  triggered_by     BIGINT UNSIGNED NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_sidh_entity (institute_id, entity_type, entity_id, created_at),
  CONSTRAINT fk_sidh_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_sidh_by   FOREIGN KEY (triggered_by) REFERENCES users(id)
);

-- Append-only audit trail for every create / update / approval / login
CREATE TABLE audit_logs (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  organization_id  BIGINT UNSIGNED NULL,
  institute_id     BIGINT UNSIGNED NULL,
  user_id          BIGINT UNSIGNED NULL,
  impersonated_by  BIGINT UNSIGNED NULL,                  -- platform support acting as a user
  action           VARCHAR(60) NOT NULL,
  entity_type      VARCHAR(60) NULL,
  entity_id        BIGINT UNSIGNED NULL,
  outcome          ENUM('SUCCESS','DENIED','FAILED') NOT NULL DEFAULT 'SUCCESS',
  old_data         JSON NULL,
  new_data         JSON NULL,
  ip_address       VARCHAR(45) NULL,
  user_agent       VARCHAR(255) NULL,
  request_id       CHAR(36) NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_audit_org (organization_id, created_at),
  KEY idx_audit_entity (entity_type, entity_id),
  KEY idx_audit_user (user_id, created_at),
  CONSTRAINT fk_audit_org  FOREIGN KEY (organization_id) REFERENCES organizations(id),
  CONSTRAINT fk_audit_inst FOREIGN KEY (organization_id, institute_id) REFERENCES institutes(organization_id, id),
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id),
  CONSTRAINT fk_audit_imp  FOREIGN KEY (impersonated_by) REFERENCES users(id)
);

CREATE TABLE schema_migrations (
  name             VARCHAR(100) PRIMARY KEY,
  applied_at       DATETIME NOT NULL
);


-- =====================================================================
-- REPORTING VIEW: live balance per fee account
-- =====================================================================
CREATE VIEW v_fee_account_balances AS
SELECT a.organization_id,
       a.institute_id,
       a.id                  AS student_fee_account_id,
       a.enrollment_id,
       a.academic_session_id,
       a.batch_id,
       a.account_status,
       a.next_due_date,
       COALESCE(SUM(l.debit_amount), 0)  AS total_debit,
       COALESCE(SUM(l.credit_amount), 0) AS total_credit,
       COALESCE(SUM(l.debit_amount), 0) - COALESCE(SUM(l.credit_amount), 0) AS balance
FROM student_fee_accounts a
LEFT JOIN student_fee_ledger_entries l
       ON l.institute_id = a.institute_id AND l.student_fee_account_id = a.id
GROUP BY a.organization_id, a.institute_id, a.id, a.enrollment_id, a.academic_session_id,
         a.batch_id, a.account_status, a.next_due_date;

-- Migrations already contained in this file (so a fresh install does not try to apply them)
INSERT INTO schema_migrations (name, applied_at) VALUES
  ('0001_district_belongs_to_state', UTC_TIMESTAMP()),
  ('0002_review_fixes', UTC_TIMESTAMP()),
  ('0003_reuse_cancelled_admission_numbers', UTC_TIMESTAMP()),
  ('0004_admission_eligibility', UTC_TIMESTAMP()),
  ('0005_reuse_cancelled_certificate_numbers', UTC_TIMESTAMP()),
  ('0006_subscription_billing', UTC_TIMESTAMP()),
  ('0007_notification_rules', UTC_TIMESTAMP()),
  ('0008_transfer_rules', UTC_TIMESTAMP()),
  ('0009_two_step_sign_in', UTC_TIMESTAMP()),
  ('0010_fee_limit_and_practical_fee', UTC_TIMESTAMP()),
  ('0011_nsqf_half_levels', UTC_TIMESTAMP()),
  ('0012_all_india', UTC_TIMESTAMP()),
  ('0020_reports_permission', UTC_TIMESTAMP());
