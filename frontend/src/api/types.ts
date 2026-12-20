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
