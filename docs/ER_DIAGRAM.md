# ER diagram

Generated from `database/schema.sql` by `scripts/gen_er.py`. Do not edit by hand.

Each section shows its own tables and the foreign keys they hold. A referenced table from another
section appears as a name only. Columns shown: primary key, foreign keys, numbers, codes and status.
Links to `users` (who did it) and `files` (attachments) are left out to keep the diagrams readable.

## A. PLATFORM & SaaS BILLING

```mermaid
erDiagram
  plans {
    bigint id PK
    enum status
  }
  plan_features {
    bigint plan_id FK
    varchar feature_code
  }
  states {
    smallint id PK
    char gst_state_code
  }
  districts {
    int id PK
    smallint state_id FK
    smallint lgd_code
  }
  organizations {
    bigint id PK
    smallint state_id FK
    int district_id FK
    char pin_code
    enum status
  }
  organization_settings {
    bigint organization_id FK
  }
  subscriptions {
    bigint id PK
    bigint organization_id FK
    bigint plan_id FK
    enum status
  }
  subscription_invoices {
    bigint id PK
    bigint organization_id FK
    bigint subscription_id FK
    bigint plan_id FK
    varchar invoice_number
    varchar sac_code
    char supply_state_code
    enum status
  }
  subscription_payments {
    bigint id PK
    bigint organization_id FK
    bigint invoice_id FK
    varchar reference_number
    enum status
    bigint recorded_by FK
  }
  organization_usage_snapshots {
    bigint organization_id FK
  }
  plans ||--o{ plan_features : "plan_id"
  states ||--o{ districts : "state_id"
  states ||--o{ organizations : "state_id"
  districts ||--o{ organizations : "state_id,district_id"
  organizations ||--o{ organization_settings : "organization_id"
  organizations ||--o{ subscriptions : "organization_id"
  plans ||--o{ subscriptions : "plan_id"
  subscriptions ||--o{ subscription_invoices : "organization_id,subscription_id"
  plans ||--o{ subscription_invoices : "plan_id"
  subscription_invoices ||--o{ subscription_payments : "organization_id,invoice_id"
  organizations ||--o{ organization_usage_snapshots : "organization_id"
```

## B. GLOBAL MASTERS  (platform admin only; no organization_id)

```mermaid
erDiagram
  cts_trades {
    bigint id PK
    varchar dgt_trade_code
    enum status
  }
  state_admission_policies {
    smallint state_id FK
  }
  state_trade_eligibility {
    smallint state_id FK
    bigint cts_trade_id FK
  }
  trade_subjects {
    bigint id PK
    bigint cts_trade_id FK
    varchar subject_code
    bigint effective_from_session_id FK
    enum status
  }
  reservation_categories {
    smallint id PK
    smallint state_id FK
  }
  horizontal_quotas {
    smallint id PK
    smallint state_id FK
  }
  state_reservation_rules {
    int id PK
    smallint state_id FK
    smallint reservation_category_id FK
    smallint horizontal_quota_id FK
  }
  normative_fee_caps {
    int id PK
    smallint state_id FK
  }
  normative_fee_yearly {
    int normative_fee_cap_id FK
  }
  academic_sessions {
    bigint id PK
    varchar session_code
  }
  academic_intakes {
    bigint id PK
    bigint academic_session_id FK
    enum status
  }
  academic_calendar_events {
    bigint id PK
    bigint academic_intake_id FK
  }
  exam_cycles {
    bigint id PK
  }
  academic_intake_date_history {
    bigint id PK
    bigint academic_intake_id FK
  }
  certificate_issuing_authorities {
    bigint id PK
    smallint state_id FK
  }
  states ||--o{ state_admission_policies : "state_id"
  states ||--o{ state_trade_eligibility : "state_id"
  cts_trades ||--o{ state_trade_eligibility : "cts_trade_id"
  cts_trades ||--o{ trade_subjects : "cts_trade_id"
  academic_sessions ||--o{ trade_subjects : "effective_from_session_id"
  states ||--o{ reservation_categories : "state_id"
  states ||--o{ horizontal_quotas : "state_id"
  states ||--o{ state_reservation_rules : "state_id"
  reservation_categories ||--o{ state_reservation_rules : "reservation_category_id"
  horizontal_quotas ||--o{ state_reservation_rules : "horizontal_quota_id"
  states ||--o{ normative_fee_caps : "state_id"
  normative_fee_caps ||--o{ normative_fee_yearly : "normative_fee_cap_id"
  academic_sessions ||--o{ academic_intakes : "academic_session_id"
  academic_intakes ||--o{ academic_calendar_events : "academic_intake_id"
  academic_intakes ||--o{ academic_intake_date_history : "academic_intake_id"
  states ||--o{ certificate_issuing_authorities : "state_id"
```

## C. AUTH & ACCESS

```mermaid
erDiagram
  users {
    bigint id PK
    enum status
  }
  permissions {
    int id PK
  }
  roles {
    bigint id PK
    bigint organization_id FK
  }
  role_permissions {
    bigint role_id FK
    int permission_id FK
  }
  organizations ||--o{ roles : "organization_id"
  roles ||--o{ role_permissions : "role_id"
  permissions ||--o{ role_permissions : "permission_id"
```

## D. INSTITUTE SETUP

```mermaid
erDiagram
  institutes {
    bigint id PK
    bigint organization_id FK
    varchar mis_code
    int district_id FK
    smallint state_id FK
    char pin_code
    varchar contact_number
    bigint logo_file_id FK
    enum status
  }
  memberships {
    bigint id PK
    bigint user_id FK
    bigint organization_id FK
    bigint institute_id FK
    bigint role_id FK
    enum status
    bigint invited_by FK
    bigint revoked_by FK
  }
  membership_permission_overrides {
    bigint membership_id FK
    int permission_id FK
    bigint granted_by FK
  }
  invitations {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint role_id FK
    bigint accepted_user_id FK
    bigint invited_by FK
  }
  auth_sessions {
    bigint id PK
    bigint user_id FK
    bigint active_organization_id FK
    bigint active_institute_id FK
  }
  password_reset_tokens {
    bigint id PK
    bigint user_id FK
  }
  login_attempts {
    bigint id PK
    bigint user_id FK
  }
  shifts {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
  }
  trade_units {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint cts_trade_id FK
    bigint shift_id FK
    varchar itsu_code
    enum status
  }
  trade_unit_seat_matrix {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint trade_unit_id FK
    bigint academic_session_id FK
    bigint captured_by FK
  }
  trade_unit_affiliation_history {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint trade_unit_id FK
    enum previous_status
    enum new_status
    bigint changed_by FK
  }
  organizations ||--o{ institutes : "organization_id"
  districts ||--o{ institutes : "state_id,district_id"
  states ||--o{ institutes : "state_id"
  organizations ||--o{ memberships : "organization_id"
  institutes ||--o{ memberships : "organization_id,institute_id"
  roles ||--o{ memberships : "role_id"
  memberships ||--o{ membership_permission_overrides : "membership_id"
  permissions ||--o{ membership_permission_overrides : "permission_id"
  organizations ||--o{ invitations : "organization_id"
  institutes ||--o{ invitations : "organization_id,institute_id"
  roles ||--o{ invitations : "role_id"
  organizations ||--o{ auth_sessions : "active_organization_id"
  institutes ||--o{ auth_sessions : "active_organization_id,active_institute_id"
  institutes ||--o{ shifts : "organization_id,institute_id"
  institutes ||--o{ trade_units : "organization_id,institute_id"
  cts_trades ||--o{ trade_units : "cts_trade_id"
  shifts ||--o{ trade_units : "institute_id,shift_id"
  institutes ||--o{ trade_unit_seat_matrix : "organization_id,institute_id"
  trade_units ||--o{ trade_unit_seat_matrix : "institute_id,trade_unit_id"
  academic_sessions ||--o{ trade_unit_seat_matrix : "academic_session_id"
  institutes ||--o{ trade_unit_affiliation_history : "organization_id,institute_id"
  trade_units ||--o{ trade_unit_affiliation_history : "institute_id,trade_unit_id"
```

## E. ACADEMIC

```mermaid
erDiagram
  batches {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint trade_unit_id FK
    bigint academic_intake_id FK
    varchar batch_code
    enum status
  }
  batch_course_years {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint batch_id FK
    bigint academic_intake_id FK
    enum planning_status
  }
  institutes ||--o{ batches : "organization_id,institute_id"
  trade_units ||--o{ batches : "institute_id,trade_unit_id"
  academic_intakes ||--o{ batches : "academic_intake_id"
  institutes ||--o{ batch_course_years : "organization_id,institute_id"
  batches ||--o{ batch_course_years : "institute_id,batch_id"
  academic_intakes ||--o{ batch_course_years : "academic_intake_id"
```

## J1. COMMON (needed by later sections)

```mermaid
erDiagram
  files {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint uploaded_by FK
  }
  document_sequences {
    bigint organization_id FK
    bigint institute_id FK
    int last_number
  }
  organizations ||--o{ files : "organization_id"
  institutes ||--o{ files : "organization_id,institute_id"
  institutes ||--o{ document_sequences : "organization_id,institute_id"
```

## D2. REGULATORY: INSTRUCTORS, DST, AFFILIATION EVENTS

```mermaid
erDiagram
  staff_members {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    varchar employee_code
    enum nims_status
    varchar authorized_iti_mis_code
    bigint user_id FK
    bigint photo_file_id FK
    enum status
  }
  instructor_assignments {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint staff_member_id FK
    bigint trade_unit_id FK
    enum nims_mapping_status
    bigint assigned_by FK
  }
  dst_mous {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint trade_unit_id FK
    int industry_district_id FK
    smallint industry_state_id FK
    bigint ojt_plan_file_id FK
    bigint mou_file_id FK
    enum status
    bigint created_by FK
  }
  institute_affiliation_events {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint trade_unit_id FK
    bigint merged_into_institute_id FK
    varchar order_number
    enum status
    bigint order_file_id FK
    bigint created_by FK
  }
  institute_compliance_records {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint file_id FK
    bigint created_by FK
  }
  institute_gradings {
    bigint organization_id FK
    bigint institute_id FK
    bigint academic_session_id FK
    bigint recorded_by FK
  }
  institutes ||--o{ staff_members : "organization_id,institute_id"
  institutes ||--o{ instructor_assignments : "organization_id,institute_id"
  staff_members ||--o{ instructor_assignments : "institute_id,staff_member_id"
  trade_units ||--o{ instructor_assignments : "institute_id,trade_unit_id"
  institutes ||--o{ dst_mous : "organization_id,institute_id"
  trade_units ||--o{ dst_mous : "institute_id,trade_unit_id"
  districts ||--o{ dst_mous : "industry_state_id,industry_district_id"
  states ||--o{ dst_mous : "industry_state_id"
  institutes ||--o{ institute_affiliation_events : "organization_id,institute_id"
  trade_units ||--o{ institute_affiliation_events : "institute_id,trade_unit_id"
  institutes ||--o{ institute_affiliation_events : "organization_id,merged_into_institute_id"
  institutes ||--o{ institute_compliance_records : "organization_id,institute_id"
  institutes ||--o{ institute_gradings : "organization_id,institute_id"
  academic_sessions ||--o{ institute_gradings : "academic_session_id"
```

## F. STUDENT & ADMISSION

```mermaid
erDiagram
  students {
    bigint id PK
    bigint organization_id FK
    bigint home_institute_id FK
    varchar student_code
    smallint reservation_category_id FK
    int district_id FK
    smallint state_id FK
    char pin_code
    smallint domicile_state_id FK
    bigint photo_file_id FK
    bigint signature_file_id FK
    bigint portal_user_id FK
  }
  student_qualifications {
    bigint id PK
    bigint organization_id FK
    bigint student_id FK
    varchar roll_number
    bigint certificate_file_id FK
    bigint verified_by FK
  }
  student_documents {
    bigint id PK
    bigint organization_id FK
    bigint student_id FK
    varchar document_number
    bigint file_id FK
    enum status
    bigint verified_by FK
  }
  admissions {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint student_id FK
    bigint batch_id FK
    varchar application_number
    varchar state_reg_number
    varchar iticat_roll_number
    smallint seat_category_id FK
    smallint horizontal_quota_id FK
    int seat_district_id FK
    bigint medical_certificate_file_id FK
  }
  admission_status_history {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint admission_id FK
    varchar from_status
    varchar to_status
    bigint changed_by FK
  }
  enrollments {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint admission_id FK
    bigint student_id FK
    bigint batch_id FK
    enum status
    bigint confirmed_by FK
    bigint ended_by FK
    bigint transferred_from_enrollment_id FK
    bigint created_by FK
  }
  enrollment_status_history {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint enrollment_id FK
    varchar from_status
    varchar to_status
    bigint changed_by FK
  }
  institutes ||--o{ students : "organization_id,home_institute_id"
  reservation_categories ||--o{ students : "reservation_category_id"
  districts ||--o{ students : "state_id,district_id"
  states ||--o{ students : "state_id"
  states ||--o{ students : "domicile_state_id"
  students ||--o{ student_qualifications : "organization_id,student_id"
  students ||--o{ student_documents : "organization_id,student_id"
  institutes ||--o{ admissions : "organization_id,institute_id"
  students ||--o{ admissions : "organization_id,student_id"
  batches ||--o{ admissions : "institute_id,batch_id"
  reservation_categories ||--o{ admissions : "seat_category_id"
  horizontal_quotas ||--o{ admissions : "horizontal_quota_id"
  districts ||--o{ admissions : "seat_district_id"
  institutes ||--o{ admission_status_history : "organization_id,institute_id"
  admissions ||--o{ admission_status_history : "institute_id,admission_id"
  institutes ||--o{ enrollments : "organization_id,institute_id"
  admissions ||--o{ enrollments : "institute_id,admission_id,student_id"
  batches ||--o{ enrollments : "institute_id,batch_id"
  enrollments ||--o{ enrollments : "organization_id,transferred_from_enrollment_id"
  institutes ||--o{ enrollment_status_history : "organization_id,institute_id"
  enrollments ||--o{ enrollment_status_history : "institute_id,enrollment_id"
```

## F2. REGULATORY: TRAINEE VERIFICATION, ATTENDANCE, FORMATIVE ASSESSMENT

```mermaid
erDiagram
  trainee_verifications {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint enrollment_id FK
    varchar nodal_iti_mis_code
    bigint consent_file_id FK
    enum status
    bigint initiated_by FK
  }
  batch_working_days {
    bigint organization_id FK
    bigint institute_id FK
    bigint batch_course_year_id FK
  }
  trainee_attendance {
    bigint organization_id FK
    bigint institute_id FK
    bigint enrollment_id FK
    bigint batch_course_year_id FK
    date attendance_date FK
    enum status
    bigint marked_by FK
  }
  trainee_attendance_monthly {
    bigint organization_id FK
    bigint institute_id FK
    bigint enrollment_id FK
    bigint batch_course_year_id FK
    bigint entered_by FK
  }
  attendance_makeups {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint enrollment_id FK
    bigint batch_course_year_id FK
    bigint exam_cycle_id FK
    enum status
    bigint approved_by FK
  }
  formative_assessment_marks {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint enrollment_id FK
    bigint batch_course_year_id FK
    bigint trade_subject_id FK
    bigint assessed_by_staff_id FK
    bigint entered_by FK
  }
  exam_fee_payments {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint exam_cycle_id FK
    bigint paid_by FK
    bigint receipt_file_id FK
  }
  exam_fee_payment_items {
    bigint id PK
    bigint institute_id FK
    bigint exam_fee_payment_id FK
    bigint enrollment_id FK
  }
  exam_eligibility {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint enrollment_id FK
    bigint exam_cycle_id FK
    enum computed_status
    bigint declared_eligible_by FK
    varchar hall_ticket_number
  }
  institutes ||--o{ trainee_verifications : "organization_id,institute_id"
  enrollments ||--o{ trainee_verifications : "institute_id,enrollment_id"
  institutes ||--o{ batch_working_days : "organization_id,institute_id"
  batch_course_years ||--o{ batch_working_days : "institute_id,batch_course_year_id"
  institutes ||--o{ trainee_attendance : "organization_id,institute_id"
  enrollments ||--o{ trainee_attendance : "institute_id,enrollment_id"
  batch_working_days ||--o{ trainee_attendance : "institute_id,batch_course_year_id,attendance_date"
  institutes ||--o{ trainee_attendance_monthly : "organization_id,institute_id"
  enrollments ||--o{ trainee_attendance_monthly : "institute_id,enrollment_id"
  batch_course_years ||--o{ trainee_attendance_monthly : "institute_id,batch_course_year_id"
  institutes ||--o{ attendance_makeups : "organization_id,institute_id"
  enrollments ||--o{ attendance_makeups : "institute_id,enrollment_id"
  batch_course_years ||--o{ attendance_makeups : "institute_id,batch_course_year_id"
  exam_cycles ||--o{ attendance_makeups : "exam_cycle_id"
  institutes ||--o{ formative_assessment_marks : "organization_id,institute_id"
  enrollments ||--o{ formative_assessment_marks : "institute_id,enrollment_id"
  batch_course_years ||--o{ formative_assessment_marks : "institute_id,batch_course_year_id"
  trade_subjects ||--o{ formative_assessment_marks : "trade_subject_id"
  staff_members ||--o{ formative_assessment_marks : "institute_id,assessed_by_staff_id"
  institutes ||--o{ exam_fee_payments : "organization_id,institute_id"
  exam_cycles ||--o{ exam_fee_payments : "exam_cycle_id"
  exam_fee_payments ||--o{ exam_fee_payment_items : "institute_id,exam_fee_payment_id"
  enrollments ||--o{ exam_fee_payment_items : "institute_id,enrollment_id"
  institutes ||--o{ exam_eligibility : "organization_id,institute_id"
  enrollments ||--o{ exam_eligibility : "institute_id,enrollment_id"
  exam_cycles ||--o{ exam_eligibility : "exam_cycle_id"
```

## G. EXAMINATION  (every attempt kept; results never overwritten)

```mermaid
erDiagram
  exam_attempts {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint enrollment_id FK
    bigint exam_cycle_id FK
    bigint academic_session_id FK
    varchar exam_roll_number
    bigint entered_by FK
  }
  exam_subject_results {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint exam_attempt_id FK
    bigint trade_subject_id FK
  }
  exam_result_corrections {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint exam_subject_result_id FK
    bigint corrected_by FK
  }
  institutes ||--o{ exam_attempts : "organization_id,institute_id"
  enrollments ||--o{ exam_attempts : "institute_id,enrollment_id"
  academic_sessions ||--o{ exam_attempts : "academic_session_id"
  exam_cycles ||--o{ exam_attempts : "exam_cycle_id"
  institutes ||--o{ exam_subject_results : "organization_id,institute_id"
  exam_attempts ||--o{ exam_subject_results : "institute_id,exam_attempt_id"
  trade_subjects ||--o{ exam_subject_results : "trade_subject_id"
  institutes ||--o{ exam_result_corrections : "organization_id,institute_id"
  exam_subject_results ||--o{ exam_result_corrections : "institute_id,exam_subject_result_id"
```

## H. CERTIFICATES

```mermaid
erDiagram
  student_certificates {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint enrollment_id FK
    varchar certificate_number
    bigint issuing_authority_id FK
    enum status
    bigint file_id FK
    bigint created_by FK
    varchar live_certificate_number
  }
  institutes ||--o{ student_certificates : "organization_id,institute_id"
  enrollments ||--o{ student_certificates : "institute_id,enrollment_id"
  certificate_issuing_authorities ||--o{ student_certificates : "issuing_authority_id"
```

## I. FEE MANAGEMENT

```mermaid
erDiagram
  fee_heads {
    bigint id PK
    bigint organization_id FK
    varchar head_code
    enum status
  }
  fee_structures {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint cts_trade_id FK
    smallint reservation_category_id FK
    varchar structure_code
    bigint copied_from_id FK
    enum status
    bigint created_by FK
    bigint activated_by FK
  }
  fee_structure_items {
    bigint id PK
    bigint organization_id FK
    bigint fee_structure_id FK
    bigint fee_head_id FK
  }
  student_fee_accounts {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint enrollment_id FK
    bigint fee_structure_id FK
    bigint batch_id FK
    bigint academic_session_id FK
    enum account_status
    bigint created_by FK
  }
  student_fee_charges {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint student_fee_account_id FK
    bigint fee_head_id FK
    bigint source_structure_item_id FK
    bigint batch_course_year_id FK
    bigint created_by FK
  }
  student_fee_charge_adjustments {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint student_fee_charge_id FK
    varchar adjustment_number
    enum status
    bigint requested_by FK
    bigint decided_by FK
  }
  cash_drawer_sessions {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint opened_by FK
    enum status
    bigint closed_by FK
  }
  fee_payments {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint student_fee_account_id FK
    varchar payment_number
    varchar reference_number
    enum status
    bigint collected_by FK
    bigint cash_drawer_session_id FK
  }
  fee_payment_allocations {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint fee_payment_id FK
    bigint student_fee_charge_id FK
  }
  fee_receipts {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint fee_payment_id FK
    varchar receipt_number
    varchar receipt_book_number
    bigint issued_by FK
    enum status
    bigint voided_by FK
  }
  fee_due_updates {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint student_fee_account_id FK
    bigint fee_payment_id FK
    bigint updated_by FK
  }
  fee_waivers {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint student_fee_account_id FK
    varchar waiver_number
    bigint supporting_file_id FK
    enum status
    bigint requested_by FK
    bigint decided_by FK
  }
  fee_waiver_allocations {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint fee_waiver_id FK
    bigint student_fee_charge_id FK
  }
  fee_refunds {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint student_fee_account_id FK
    varchar refund_number
    varchar reference_number
    enum status
    bigint requested_by FK
    bigint decided_by FK
    bigint paid_by FK
    bigint cancelled_by FK
    bigint cash_drawer_session_id FK
  }
  fee_refund_allocations {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint fee_refund_id FK
    bigint student_fee_charge_id FK
  }
  fee_payment_reversals {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint original_payment_id FK
    varchar reversal_number
    enum status
    bigint requested_by FK
    bigint decided_by FK
    bigint executed_by FK
    bigint cancelled_by FK
    bigint cash_drawer_session_id FK
  }
  cash_drawer_movements {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint cash_drawer_session_id FK
    bigint created_by FK
  }
  student_fee_ledger_entries {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint student_fee_account_id FK
    bigint posted_by FK
  }
  organizations ||--o{ fee_heads : "organization_id"
  organizations ||--o{ fee_structures : "organization_id"
  institutes ||--o{ fee_structures : "organization_id,institute_id"
  cts_trades ||--o{ fee_structures : "cts_trade_id"
  reservation_categories ||--o{ fee_structures : "reservation_category_id"
  fee_structures ||--o{ fee_structures : "organization_id,copied_from_id"
  fee_structures ||--o{ fee_structure_items : "organization_id,fee_structure_id"
  fee_heads ||--o{ fee_structure_items : "organization_id,fee_head_id"
  institutes ||--o{ student_fee_accounts : "organization_id,institute_id"
  enrollments ||--o{ student_fee_accounts : "institute_id,enrollment_id"
  fee_structures ||--o{ student_fee_accounts : "organization_id,fee_structure_id"
  batches ||--o{ student_fee_accounts : "institute_id,batch_id"
  academic_sessions ||--o{ student_fee_accounts : "academic_session_id"
  institutes ||--o{ student_fee_charges : "organization_id,institute_id"
  student_fee_accounts ||--o{ student_fee_charges : "institute_id,student_fee_account_id"
  fee_heads ||--o{ student_fee_charges : "organization_id,fee_head_id"
  fee_structure_items ||--o{ student_fee_charges : "organization_id,source_structure_item_id"
  batch_course_years ||--o{ student_fee_charges : "institute_id,batch_course_year_id"
  institutes ||--o{ student_fee_charge_adjustments : "organization_id,institute_id"
  student_fee_charges ||--o{ student_fee_charge_adjustments : "institute_id,student_fee_charge_id"
  institutes ||--o{ cash_drawer_sessions : "organization_id,institute_id"
  institutes ||--o{ fee_payments : "organization_id,institute_id"
  student_fee_accounts ||--o{ fee_payments : "institute_id,student_fee_account_id"
  cash_drawer_sessions ||--o{ fee_payments : "institute_id,cash_drawer_session_id"
  institutes ||--o{ fee_payment_allocations : "organization_id,institute_id"
  fee_payments ||--o{ fee_payment_allocations : "institute_id,fee_payment_id"
  student_fee_charges ||--o{ fee_payment_allocations : "institute_id,student_fee_charge_id"
  institutes ||--o{ fee_receipts : "organization_id,institute_id"
  fee_payments ||--o{ fee_receipts : "institute_id,fee_payment_id"
  institutes ||--o{ fee_due_updates : "organization_id,institute_id"
  student_fee_accounts ||--o{ fee_due_updates : "institute_id,student_fee_account_id"
  fee_payments ||--o{ fee_due_updates : "institute_id,fee_payment_id"
  institutes ||--o{ fee_waivers : "organization_id,institute_id"
  student_fee_accounts ||--o{ fee_waivers : "institute_id,student_fee_account_id"
  institutes ||--o{ fee_waiver_allocations : "organization_id,institute_id"
  fee_waivers ||--o{ fee_waiver_allocations : "institute_id,fee_waiver_id"
  student_fee_charges ||--o{ fee_waiver_allocations : "institute_id,student_fee_charge_id"
  institutes ||--o{ fee_refunds : "organization_id,institute_id"
  student_fee_accounts ||--o{ fee_refunds : "institute_id,student_fee_account_id"
  cash_drawer_sessions ||--o{ fee_refunds : "institute_id,cash_drawer_session_id"
  institutes ||--o{ fee_refund_allocations : "organization_id,institute_id"
  fee_refunds ||--o{ fee_refund_allocations : "institute_id,fee_refund_id"
  student_fee_charges ||--o{ fee_refund_allocations : "institute_id,student_fee_charge_id"
  institutes ||--o{ fee_payment_reversals : "organization_id,institute_id"
  fee_payments ||--o{ fee_payment_reversals : "institute_id,original_payment_id"
  cash_drawer_sessions ||--o{ fee_payment_reversals : "institute_id,cash_drawer_session_id"
  institutes ||--o{ cash_drawer_movements : "organization_id,institute_id"
  cash_drawer_sessions ||--o{ cash_drawer_movements : "institute_id,cash_drawer_session_id"
  institutes ||--o{ student_fee_ledger_entries : "organization_id,institute_id"
  student_fee_accounts ||--o{ student_fee_ledger_entries : "institute_id,student_fee_account_id"
```

## J2. COMMON

```mermaid
erDiagram
  institute_notification_rules {
    bigint organization_id FK
    bigint institute_id FK
    enum rule_code
    bigint updated_by FK
  }
  notification_outbox {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    varchar template_code
    enum status
  }
  bulk_operations {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    enum status
    bigint requested_by FK
  }
  bulk_operation_items {
    bigint id PK
    bigint institute_id FK
    bigint bulk_operation_id FK
    enum status
    varchar error_code
  }
  sidh_sync_log {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    smallint http_status
    enum status
    bigint triggered_by FK
  }
  audit_logs {
    bigint id PK
    bigint organization_id FK
    bigint institute_id FK
    bigint user_id FK
    bigint impersonated_by FK
  }
  schema_migrations {
  }
  institutes ||--o{ institute_notification_rules : "organization_id,institute_id"
  organizations ||--o{ notification_outbox : "organization_id"
  institutes ||--o{ notification_outbox : "organization_id,institute_id"
  institutes ||--o{ bulk_operations : "organization_id,institute_id"
  bulk_operations ||--o{ bulk_operation_items : "institute_id,bulk_operation_id"
  institutes ||--o{ sidh_sync_log : "organization_id,institute_id"
  organizations ||--o{ audit_logs : "organization_id"
  institutes ||--o{ audit_logs : "organization_id,institute_id"
```
