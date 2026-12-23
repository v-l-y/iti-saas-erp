import type { paths } from './schema';

// Request bodies come from the generated OpenAPI types, so the forms cannot drift from validation.
export type LoginBody = paths['/auth/login']['post']['requestBody']['content']['application/json'];
export type AcceptInvitationBody = paths['/auth/invitations/accept']['post']['requestBody']['content']['application/json'];
export type OrgUpdateBody = paths['/orgs/{orgId}']['patch']['requestBody']['content']['application/json'];
export type InstituteCreateBody = paths['/orgs/{orgId}/institutes']['post']['requestBody']['content']['application/json'];
export type InstituteUpdateBody = paths['/orgs/{orgId}/institutes/{instId}']['patch']['requestBody']['content']['application/json'];
export type InviteBody = paths['/orgs/{orgId}/invitations']['post']['requestBody']['content']['application/json'];
export type ShiftBody = paths['/orgs/{orgId}/institutes/{instId}/shifts']['post']['requestBody']['content']['application/json'];
export type TradeUnitCreateBody = paths['/orgs/{orgId}/institutes/{instId}/trade-units']['post']['requestBody']['content']['application/json'];
export type TradeUnitUpdateBody = paths['/orgs/{orgId}/institutes/{instId}/trade-units/{unitId}']['patch']['requestBody']['content']['application/json'];
export type MasterTradeBody = paths['/platform/trades']['post']['requestBody']['content']['application/json'];
export type MasterTradeUpdateBody = paths['/platform/trades/{tradeId}']['patch']['requestBody']['content']['application/json'];
export type MasterSubjectBody = paths['/platform/trade-subjects']['post']['requestBody']['content']['application/json'];
export type MasterSubjectUpdateBody = paths['/platform/trade-subjects/{subjectId}']['patch']['requestBody']['content']['application/json'];
export type MasterSessionBody = paths['/platform/academic-sessions']['post']['requestBody']['content']['application/json'];
export type MasterSessionUpdateBody = paths['/platform/academic-sessions/{sessionId}']['patch']['requestBody']['content']['application/json'];
export type SeatMatrixBody = paths['/orgs/{orgId}/institutes/{instId}/seat-matrix']['put']['requestBody']['content']['application/json'];
export type MasterCycleBody = paths['/platform/exam-cycles']['post']['requestBody']['content']['application/json'];
export type MasterCycleUpdateBody = paths['/platform/exam-cycles/{cycleId}']['patch']['requestBody']['content']['application/json'];

// Response shapes as the API routes return them (the OpenAPI response schemas are intentionally loose).
export type UserType = 'STAFF' | 'STUDENT' | 'PLATFORM';
export type OrgStatus = 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'CANCELLED';
export type OrgType = 'SOCIETY' | 'TRUST' | 'COMPANY' | 'INDIVIDUAL' | 'GOVERNMENT';
export type Ownership = 'GOVT' | 'PRIVATE';
export type InstituteStatus = 'ACTIVE' | 'INACTIVE';
export type AffiliationBody = 'NCVT' | 'SCVT';
export type TrainingMode = 'REGULAR' | 'DST';
export type TradeUnitStatus = 'ACTIVE' | 'SUSPENDED' | 'DE_AFFILIATED';

export interface User {
  id: number;
  name: string;
  userType: UserType;
  mfaEnabled?: boolean;
}

export interface LoginResult {
  token: string;
  expiresInHours: number;
  user: User;
}

export interface RoleInfo {
  id: number;
  code: string;
  name: string;
  scope: 'ORGANIZATION' | 'INSTITUTE';
  custom: boolean;
  permissions: string[];
}

export interface PermissionInfo {
  code: string;
  module: string;
  description: string | null;
}

export interface RoleBody {
  code: string;
  name: string;
  scope: 'ORGANIZATION' | 'INSTITUTE';
  base_role_code?: string;
  permissions: string[];
}

export interface RoleUpdateBody {
  name?: string;
  permissions?: string[];
}

export interface Membership {
  membershipId: number;
  organization: { id: number; name: string; status: OrgStatus };
  institute: { id: number; name: string } | null;
  role: { code: string; name: string };
  /** Effective permissions from the API (role grants plus membership overrides). */
  permissions: string[];
}

export interface MeResponse {
  user: User;
  memberships: Membership[];
}

export interface Organization {
  id: number;
  code: string;
  legal_name: string;
  display_name: string;
  org_type: OrgType;
  registration_no: string | null;
  pan: string | null;
  gstin: string | null;
  address_line: string | null;
  state_id: number | null;
  district_id: number | null;
  pin_code: string | null;
  contact_name: string | null;
  contact_mobile: string | null;
  contact_email: string | null;
  status: OrgStatus;
  suspended_reason: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface PlanSummary {
  code: string;
  name: string;
  billing_cycle: 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
  price: string;
  currency: string;
  max_institutes: number | null;
  max_students: number | null;
  max_users: number | null;
  trial_days: number;
}

export interface PlanFeature {
  feature_code: string;
  is_enabled: number;
  limit_value: number | null;
}

export interface ManagedPlan extends PlanSummary {
  id: number;
  is_public: number;
  status: 'ACTIVE' | 'RETIRED';
  features: PlanFeature[];
}

export interface PlanFeatureInput {
  feature_code: string;
  is_enabled?: boolean;
  limit_value?: number | null;
}

export interface PlanBody {
  code: string;
  name: string;
  billing_cycle: 'MONTHLY' | 'QUARTERLY' | 'YEARLY';
  price: number;
  currency?: string;
  max_institutes?: number | null;
  max_students?: number | null;
  max_users?: number | null;
  trial_days?: number;
  is_public?: boolean;
  status?: 'ACTIVE' | 'RETIRED';
  features?: PlanFeatureInput[];
}

export type PlanUpdateBody = Omit<Partial<PlanBody>, 'code'>;

/** A row of GET /platform/organizations (platform administrators only). */
export interface PlatformOrganization {
  id: number;
  code: string;
  display_name: string;
  status: OrgStatus;
  created_at: string;
  plan_code: string | null;
  subscription_status: string | null;
  current_period_end: string | null;
}

export interface CreateOrgBody {
  code: string;
  legal_name: string;
  display_name: string;
  org_type: OrgType;
  plan_code: string;
  registration_no?: string | null;
  contact_name?: string | null;
  contact_mobile?: string | null;
  contact_email?: string | null;
  admin: { email?: string | null; mobile?: string | null };
}

export interface Subscription {
  status: string;
  billing_cycle: string;
  max_institutes: number | null;
  max_students: number | null;
  trial_ends_at: string | null;
  current_period_start: string;
  current_period_end: string;
  plan_code: string;
  plan_name: string;
}

export interface InstituteSummary {
  id: number;
  official_name: string;
  short_name: string | null;
  mis_code: string;
  ownership: Ownership;
  village_city: string;
  district_id: number;
  state_id: number;
  status: InstituteStatus;
  affiliation_valid_until: string | null;
}

export interface Institute extends InstituteSummary {
  organization_id: number;
  address_line: string;
  block_locality: string | null;
  pin_code: string;
  contact_number: string | null;
  email: string | null;
  established_year: number | null;
  affiliation_granted_on: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface Member {
  id: number;
  status: 'ACTIVE' | 'REVOKED';
  created_at: string;
  user_id: number;
  name: string;
  email: string | null;
  mobile: string | null;
  role_code: string;
  role_name: string;
  institute_id: number | null;
  institute_name: string | null;
}

export interface Shift {
  id: number;
  organization_id: number;
  institute_id: number;
  code: string;
  name: string;
  start_time: string;
  end_time: string;
}

export interface TradeUnit {
  id: number;
  cts_trade_id: number;
  trade_name: string;
  trade_type: 'ENGINEERING' | 'NON_ENGINEERING';
  duration_months: number;
  shift_id: number;
  shift_name: string;
  sidh_shift_no: 1 | 2 | 3 | 6 | 7 | 8;
  unit_no: number;
  itsu_code: string | null;
  affiliation_body: AffiliationBody;
  training_mode: TrainingMode;
  affiliation_order_ref: string | null;
  affiliated_from: string | null;
  affiliated_to: string | null;
  sanctioned_seats: number;
  /** Instructors mapped on NIMS in the instructor list. */
  nims_mapped_instructors?: number;
  status: TradeUnitStatus;
}

export interface SeatMatrixRow {
  id: number;
  trade_unit_id: number;
  academic_session_id: number;
  seats_in_matrix: number;
  mapped_instructors: number;
  source: 'SIDH_SYNC' | 'MANUAL_ENTRY';
  captured_at: string;
  trade_name: string;
  unit_no: number;
  sidh_shift_no: number;
  sanctioned_seats: number;
  shift_name: string;
}

export interface State {
  id: number;
  code: string;
  name: string;
}

export interface District {
  id: number;
  state_id: number;
  name: string;
  lgd_code?: number | null;
}

export interface Trade {
  id: number;
  dgt_trade_code: string;
  name: string;
  name_hi: string | null;
  sector: string | null;
  trade_type: 'ENGINEERING' | 'NON_ENGINEERING';
  duration_months: number;
  course_years: number;
  min_qualification: string;
  tenth_subject_rule: 'ANY' | 'SCIENCE_MATHS' | 'SCIENCE_MATHS_OR_VOCATIONAL';
  min_age_years: number;
  seats_per_unit: number;
  curriculum_version: string | null;
  nsqf_level: number | null;
}

export interface AcademicSession {
  id: number;
  session_year: number;
  session_code: string;
  label: string;
}

export interface Intake {
  id: number;
  academic_session_id: number;
  session_label: string;
  training_pattern: string;
  admission_start_date: string | null;
  admission_end_date: string | null;
  training_start_date: string | null;
  training_period_end_date: string | null;
  age_cutoff_date: string | null;
  prn_cutoff_date: string | null;
  no_transfer_from: string | null;
  status: string;
  source_order_reference: string | null;
}

export type AssessmentType =
  | 'TRADE_THEORY'
  | 'WORKSHOP_CALC_SCIENCE'
  | 'ENGINEERING_DRAWING'
  | 'EMPLOYABILITY_SKILLS'
  | 'TRADE_PRACTICAL'
  | 'FORMATIVE'
  | 'OJT_PROJECT'
  | 'OTHER';

export interface TradeSubject {
  id: number;
  cts_trade_id: number;
  trade_name: string;
  course_year: 1 | 2;
  subject_code: string;
  name: string;
  assessment_type: AssessmentType;
  max_marks: number;
  pass_marks: number;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface ExamCycle {
  id: number;
  training_pattern: 'REGULAR' | 'BATCH_I' | 'BATCH_II' | 'ALL';
  code: string;
  name: string;
  cycle_type: 'MAINS' | 'SUPPLEMENTARY' | 'LEFTOVER';
  eligibility_entry_start: string;
  eligibility_entry_end: string;
  exam_start_date: string | null;
  exam_end_date: string | null;
  min_attendance_pct: string;
  min_makeup_attendance_pct: string | null;
  min_fa_pct: string;
  fa_max_marks: number | null;
  cbt_fee_required: number;
  cbt_fee_per_trainee: string | null;
  practical_fee_required: number;
  source_order_reference: string;
}

export interface PermissionOverride {
  permission_code: string;
  effect: 'GRANT' | 'DENY';
}

// —— Masters added with admissions and fees ——
export interface ReservationCategory {
  id: number;
  state_id: number | null;
  code: string;
  name: string;
  sidh_category: 'GENERAL' | 'OBC' | 'SC' | 'ST';
}

export interface HorizontalQuota {
  id: number;
  state_id: number | null;
  code: string;
  name: string;
  is_disability: boolean;
}

/** How a State admits. NOT_SET: no official source was read, so nothing is refused. */
export interface AdmissionPolicyBody {
  authority_name: string | null;
  portal_url: string | null;
  counselling_name: string | null;
  domicile_rule: 'NOT_SET' | 'NOT_REQUIRED' | 'CERTIFICATE' | 'COUNSELLING_SEATS';
  medical_rule: 'NOT_SET' | 'NOT_REQUIRED' | 'GOVT_ITI' | 'ALL_ITI';
  dst_min_age_years: number | null;
  caution_money_rule: 'NOT_SET' | 'ON_LEAVING' | 'AFTER_COMPLETION';
  notes: string | null;
  source_reference: string;
}
export interface AdmissionPolicy extends AdmissionPolicyBody {
  state_id: number;
  updated_at: string;
}

export interface StateSummary extends State {
  has_policy: boolean;
  districts: number;
  institutes: number;
  reservation_year: number | null;
}

export interface TradeExceptionBody {
  min_age_years: number | null;
  min_qualification: '8TH' | '10TH' | '12TH' | null;
  science_required: boolean;
  source_reference: string;
}
export interface TradeException extends TradeExceptionBody {
  cts_trade_id: number;
  trade_name: string;
}

// —— Students and documents ——
export type Gender = 'MALE' | 'FEMALE' | 'OTHERS';
export type Qualification = '8TH' | '10TH' | '12TH' | 'DIPLOMA' | 'GRADUATE_AND_ABOVE';
export type PwdCategory = 'BLIND' | 'DEAF' | 'MOTOR_DISABILITY' | 'MENTAL_DISABILITY';
export type DocType = 'PHOTO' | 'SIGNATURE' | 'AADHAAR' | 'CASTE' | 'INCOME' | 'RESIDENCE' | 'EWS' | 'PWD' | 'MARKSHEET' | 'TC' | 'MIGRATION' | 'OTHER';

export type TenthSubjects = 'SCIENCE_MATHS' | 'VOCATIONAL' | 'OTHER';

export interface Student {
  id: number;
  organization_id: number;
  home_institute_id: number;
  student_code: string;
  full_name: string;
  full_name_hi: string | null;
  father_name: string;
  mother_name: string;
  guardian_name: string | null;
  guardian_relation: string | null;
  date_of_birth: string;
  gender: Gender;
  reservation_category_id: number;
  is_ews: number | boolean;
  is_pwd: number | boolean;
  pwd_category: PwdCategory | null;
  sidh_highest_qualification: Qualification;
  tenth_subjects: TenthSubjects | null;
  aadhaar_last4: string | null;
  apaar_id: string | null;
  apaar_consent_at?: string | null;
  mobile: string;
  email: string | null;
  address_line?: string;
  village_city: string;
  district_id: number;
  state_id: number;
  domicile_state_id: number | null;
  pin_code?: string;
  enrollment_id?: number | null;
  enrollment_status?: string | null;
}

export interface StudentDocument {
  id: number;
  doc_type: DocType;
  document_number: string | null;
  issued_by: string | null;
  issue_date: string | null;
  status: 'UPLOADED' | 'VERIFIED' | 'REJECTED';
  remarks: string | null;
  verified_at: string | null;
  created_at: string;
  file_id?: number;
  original_name: string;
  mime_type: string;
  size_bytes: number;
}

export interface StudentBody {
  home_institute_id: number;
  student_code?: string;
  full_name: string;
  father_name: string;
  mother_name: string;
  date_of_birth: string;
  gender: Gender;
  reservation_category_id: number;
  is_ews?: boolean;
  is_pwd?: boolean;
  pwd_category?: PwdCategory | null;
  sidh_highest_qualification: Qualification;
  tenth_subjects?: TenthSubjects | null;
  domicile_state_id?: number | null;
  aadhaar_last4?: string | null;
  apaar_id?: string | null;
  apaar_consent_at?: string | null;
  full_name_hi?: string | null;
  guardian_name?: string | null;
  guardian_relation?: string | null;
  mobile: string;
  email?: string | null;
  address_line: string;
  village_city: string;
  district_id: number;
  state_id: number;
  pin_code: string;
}

/** Marks and percentages come as text with two decimals. */
export interface StudentQualification {
  id: number;
  level: '8TH' | '10TH' | '12TH' | 'ITI' | 'DIPLOMA' | 'GRADUATE' | 'OTHER';
  board_university: string;
  institution_name: string | null;
  passing_year: number;
  roll_number: string | null;
  result_type: 'MARKS' | 'CGPA' | 'GRADE';
  marks_obtained: string | null;
  max_marks: string | null;
  cgpa: string | null;
  grade: string | null;
  percentage: string | null;
  certificate_file_id: number | null;
  verified_at: string | null;
}

export type QualificationBody = Omit<StudentQualification, 'id' | 'verified_at' | 'marks_obtained' | 'max_marks' | 'cgpa' | 'grade' | 'percentage'> & {
  marks_obtained?: number | null;
  max_marks?: number | null;
  cgpa?: number | null;
  grade?: string | null;
  percentage?: number | null;
};

export interface StudentDocumentBody {
  doc_type: DocType;
  document_number?: string | null;
  issued_by?: string | null;
  issue_date?: string | null;
  remarks?: string | null;
  original_name: string;
  mime_type: string;
  content_base64: string;
}

// —— Batches, admissions and enrollments ——
export interface Batch {
  id: number;
  institute_id: number;
  trade_unit_id: number;
  academic_intake_id: number;
  batch_code: string;
  seat_capacity: number;
  status: string;
  trade_name: string;
  duration_months: number;
  unit_no: number;
  sidh_shift_no: number;
  training_pattern: string;
  admission_start_date: string | null;
  admission_end_date: string;
  training_start_date: string | null;
  training_period_end_date: string | null;
  session_label: string;
}

export interface BatchBody {
  trade_unit_id: number;
  academic_intake_id: number;
  batch_code?: string;
  seat_capacity?: number;
}

export type AdmissionMode = 'MERIT' | 'ITICAT' | 'COUNSELLING' | 'DIRECTORATE_ENROLLMENT' | 'DIRECT' | 'MANAGEMENT';
export type AdmissionStatus = 'DRAFT' | 'SUBMITTED' | 'UNDER_REVIEW' | 'RETURNED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export type EnrollmentStatus = 'PROVISIONAL' | 'ACTIVE' | 'COMPLETED' | 'WITHDRAWN' | 'CANCELLED' | 'TRANSFERRED_OUT' | 'DEACTIVATED';

export interface AdmissionDocument {
  doc_type: string;
  required: boolean;
  status: 'VERIFIED' | 'UPLOADED' | 'REJECTED' | 'MISSING';
}

export interface Admission {
  id: number;
  /** Only in lists. */
  trade_name?: string;
  institute_id: number;
  student_id: number;
  batch_id: number;
  application_number: string;
  state_reg_number: string | null;
  trainee_type: 'REGULAR' | 'PRIVATE';
  application_date: string;
  admission_date: string | null;
  admission_mode: AdmissionMode;
  iticat_roll_number: string | null;
  merit_rank: number | null;
  seat_category_id: number;
  horizontal_quota_id: number | null;
  seat_pool: string;
  counselling_round: string;
  seat_district_id?: number | null;
  status: AdmissionStatus;
  reviewed_at: string | null;
  review_remarks: string | null;
  student_code: string;
  student_name: string;
  mobile: string;
  batch_code: string;
  enrollment_id: number | null;
  enrollment_status: EnrollmentStatus | null;
  medical_fit_on?: string | null;
  medical_certificate_file_id?: number | null;
}

export interface AdmissionBody {
  student_id: number;
  batch_id: number;
  trainee_type?: 'REGULAR' | 'PRIVATE';
  application_date?: string;
  application_number?: string;
  admission_mode: AdmissionMode;
  iticat_roll_number?: string | null;
  merit_rank?: number | null;
  seat_category_id: number;
  horizontal_quota_id?: number | null;
  seat_pool?: 'DISTRICT' | 'OPEN' | 'DIRECT' | 'MANAGEMENT' | 'NOT_APPLICABLE' | 'STATE' | 'OTHER_STATE';
  counselling_round?: 'ONLINE' | 'MOP_UP' | 'SPOT' | 'NOT_APPLICABLE' | `ROUND_${1 | 2 | 3 | 4 | 5 | 6}`;
  seat_district_id?: number | null;
  medical_fit_on?: string | null;
  medical_certificate_file_id?: number | null;
  state_reg_number?: string | null;
}

export interface AdmissionStatusHistory {
  id: number;
  from_status: string | null;
  to_status: string;
  remarks: string | null;
  changed_at: string;
}

export interface Enrollment {
  id: number;
  /** Only in lists. */
  trade_name?: string;
  mobile?: string;
  institute_id: number;
  admission_id: number;
  student_id: number;
  batch_id: number;
  current_course_year: number;
  prn: string | null;
  status: EnrollmentStatus;
  enrolled_at: string;
  confirmed_at: string | null;
  ended_at: string | null;
  ended_reason: string | null;
  seat_released: number | boolean;
  transferred_from_enrollment_id: number | null;
  student_code: string;
  student_name: string;
  batch_code: string;
  application_number: string;
  fee_account_id: number | null;
}

export interface TraineeVerification {
  id: number;
  attempt_no: number;
  method: string;
  status: string;
  prn_issued: string | null;
  failure_reason: string | null;
  non_aadhaar_reason: string | null;
  nodal_iti_mis_code: string | null;
  initiated_at: string;
}

export interface VerificationBody {
  method: 'AADHAAR' | 'APAAR' | 'NON_AADHAAR';
  consent_collected_at?: string | null;
  consent_file_id?: number | null;
  nodal_iti_mis_code?: string | null;
  non_aadhaar_reason?: string | null;
  status?: 'PENDING' | 'VERIFIED' | 'FAILED' | 'CANCELLED';
  prn_issued?: string | null;
  failure_reason?: string | null;
}

// —— Fees ——
export type PaymentMethod = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CARD' | 'CHEQUE' | 'DD' | 'OTHER';
export type RefundMethod = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'OTHER';
export type ApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'PAID';

export interface FeeHead {
  id: number;
  head_code: string;
  head_name: string;
  is_refundable: number | boolean;
  sort_order: number;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface FeeHeadBody {
  head_code: string;
  head_name: string;
  is_refundable?: boolean;
  sort_order?: number;
  status?: 'ACTIVE' | 'INACTIVE';
}

export type FeeHeadUpdateBody = Partial<FeeHeadBody>;

export interface MasterIntakeBody {
  academic_session_id: number;
  training_pattern: 'REGULAR' | 'BATCH_I' | 'BATCH_II';
  admission_start_date?: string | null;
  admission_end_date: string;
  training_start_date: string;
  training_period_end_date: string;
  expected_exam_period?: string | null;
  age_cutoff_date?: string | null;
  verification_start_date?: string | null;
  prn_cutoff_date?: string | null;
  no_transfer_from?: string | null;
  source_order_reference: string;
  status?: 'PLANNED' | 'ACTIVE' | 'COMPLETED';
}

export type MasterIntakeUpdateBody = Partial<MasterIntakeBody> & { change_reason?: string };

export interface NormativeCapYearlyInput {
  fee_year: number;
  annual_fee: number;
  confirmation_reference: string;
}

export interface NormativeCapBody {
  state_id?: number | null;
  trade_type: 'ENGINEERING' | 'NON_ENGINEERING';
  base_annual_fee: number;
  escalation_pct?: number;
  escalation_start_year?: number | null;
  escalation_method?: 'SIMPLE' | 'COMPOUND' | 'NOT_SPECIFIED';
  effective_from: string;
  effective_to?: string | null;
  review_due_year?: number | null;
  source_order_reference: string;
  yearly?: NormativeCapYearlyInput[];
}

export type NormativeCapUpdateBody = Omit<Partial<NormativeCapBody>, 'yearly'>;
export type NormativeYearlyBody = NormativeCapYearlyInput;

export interface IntakeDateHistoryRow {
  id: number;
  academic_intake_id: number;
  field_name: string;
  old_value: string | null;
  new_value: string | null;
  source_order_reference: string | null;
  change_reason: string | null;
  changed_by: number;
  changed_at: string;
}

export interface NormativeFeeYear {
  normative_fee_cap_id: number;
  fee_year: number;
  annual_fee: string;
  confirmation_reference: string;
}

export interface NormativeFeeCap {
  id: number;
  state_id: number | null;
  trade_type: 'ENGINEERING' | 'NON_ENGINEERING';
  base_annual_fee: string;
  escalation_pct: string;
  escalation_start_year: number | null;
  escalation_method: 'SIMPLE' | 'COMPOUND' | 'NOT_SPECIFIED';
  effective_from: string;
  effective_to: string | null;
  review_due_year: number | null;
  source_order_reference: string;
  yearly: NormativeFeeYear[];
  /** What a private ITI may charge this year and next; only in the list for institutes. */
  limits?: { fee_year: number; annual_fee: string }[];
}

export interface FeeStructure {
  id: number;
  institute_id: number | null;
  cts_trade_id: number;
  reservation_category_id: number | null;
  structure_code: string;
  structure_name: string;
  version_no: number;
  effective_from: string;
  effective_to: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'INACTIVE';
  trade_name: string;
  institute_name: string | null;
  reservation_category_name: string | null;
}

export interface FeeStructureItem {
  id: number;
  fee_head_id: number;
  course_year: 1 | 2;
  amount: string;
  head_code: string;
  head_name: string;
  is_refundable: number | boolean;
}

export interface FeeStructureDetail extends FeeStructure {
  items: FeeStructureItem[];
}

export interface FeeStructureItemBody {
  fee_head_id: number;
  course_year: 1 | 2;
  amount: number;
}

export interface FeeStructureBody {
  cts_trade_id: number;
  reservation_category_id?: number | null;
  structure_code: string;
  structure_name: string;
  effective_from: string;
  effective_to?: string | null;
  version_no?: number;
  items: FeeStructureItemBody[];
}

export interface FeeAccount {
  id: number;
  institute_id: number;
  enrollment_id: number;
  fee_structure_id: number;
  batch_id: number;
  academic_session_id: number;
  account_status: 'OPEN' | 'CLOSED';
  next_due_date: string | null;
  opening_reason: string | null;
  created_at: string;
  enrollment_status: EnrollmentStatus;
  current_course_year: number;
  prn: string | null;
  student_code: string;
  student_name: string;
  mobile: string;
  batch_code: string;
  trade_name: string;
  session_label: string;
  structure_code: string;
  structure_name: string;
  structure_version: number;
  total_debit: string;
  total_credit: string;
  balance: string;
}

export interface FeeCharge {
  id: number;
  fee_head_id: number;
  course_year: number;
  charge_type: string;
  description: string;
  amount: string;
  charged_at: string;
  head_code: string;
  head_name: string;
  outstanding_amount: string;
  outstanding_cents: number;
}

export interface FeeAccountDetail {
  account: FeeAccount;
  balance: { total_debit: string; total_credit: string; balance: string };
  charges: FeeCharge[];
  ledger: { id: number; entry_type: string; source_type: string; debit_amount: string; credit_amount: string; narration: string; posted_at: string }[];
  payments: FeePayment[];
  waivers: FeeWaiver[];
  refunds: FeeRefund[];
  adjustments: FeeAdjustment[];
  reversals: FeePaymentReversal[];
  dueUpdates: { id: number; change_source: string; previous_due_date: string | null; next_due_date: string | null; reason: string | null; created_at: string }[];
}

export interface FeeSettlement {
  /** FULL: left before training started. REFUNDABLE_HEADS: only caution money, less dues. NOT_REFUNDABLE: the State returns it only after completion. */
  rule: 'FULL' | 'REFUNDABLE_HEADS' | 'NOT_REFUNDABLE';
  blocked_code: 'TRAINING_NOT_ENDED' | 'OPEN_REFUND_EXISTS' | 'NOTHING_TO_SETTLE' | null;
  training_start_date: string;
  ended_on: string | null;
  balance: string;
  refund_amount: string;
  due_amount: string;
  open_refund: Pick<FeeRefund, 'id' | 'refund_number' | 'amount' | 'status'> | null;
  lines: { charge_id: number; course_year: number; description: string; head_code: string; head_name: string; credit_amount: string }[];
}

export interface FeeChargeBody {
  fee_head_id: number;
  charge_type: 'MISC' | 'LATE_FINE';
  amount: number;
  course_year?: 1 | 2;
  description: string;
}

export interface CashDrawer {
  id: number;
  institute_id: number;
  status: 'OPEN' | 'CLOSED';
  opened_by: number;
  opened_at: string;
  opened_by_name: string;
  closed_by_name: string | null;
  closed_at: string | null;
  opening_balance: string;
  expected_closing_balance: string | null;
  actual_closing_balance: string | null;
  difference_amount: string | null;
  closing_note: string | null;
  current_expected_balance?: string | null;
}

export interface CashDrawerMovement {
  id: number;
  movement_type: string;
  amount: string;
  reason: string | null;
  created_by_name?: string;
  created_at: string;
}

export interface FeePayment {
  id: number;
  payment_number: string;
  student_fee_account_id: number;
  amount: string;
  payment_method: PaymentMethod;
  reference_number: string | null;
  payer_name: string | null;
  payment_date: string;
  status: 'POSTED' | 'REVERSED';
  collected_by_name?: string;
  student_code?: string;
  student_name?: string;
  receipt_id?: number | null;
  receipt_number?: string | null;
  receipt_status?: string | null;
}

export interface FeeReceipt {
  id: number;
  fee_payment_id: number;
  receipt_number: string;
  received_amount: string;
  payment_method: PaymentMethod;
  payment_reference: string | null;
  student_name_snapshot: string;
  trade_snapshot: string;
  head_breakup_snapshot: string;
  status: 'ISSUED' | 'VOID';
  print_count: number;
  void_reason: string | null;
  issued_at: string;
  payment_number?: string;
}

export interface PaymentBody {
  student_fee_account_id: number;
  amount: number;
  payment_method: PaymentMethod;
  reference_number?: string | null;
  payer_name?: string | null;
  payment_date?: string;
  idempotency_key?: string;
  receipt_book_number?: string | null;
  allocations?: { charge_id: number; amount: number }[];
}

export interface PaymentResult {
  paymentId: number;
  paymentNumber: string;
  receiptId: number | null;
  receiptNumber: string | null;
  payment: FeePayment;
  receipt: FeeReceipt | null;
  allocations: { id: number; student_fee_charge_id: number; allocated_amount: string; head_code: string; head_name: string; description: string }[];
}

/** All that stands on a printed receipt. */
export interface ReceiptDetail {
  receipt: FeeReceipt;
  payment: FeePayment;
  allocations: PaymentResult['allocations'];
  institute: {
    logo_url: string | null;
    official_name: string;
    mis_code: string;
    organization_name: string;
    address_line: string;
    village_city: string;
    district_name: string;
    state_name: string;
    pin_code: string;
    contact_number: string | null;
    email: string | null;
  };
}

export interface FeeWaiver {
  id: number;
  waiver_number: string;
  student_fee_account_id: number;
  waiver_type: string;
  scheme_name: string | null;
  amount: string;
  reason: string;
  status: ApprovalStatus;
  student_code?: string;
  student_name?: string;
  requested_by: number;
  decided_by: number | null;
  requested_by_name?: string;
  decided_by_name?: string | null;
  decision_reason?: string | null;
  created_at: string;
  institute_name?: string | null;
  mis_code?: string;
}

export interface FeeAdjustment {
  id: number;
  adjustment_number: string;
  student_fee_charge_id: number;
  adjustment_type: 'DEBIT' | 'CREDIT';
  amount: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  student_fee_account_id?: number;
  head_code?: string;
  head_name?: string;
  charge_description?: string;
  requested_by: number;
  decided_by: number | null;
  requested_by_name?: string;
  decided_by_name?: string | null;
  decision_reason?: string | null;
  created_at: string;
}

export interface FeeRefund {
  id: number;
  refund_number: string;
  student_fee_account_id: number;
  amount: string;
  refund_method: RefundMethod;
  reference_number: string | null;
  reason: string;
  status: ApprovalStatus;
  student_code?: string;
  student_name?: string;
  requested_by: number;
  decided_by: number | null;
  requested_by_name?: string;
  decided_by_name?: string | null;
  paid_by_name?: string | null;
  decision_reason?: string | null;
  created_at: string;
  institute_name?: string | null;
  mis_code?: string;
}

export interface FeePaymentReversal {
  id: number;
  reversal_number: string;
  original_payment_id: number;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'EXECUTED';
  payment_number?: string;
  payment_amount?: string;
  student_code?: string;
  student_name?: string;
  requested_by: number;
  decided_by: number | null;
  requested_by_name?: string;
  decided_by_name?: string | null;
  executed_by_name?: string | null;
  created_at: string;
}

export interface FeeReportDayBook {
  date_from: string;
  date_to: string;
  payments: (FeePayment & { collected_by_name: string })[];
  refunds: (FeeRefund & { refunded_at: string | null })[];
  collectionsByMode: { payment_method: string; payment_count: number; total_amount: string }[];
  refundsByMode: { refund_method: string; refund_count: number; total_amount: string }[];
  totals: { collected: string; refunded: string; net: string };
}

export interface FeeReportHeadWise {
  rows: { institute_id: number; institute_name: string; mis_code: string; head_code: string; head_name: string; payment_count: number; collected_amount: string }[];
  totalCollected: string;
}

export interface FeeReportOutstanding {
  rows: (FeeAccount & { student_id: number })[];
  totalOutstanding: string;
  bySession: { session_id: number; session_label: string; account_count: number; outstanding_amount: string }[];
  byBatch: { batch_id: number; batch_code: string; session_id: number; account_count: number; outstanding_amount: string }[];
}

export interface FeeReportDefaulters {
  as_on: string;
  count: number;
  totalOutstanding: string;
  defaulters: (FeeAccount & { student_id: number; overdue_days: number | null })[];
}

export interface FeeReportDrawerReconciliation {
  drawers: (CashDrawer & { cash_in: string; cash_out: string; movement_count: number; reconciled: boolean | null })[];
  totals: { cash_in: string; cash_out: string; expected_closing_balance: string; actual_closing_balance: string; difference_amount: string };
}

export interface FeeReportWaiverRefundRegister {
  waivers: FeeWaiver[];
  refunds: FeeRefund[];
  totals: { approvedWaiverAmount: string; paidRefundAmount: string };
}

// Attendance
export type AttendanceDayType = 'WORKING' | 'HOLIDAY' | 'EXAM' | 'OJT';
export type AttendanceMark = 'PRESENT' | 'ABSENT' | 'LEAVE' | 'HALF_DAY' | 'OJT_PRESENT';

export interface AttendanceCourseYear {
  id: number;
  batch_id: number;
  course_year: number;
  training_start_date: string;
  expected_end_date: string;
  planning_status: string;
  batch_code: string;
  trade_name: string;
  unit_no: number;
  session_label: string;
}

export interface WorkingDay {
  work_date: string;
  day_type: AttendanceDayType;
  remarks: string | null;
  marked?: number;
}

interface AttendanceTrainee {
  enrollment_id: number;
  student_code: string;
  student_name: string;
  father_name: string;
  enrollment_status: string;
}

export interface AttendanceDailyRow extends AttendanceTrainee {
  mark: AttendanceMark | null;
  marked_by_name: string | null;
  marked_at: string | null;
  correction_reason: string | null;
}

export interface AttendanceMonthlyRow extends AttendanceTrainee {
  working_days: number | null;
  present_days: number | null;
  has_daily_marks: boolean;
}

export interface AttendanceSummaryRow extends AttendanceTrainee {
  working_days: number;
  present_days: number;
  unmarked_days: number;
  attendance_pct: number | null;
  attendance_pct_with_makeup: number | null;
  result: 'NO_DATA' | 'OK' | 'OK_WITH_MAKEUP' | 'MAKEUP_POSSIBLE' | 'SHORT';
}

export interface AttendanceMakeup {
  id: number;
  enrollment_id: number;
  exam_cycle_id: number;
  exam_cycle_name: string;
  attendance_pct_before: string;
  makeup_days: string;
  from_date: string;
  to_date: string;
  remarks: string | null;
  status: 'PLANNED' | 'COMPLETED' | 'CANCELLED';
  approved_by_name: string;
}

export interface AttendanceSummary {
  min_attendance_pct: number;
  min_makeup_attendance_pct: number | null;
  trainees: AttendanceSummaryRow[];
  makeups: AttendanceMakeup[];
}

// Formative assessment
export type AssessmentParty = 'ITI' | 'INDUSTRY';
export type FormativeProblem = 'NO_MARKS' | 'MARKS_MISSING' | 'PARTY_MISSING' | 'SCHEME_MISMATCH';

export interface FormativeComponent {
  assessment_component: string;
  assessed_by_party: AssessmentParty;
  max_marks: number;
  assessed_on: string | null;
  assessed_by_staff_id: number | null;
}

export interface FormativeRow extends AttendanceTrainee {
  locked: boolean;
  /** In the order of the components; null = no mark. */
  marks: (number | null)[];
  total_marks: number;
  total_max: number;
  pct: number | null;
  problem: FormativeProblem | null;
}

export interface FormativeSheet {
  is_dst: boolean;
  scheme_max_marks: number | null;
  components: FormativeComponent[];
  assessors: { id: number; name: string; designation: string }[];
  trainees: FormativeRow[];
}

// Exam fee and eligibility
export type ExamFeeType = 'CBT' | 'PRACTICAL';
export type EligibilityStatus = 'ELIGIBLE' | 'ELIGIBLE_WITH_MAKEUP' | 'NOT_ELIGIBLE';
export type EligibilityReason = 'ATTENDANCE' | 'DECLARATION' | 'FA' | 'FA_INCOMPLETE' | 'CBT_FEE' | 'PRACTICAL_FEE' | 'LEARNING_HOURS' | 'OJT_HOURS' | 'PASSED' | 'PRN';

export interface ExamFeePayment {
  id: number;
  fee_type: ExamFeeType;
  payer_type: 'ITI' | 'TRAINEE';
  payment_channel: 'SIDH_ONLINE' | 'NIMI_BULK_DEPOSIT';
  sidh_transaction_ref: string;
  total_amount: string;
  paid_on: string;
  entered_by_name: string;
  has_proof: boolean;
  items: { enrollment_id: number; amount: string; student_code: string; student_name: string }[];
}

export interface EligibilityRow extends AttendanceTrainee {
  prn: string | null;
  working_days: number;
  present_days: number;
  unmarked_days: number;
  makeup_days: number;
  attendance_pct: number;
  attendance_pct_with_makeup: number;
  fa_marks: number;
  fa_max_marks: number;
  fa_pct: number;
  fa_problem: FormativeProblem | null;
  cbt_fee_paid: boolean;
  practical_fee_paid: boolean;
  learning_hours: number | null;
  ojt_hours: number | null;
  needs_declaration: boolean;
  status: EligibilityStatus;
  reasons: EligibilityReason[];
  saved: {
    id: number;
    status: EligibilityStatus;
    reasons: EligibilityReason[];
    attendance_pct: number;
    fa_pct: number;
    finalised_at: string | null;
    declared_at: string | null;
    sidh_uploaded_at: string | null;
    hall_ticket_number: string | null;
    outdated: boolean;
  } | null;
}

export interface EligibilityList {
  rules: {
    min_attendance_pct: number;
    min_makeup_attendance_pct: number | null;
    min_fa_pct: number;
    fa_max_marks: number | null;
    cbt_fee_required: boolean;
    cbt_fee_per_trainee: number | null;
    practical_fee_required: boolean;
    min_learning_hours: number | null;
    min_ojt_hours: number | null;
  };
  trainees: EligibilityRow[];
}

export type AttemptResult = 'PENDING' | 'PASS' | 'FAIL' | 'ABSENT' | 'WITHHELD';
export type MarksSource = 'CBT' | 'PRACTICAL_EXAMINER' | 'ITI_OJT_PROJECT' | 'ITI_FORMATIVE';

export interface ResultSubject {
  id: number;
  subject_code: string;
  name: string;
  assessment_type: string;
  marks_source: MarksSource;
  max_marks: number;
  pass_marks: number;
}

export interface ExamAttempt {
  id: number;
  attempt_no: number;
  exam_cycle_id: number;
  exam_cycle_name: string;
  exam_roll_number: string | null;
  cbt_centre_name: string | null;
  practical_centre_name: string | null;
  result: AttemptResult;
  /** Shown instead of "Fail" for the first year of a 2-year trade (admission year 2025 and later). */
  promoted_with_back: boolean;
  result_declared_on: string | null;
  source_reference: string | null;
  total_marks: number | null;
  max_marks: number | null;
  percentage: number | null;
  /** The marksheet shows OJT or project work as a grade, outside the total. */
  ojt_grade: string | null;
  /** False for an attempt sat at another ITI before a transfer. */
  here: boolean;
  latest: boolean;
  subjects: { trade_subject_id: number; marks_obtained: number | null; max_marks: number; pass_marks: number; is_absent: boolean; marks_source: MarksSource; result: 'PASS' | 'FAIL' | 'ABSENT' | 'PENDING' }[];
}

export interface ResultTrainee extends AttendanceTrainee {
  prn: string | null;
  eligible: boolean;
  hall_ticket_number: string | null;
  /** Error code of the reason no further attempt can start, if any. */
  blocked: string | null;
  next_attempt_no: number | null;
  open_subject_ids: number[];
  formative_marks: Record<number, number>;
  attempts: ExamAttempt[];
}

export interface ResultCorrection {
  id: number;
  subject_name: string;
  /** null when the trainee was absent. */
  old_marks: string | null;
  new_marks: string | null;
  reason: string;
  order_reference: string;
  corrected_at: string;
  corrected_by_name: string;
}

export interface ResultList {
  subjects: ResultSubject[];
  trainees: ResultTrainee[];
}

export interface ResultsSave {
  exam_cycle_id: number;
  course_year_id: number;
  result_declared_on?: string;
  source_reference?: string;
  cbt_centre_name?: string | null;
  practical_centre_name?: string | null;
  trainees: {
    enrollment_id: number;
    exam_roll_number?: string | null;
    withheld?: boolean;
    without_eligibility_reason?: string;
    marks: { trade_subject_id: number; marks_obtained: number | null; is_absent?: boolean }[];
  }[];
}

export type CertificateType = 'NTC' | 'PROVISIONAL_NTC' | 'MARKSHEET' | 'TC' | 'CHARACTER' | 'BONAFIDE' | 'MIGRATION';
export type CertificateStatus = 'DRAFT' | 'RECEIVED' | 'ISSUED' | 'HANDED_OVER' | 'CANCELLED';

export interface Certificate {
  id: number;
  certificate_type: CertificateType;
  course_year: number | null;
  certificate_number: string | null;
  issue_date: string | null;
  status: CertificateStatus;
  received_at: string | null;
  handed_over_to: string | null;
  handed_over_relation: string | null;
  handed_over_at: string | null;
  cancel_reason: string | null;
  authority_name: string;
  has_file: boolean;
}

export interface CertificateTrainee extends AttendanceTrainee {
  prn: string | null;
  years: { course_year: number; result: AttemptResult | null; promoted_with_back: boolean; percentage: number | null; attempts: number; marksheet_problem: string | null }[];
  ntc_problem: string | null;
  certificates: Certificate[];
}

export type UploadedScan = { original_name: string; content_base64: string } | null;

export type NimsStatus = 'NOT_REGISTERED' | 'REGISTERED' | 'SENT_BACK' | 'APPROVED' | 'REJECTED';
export type StaffType = 'PRINCIPAL' | 'TRADE_INSTRUCTOR' | 'WORKSHOP_CALC_SCIENCE' | 'ENGINEERING_DRAWING' | 'EMPLOYABILITY_SKILLS' | 'OFFICE' | 'OTHER';
export type SubjectRole = 'TRADE' | 'WORKSHOP_CALC_SCIENCE' | 'ENGINEERING_DRAWING' | 'EMPLOYABILITY_SKILLS';

export interface InstructorAssignment {
  id: number;
  trade_unit_id: number;
  trade_name: string;
  unit_no: number;
  sidh_shift_no: number;
  subject_role: SubjectRole;
  assigned_from: string;
  assigned_to: string | null;
  nims_mapping_status: 'NOT_MAPPED' | 'MAPPED' | 'UNMAPPED';
}

export interface InstituteStaff {
  id: number;
  employee_code: string;
  full_name: string;
  mobile: string;
  staff_type: StaffType;
  designation: string;
  nims_status: NimsStatus;
  authorized_iti_mis_code: string | null;
  iprn: string | null;
  joining_date: string;
  relieving_date: string | null;
  status: 'ACTIVE' | 'RELIEVED';
  assignments: InstructorAssignment[];
  [field: string]: unknown;
}

export interface DstMou {
  id: number;
  trade_unit_id: number;
  trade_name: string;
  unit_no: number;
  sidh_shift_no: number;
  industry_name: string;
  industry_employees: number | null;
  industry_avg_turnover: number | null;
  mou_start_date: string;
  mou_end_date: string;
  dgt_order_reference: string | null;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'TERMINATED';
  has_mou_file: boolean;
  has_ojt_plan: boolean;
  [field: string]: unknown;
}

export type AffiliationEventType = 'NEW_AFFILIATION' | 'ADD_TRADE_UNIT' | 'SHIFTING_LOCATION' | 'NAME_CHANGE' | 'MERGER' | 'SCVT_TO_NCVET_CONVERSION' | 'DST_CONVERSION' | 'RENEWAL' | 'DE_AFFILIATION' | 'GRADING' | 'INSPECTION' | 'OTHER';

export interface AffiliationEvent {
  id: number;
  event_type: AffiliationEventType;
  trade_name: string | null;
  unit_no: number | null;
  portal_application_no: string | null;
  applied_on: string | null;
  order_number: string | null;
  order_date: string | null;
  effective_date: string | null;
  new_value: { official_name?: string; address_line?: string } | null;
  status: 'DRAFT' | 'APPLIED' | 'UNDER_INSPECTION' | 'APPROVED' | 'REJECTED' | 'WITHDRAWN';
  remarks: string | null;
  has_file: boolean;
}

export type ComplianceRecordType = 'WATER_QUALITY_TEST' | 'WATER_DISINFECTION_LOG' | 'EVACUATION_DRILL' | 'EVACUATION_TEAM_TRAINING' | 'STRUCTURAL_AUDIT' | 'STRUCTURAL_SAFETY_CERTIFICATE' | 'FIRE_SAFETY_CERTIFICATE' | 'LAND_LEASE_DEED' | 'ELECTRICITY_BILL' | 'STAFF_SALARY_PROOF' | 'GEO_TAGGED_PHOTOS' | 'OTHER';

export interface ComplianceRecord {
  id: number;
  record_type: ComplianceRecordType;
  title: string;
  record_date: string;
  valid_until: string | null;
  next_due_date: string | null;
  issued_by: string | null;
  has_file: boolean;
}

export type ReminderCode = 'AFFILIATION_EXPIRED' | 'AFFILIATION_RENEWAL_DUE' | 'AFFILIATION_DATE_MISSING' | 'DST_MOU_MISSING' | 'DST_REAPPLY_DUE' | 'THIRD_SHIFT_EXCESS' | 'RECORD_OVERDUE' | 'RECORD_DUE' | 'INSTRUCTOR_NO_IPRN' | 'UNIT_NO_INSTRUCTOR';

export interface Reminder {
  code: ReminderCode;
  urgent: boolean;
  institute_id: number;
  due_date: string | null;
  subject: string | null;
}

export interface ComplianceOverview {
  institute: { ownership: 'GOVT' | 'PRIVATE'; affiliation_granted_on: string | null; affiliation_valid_until: string | null };
  gradings: { academic_session_id: number; session_label: string; grading_score: number; source_reference: string }[];
  reminders: Reminder[];
}

export interface InvoiceRow {
  id: number;
  organization_id: number;
  organization_name: string;
  invoice_number: string;
  plan_name: string | null;
  period_start: string;
  period_end: string;
  total: string;
  paid: string;
  status: 'DRAFT' | 'ISSUED' | 'PAID' | 'VOID';
  due_date: string | null;
  issued_at: string | null;
  paid_at: string | null;
}

export interface Invoice extends Omit<InvoiceRow, 'organization_name' | 'paid'> {
  subtotal: string;
  gst_rate_pct: string;
  cgst: string;
  sgst: string;
  igst: string;
  supplier_name: string | null;
  supplier_address: string | null;
  supplier_gstin: string | null;
  sac_code: string | null;
  billed_name: string | null;
  billed_address: string | null;
  billed_gstin: string | null;
  supply_state_code: string | null;
  void_reason: string | null;
}

export interface InvoicePayment {
  id: number;
  amount: string;
  method: string;
  reference_number: string | null;
  status: 'PENDING' | 'SUCCESS' | 'FAILED' | 'REFUNDED';
  paid_at: string | null;
  cancel_reason: string | null;
}

export interface InvoiceDetail { invoice: Invoice; payments: InvoicePayment[] }

export interface OrganizationUsage {
  usage: { institutes: number; active_students: number; users: number; storage_mb: number };
  limits: { institutes: number | null; active_students: number | null; users: number | null };
  history: { snapshot_date: string; institutes: number; active_students: number; users: number; storage_mb: number }[];
}

/** Figures are null where the person may not see them. */
export interface DashboardFigures {
  sanctioned_seats: number | null;
  trainees: number | null;
  without_prn: number | null;
  applications_open: number | null;
  fee_outstanding: string | null;
  collected_today: string | null;
  collected_this_month: string | null;
  attendance_marked: number | null;
  attendance_present: number | null;
  compliance_urgent: number | null;
  compliance_open: number | null;
}

export interface Dashboard {
  date: string;
  institutes: (DashboardFigures & { institute_id: number; name: string; mis_code: string })[];
  totals: DashboardFigures;
}

export type NotificationChannel = 'EMAIL' | 'SMS' | 'WHATSAPP';
export type NotificationRuleCode = 'FEE_DUE' | 'COMPLIANCE_DIGEST';

export interface NotificationRule {
  rule_code: NotificationRuleCode;
  is_enabled: boolean;
  channel: NotificationChannel;
  language: 'en' | 'hi';
  every_days: number;
  last_run_on: string | null;
}

export interface NotificationOverview {
  rules: NotificationRule[];
  channels: NotificationChannel[];
  messages: {
    id: number;
    template_code: NotificationRuleCode;
    channel: NotificationChannel;
    recipient: string;
    status: 'PENDING' | 'SENDING' | 'SENT' | 'FAILED' | 'CANCELLED';
    last_error: string | null;
    created_at: string;
    sent_at: string | null;
  }[];
}

export interface ReservationShare {
  id: number;
  code: string;
  name: string;
  percentage: string | null;
}

export interface ReservationRulesBody {
  state_id: number;
  admission_year: number;
  source_reference: string;
  categories: { reservation_category_id: number; percentage: number }[];
  quotas: { horizontal_quota_id: number; percentage: number }[];
}

interface CategorySeats {
  id: number;
  code: string;
  name: string;
  percentage: number;
  seats: number;
  taken: number;
}

export interface SeatReservation {
  rules_known: boolean;
  sources: string[];
  trades: { trade_id: number; trade_name: string; seats: number; taken: number; categories: CategorySeats[]; quotas: CategorySeats[] }[];
}

export interface AuditLogEntry {
  id: number;
  created_at: string;
  action: string;
  entity_type: string | null;
  entity_id: number | null;
  outcome: 'SUCCESS' | 'DENIED' | 'FAILED';
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  ip_address: string | null;
  institute_id: number | null;
  institute_name: string | null;
  user_name: string | null;
}

export interface SidhTrainee {
  enrollment_id: number;
  student_code: string;
  batch_code: string;
  prn: string | null;
  problems: { field: string; problem: string }[];
  /** Field names of the SIDH upload, in its order. */
  record: Record<string, string>;
}

export type CalendarEventType = 'EXAM_FORM' | 'CBT_EXAM' | 'PRACTICAL_EXAM' | 'RESULT' | 'HOLIDAY' | 'OTHER';

export interface CalendarEventBody {
  academic_intake_id: number;
  course_year: number | null;
  event_type: CalendarEventType;
  title: string;
  start_date: string;
  end_date: string | null;
  source_order_reference: string;
}

export interface CalendarEvent extends Omit<CalendarEventBody, 'source_order_reference'> {
  id: number;
  source_order_reference: string | null;
  session_label: string;
  training_pattern: string;
}

export interface CalendarDate {
  kind: string;
  title: string;
  training_pattern: string;
  course_year: number | null;
  start_date: string;
  end_date: string | null;
  source_order_reference: string | null;
}
