import { request } from './client';
import type {
  AcceptInvitationBody,
  AcademicSession,
  CreateOrgBody,
  District,
  AssessmentParty,
  AttendanceCourseYear,
  AttendanceDailyRow,
  AttendanceDayType,
  AttendanceMark,
  AttendanceMonthlyRow,
  AttendanceSummary,
  WorkingDay,
  AttemptResult,
  AffiliationEvent,
  AuditLogEntry,
  CalendarDate,
  CalendarEvent,
  CalendarEventBody,
  SidhTrainee,
  CertificateTrainee,
  ComplianceOverview,
  ComplianceRecord,
  Dashboard,
  DstMou,
  NotificationOverview,
  ReservationRulesBody,
  ReservationShare,
  AdmissionPolicy,
  AdmissionPolicyBody,
  HorizontalQuota,
  StateSummary,
  TradeException,
  TradeExceptionBody,
  SeatReservation,
  InvoiceDetail,
  InvoiceRow,
  OrganizationUsage,
  InstituteStaff,
  CertificateType,
  EligibilityList,
  ExamCycle,
  ExamFeePayment,
  ExamFeeType,
  FormativeSheet,
  ResultCorrection,
  ResultList,
  ResultsSave,
  UploadedScan,
  Intake,
  Institute,
  InstituteCreateBody,
  InstituteSummary,
  InstituteUpdateBody,
  InviteBody,
  LoginBody,
  LoginResult,
  MasterCycleBody,
  MasterCycleUpdateBody,
  MasterIntakeBody,
  MasterIntakeUpdateBody,
  IntakeDateHistoryRow,
  NormativeCapBody,
  NormativeCapUpdateBody,
  NormativeYearlyBody,
  MasterSessionBody,
  MasterSessionUpdateBody,
  MasterSubjectBody,
  MasterSubjectUpdateBody,
  MasterTradeBody,
  MasterTradeUpdateBody,
  MeResponse,
  Member,
  NormativeFeeCap,
  Organization,
  OrgUpdateBody,
  PermissionInfo,
  PermissionOverride,
  ManagedPlan,
  PlanBody,
  PlanSummary,
  PlanUpdateBody,
  PlatformOrganization,
  RoleBody,
  RoleInfo,
  RoleUpdateBody,
  SeatMatrixBody,
  SeatMatrixRow,
  Shift,
  ShiftBody,
  State,
  Subscription,
  Trade,
  TradeSubject,
  TradeUnit,
  TradeUnitCreateBody,
  TradeUnitUpdateBody,
  Admission,
  AdmissionBody,
  AdmissionDocument,
  AdmissionStatusHistory,
  Batch,
  BatchBody,
  CashDrawer,
  CashDrawerMovement,
  Enrollment,
  FeeAccount,
  FeeAccountDetail,
  FeeAdjustment,
  FeeChargeBody,
  FeeHead,
  FeeHeadBody,
  FeePayment,
  FeePaymentReversal,
  FeeReceipt,
  ReceiptDetail,
  FeeRefund,
  FeeReportDayBook,
  FeeReportDefaulters,
  FeeReportDrawerReconciliation,
  FeeReportHeadWise,
  FeeReportOutstanding,
  FeeReportWaiverRefundRegister,
  FeeSettlement,
  FeeStructure,
  FeeStructureBody,
  FeeStructureDetail,
  FeeWaiver,
  PaymentBody,
  PaymentResult,
  ReservationCategory,
  Student,
  StudentBody,
  StudentDocument,
  StudentDocumentBody,
  StudentQualification,
  QualificationBody,
  TraineeVerification,
  VerificationBody,
} from './types';

function queryString(params: Record<string, string | number | boolean | undefined | null>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  }
  const text = query.toString();
  return text ? `?${text}` : '';
}

const complianceUrl = (orgId: number, instId: number) => `/orgs/${orgId}/institutes/${instId}/compliance`;

export const api = {
  // Auth
  login: (body: LoginBody) => request<LoginResult>('/auth/login', { method: 'POST', body, auth: false }),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  me: () => request<MeResponse>('/auth/me'),
  stepUp: (body: { password: string; code?: string }) => request<{ ok: true; minutes: number }>('/auth/step-up', { method: 'POST', body }),
  setupMfa: (password: string) => request<{ secret: string; uri: string }>('/auth/mfa/setup', { method: 'POST', body: { password } }),
  enableMfa: (code: string) => request<{ ok: true }>('/auth/mfa/enable', { method: 'POST', body: { code } }),
  disableMfa: (body: { password: string; code: string }) => request<{ ok: true }>('/auth/mfa/disable', { method: 'POST', body }),
  acceptInvitation: (body: AcceptInvitationBody) =>
    request<{ userId: number; organizationId: number }>('/auth/invitations/accept', {
      method: 'POST',
      body,
      auth: false,
    }),

  forgotPassword: (login: string) =>
    request<{ ok: true }>('/auth/password/forgot', { method: 'POST', body: { login }, auth: false }),
  resetPassword: (token: string, password: string) =>
    request<{ ok: true }>('/auth/password/reset', { method: 'POST', body: { token, password }, auth: false }),

  // Platform administration
  listPlatformOrganizations: () =>
    request<{ organizations: PlatformOrganization[] }>('/platform/organizations'),
  listPlans: () => request<{ plans: PlanSummary[] }>('/platform/plans'),
  listManagedPlans: () => request<{ plans: ManagedPlan[] }>('/platform/plans/manage'),
  createPlan: (body: PlanBody) => request<{ planId: number }>('/platform/plans', { method: 'POST', body }),
  updatePlan: (planId: number, body: PlanUpdateBody) =>
    request<{ ok: true }>(`/platform/plans/${planId}`, { method: 'PATCH', body }),
  renewSubscription: (orgId: number, body: { plan_code?: string; expected_period_end: string; payment_reference?: string | null }) =>
    request<{ ok: true; subscription: { plan_code: string; status: string; current_period_start: string; current_period_end: string } }>(
      `/platform/organizations/${orgId}/subscription/renew`,
      { method: 'POST', body },
    ),
  listInvoices: (status?: string) => request<{ invoices: InvoiceRow[] }>(`/platform/invoices${status ? `?status=${status}` : ''}`),
  getInvoice: (invoiceId: number, orgId?: number) => request<InvoiceDetail>(orgId === undefined ? `/platform/invoices/${invoiceId}` : `/orgs/${orgId}/invoices/${invoiceId}`),
  issueInvoice: (orgId: number, planCode: string) =>
    request<{ invoiceId: number; invoice_number: string; total: string }>(`/platform/organizations/${orgId}/invoices`, { method: 'POST', body: { plan_code: planCode } }),
  payInvoice: (invoiceId: number, body: { amount: number; method: string; reference_number: string; paid_on: string }) =>
    request<{ paymentId: number; status: 'ISSUED' | 'PAID'; open: string; current_period_end: string | null }>(`/platform/invoices/${invoiceId}/payments`, { method: 'POST', body }),
  cancelInvoicePayment: (invoiceId: number, paymentId: number, reason: string) =>
    request<{ ok: true }>(`/platform/invoices/${invoiceId}/payments/${paymentId}/cancel`, { method: 'POST', body: { reason } }),
  voidInvoice: (invoiceId: number, reason: string) => request<{ ok: true }>(`/platform/invoices/${invoiceId}/void`, { method: 'POST', body: { reason } }),
  setOrganizationStatus: (orgId: number, body: { status: string; reason?: string }) =>
    request<{ ok: true }>(`/platform/organizations/${orgId}/status`, { method: 'POST', body }),
  reservationRules: (stateId: number, year: number) =>
    request<{ source_reference: string | null; categories: ReservationShare[]; quotas: ReservationShare[] }>(`/platform/reservation-rules?state_id=${stateId}&admission_year=${year}`),
  saveReservationRules: (body: ReservationRulesBody) => request<{ ok: true }>('/platform/reservation-rules', { method: 'PUT', body }),
  platformStates: () => request<{ states: StateSummary[] }>('/platform/states'),
  admissionPolicy: (stateId: number) => request<{ state: State; policy: AdmissionPolicy | null }>(`/masters/admission-policy?state_id=${stateId}`),
  saveAdmissionPolicy: (stateId: number, body: AdmissionPolicyBody) => request<{ ok: true }>(`/platform/states/${stateId}/policy`, { method: 'PUT', body }),
  listHorizontalQuotas: (stateId: number) => request<{ quotas: HorizontalQuota[] }>(`/masters/horizontal-quotas?state_id=${stateId}`),
  createReservationCategory: (body: { state_id: number; code: string; name: string; sidh_category: string }) =>
    request<{ categoryId: number }>('/platform/reservation-categories', { method: 'POST', body }),
  updateReservationCategory: (id: number, body: { name: string; sidh_category: string }) => request<{ ok: true }>(`/platform/reservation-categories/${id}`, { method: 'PATCH', body }),
  createHorizontalQuota: (body: { state_id: number; code: string; name: string; is_disability: boolean }) =>
    request<{ quotaId: number }>('/platform/horizontal-quotas', { method: 'POST', body }),
  updateHorizontalQuota: (id: number, body: { name: string; is_disability: boolean }) => request<{ ok: true }>(`/platform/horizontal-quotas/${id}`, { method: 'PATCH', body }),
  createDistrict: (body: { state_id: number; name: string; lgd_code: number | null }) => request<{ districtId: number }>('/platform/districts', { method: 'POST', body }),
  updateDistrict: (id: number, body: { name: string; lgd_code: number | null }) => request<{ ok: true }>(`/platform/districts/${id}`, { method: 'PATCH', body }),
  tradeExceptions: (stateId: number) => request<{ exceptions: TradeException[] }>(`/platform/states/${stateId}/trade-exceptions`),
  saveTradeException: (stateId: number, tradeId: number, body: TradeExceptionBody) =>
    request<{ ok: true }>(`/platform/states/${stateId}/trade-exceptions/${tradeId}`, { method: 'PUT', body }),
  removeTradeException: (stateId: number, tradeId: number) => request<void>(`/platform/states/${stateId}/trade-exceptions/${tradeId}`, { method: 'DELETE' }),
  seatReservation: (orgId: number, instId: number, sessionId: number) => request<SeatReservation>(`/orgs/${orgId}/institutes/${instId}/seat-reservation?session_id=${sessionId}`),
  dashboard: (orgId: number) => request<Dashboard>(`/orgs/${orgId}/dashboard`),
  calendar: () => request<{ from: string; to: string; dates: CalendarDate[] }>('/masters/calendar'),
  listCalendarEvents: () => request<{ events: CalendarEvent[] }>('/platform/calendar-events'),
  createCalendarEvent: (body: CalendarEventBody) => request<{ eventId: number }>('/platform/calendar-events', { method: 'POST', body }),
  updateCalendarEvent: (eventId: number, body: CalendarEventBody) => request<{ ok: true }>(`/platform/calendar-events/${eventId}`, { method: 'PUT', body }),
  deleteCalendarEvent: (eventId: number) => request<{ ok: true }>(`/platform/calendar-events/${eventId}`, { method: 'DELETE' }),
  listAuditLogs: (orgId: number, query: Record<string, string | number | null | undefined>) =>
    request<{ entries: AuditLogEntry[]; total: number }>(`/orgs/${orgId}/audit-logs${queryString(query)}`),
  listSidhTrainees: (orgId: number, instId: number, all: boolean) =>
    request<{ trainees: SidhTrainee[] }>(`/orgs/${orgId}/institutes/${instId}/sidh-trainees${queryString({ without_prn: !all })}`),
  notifications: (orgId: number, instId: number) => request<NotificationOverview>(`/orgs/${orgId}/institutes/${instId}/notifications`),
  saveNotificationRule: (orgId: number, instId: number, ruleCode: string, body: { is_enabled: boolean; channel: string; language: string; every_days: number }) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/notifications/rules/${ruleCode}`, { method: 'PUT', body }),
  retryNotification: (orgId: number, instId: number, messageId: number) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/notifications/messages/${messageId}/retry`, { method: 'POST' }),
  organizationInvoices: (orgId: number) => request<{ invoices: InvoiceRow[] }>(`/orgs/${orgId}/invoices`),
  organizationUsage: (orgId: number) => request<OrganizationUsage>(`/orgs/${orgId}/usage`),
  createOrganization: (body: CreateOrgBody) =>
    request<{ organizationId: number; invitation: { invitationId: number; token?: string } }>('/platform/organizations', {
      method: 'POST',
      body,
    }),

  // Platform masters
  createTrade: (body: MasterTradeBody) =>
    request<{ tradeId: number }>('/platform/trades', { method: 'POST', body }),
  updateTrade: (tradeId: number, body: MasterTradeUpdateBody) =>
    request<{ ok: true }>(`/platform/trades/${tradeId}`, { method: 'PATCH', body }),
  createTradeSubject: (body: MasterSubjectBody) =>
    request<{ subjectId: number }>('/platform/trade-subjects', { method: 'POST', body }),
  updateTradeSubject: (subjectId: number, body: MasterSubjectUpdateBody) =>
    request<{ ok: true }>(`/platform/trade-subjects/${subjectId}`, { method: 'PATCH', body }),
  createAcademicSession: (body: MasterSessionBody) =>
    request<{ sessionId: number }>('/platform/academic-sessions', { method: 'POST', body }),
  updateAcademicSession: (sessionId: number, body: MasterSessionUpdateBody) =>
    request<{ ok: true }>(`/platform/academic-sessions/${sessionId}`, { method: 'PATCH', body }),
  createExamCycle: (body: MasterCycleBody) =>
    request<{ cycleId: number }>('/platform/exam-cycles', { method: 'POST', body }),
  updateExamCycle: (cycleId: number, body: MasterCycleUpdateBody) =>
    request<{ ok: true }>(`/platform/exam-cycles/${cycleId}`, { method: 'PATCH', body }),
  createIntake: (body: MasterIntakeBody) =>
    request<{ intakeId: number }>('/platform/intakes', { method: 'POST', body }),
  updateIntake: (intakeId: number, body: MasterIntakeUpdateBody) =>
    request<{ ok: true }>(`/platform/intakes/${intakeId}`, { method: 'PATCH', body }),
  listIntakeHistory: (intakeId: number) =>
    request<{ history: IntakeDateHistoryRow[] }>(`/platform/intakes/${intakeId}/history`),
  listPlatformNormativeFees: () => request<{ caps: NormativeFeeCap[] }>('/platform/normative-fees'),
  createNormativeCap: (body: NormativeCapBody) =>
    request<{ capId: number }>('/platform/normative-fees', { method: 'POST', body }),
  updateNormativeCap: (capId: number, body: NormativeCapUpdateBody) =>
    request<{ ok: true }>(`/platform/normative-fees/${capId}`, { method: 'PATCH', body }),
  setNormativeYearly: (capId: number, feeYear: number, body: NormativeYearlyBody) =>
    request<{ ok: true }>(`/platform/normative-fees/${capId}/yearly/${feeYear}`, { method: 'PUT', body }),

  // Organization
  getOrganization: (orgId: number) =>
    request<{ organization: Organization; subscription: Subscription | null }>(`/orgs/${orgId}`),
  updateOrganization: (orgId: number, body: OrgUpdateBody) =>
    request<{ ok: true }>(`/orgs/${orgId}`, { method: 'PATCH', body }),

  // Institutes
  listInstitutes: (orgId: number) => request<{ institutes: InstituteSummary[] }>(`/orgs/${orgId}/institutes`),
  getInstitute: (orgId: number, instId: number) =>
    request<{ institute: Institute; logo_url: string | null }>(`/orgs/${orgId}/institutes/${instId}`),
  saveInstituteLogo: (orgId: number, instId: number, body: { original_name: string; content_base64: string }) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/logo`, { method: 'PUT', body }),
  removeInstituteLogo: (orgId: number, instId: number) => request<void>(`/orgs/${orgId}/institutes/${instId}/logo`, { method: 'DELETE' }),
  createInstitute: (orgId: number, body: InstituteCreateBody) =>
    request<{ instituteId: number }>(`/orgs/${orgId}/institutes`, { method: 'POST', body }),
  updateInstitute: (orgId: number, instId: number, body: InstituteUpdateBody) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}`, { method: 'PATCH', body }),

  // Staff
  listMembers: (orgId: number, instituteId?: number) =>
    request<{ members: Member[] }>(
      `/orgs/${orgId}/members${instituteId !== undefined ? `?institute_id=${instituteId}` : ''}`,
    ),
  inviteMember: (orgId: number, body: InviteBody) =>
    request<{ invitationId: number; token?: string }>(`/orgs/${orgId}/invitations`, { method: 'POST', body }),
  revokeMember: (orgId: number, membershipId: number) =>
    request<{ ok: true }>(`/orgs/${orgId}/members/${membershipId}/revoke`, { method: 'POST' }),

  // Institute setup: shifts
  listShifts: (orgId: number, instId: number) =>
    request<{ shifts: Shift[] }>(`/orgs/${orgId}/institutes/${instId}/shifts`),
  createShift: (orgId: number, instId: number, body: ShiftBody) =>
    request<{ shiftId: number }>(`/orgs/${orgId}/institutes/${instId}/shifts`, { method: 'POST', body }),

  // Institute setup: trade units (ITSU)
  listTradeUnits: (orgId: number, instId: number) =>
    request<{ tradeUnits: TradeUnit[] }>(`/orgs/${orgId}/institutes/${instId}/trade-units`),
  createTradeUnit: (orgId: number, instId: number, body: TradeUnitCreateBody) =>
    request<{ tradeUnitId: number }>(`/orgs/${orgId}/institutes/${instId}/trade-units`, {
      method: 'POST',
      body,
    }),
  updateTradeUnit: (orgId: number, instId: number, unitId: number, body: TradeUnitUpdateBody) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/trade-units/${unitId}`, {
      method: 'PATCH',
      body,
    }),

  // Institute setup: SIDH seat matrix
  listSeatMatrix: (orgId: number, instId: number, sessionId?: number) =>
    request<{ seatMatrix: SeatMatrixRow[] }>(
      `/orgs/${orgId}/institutes/${instId}/seat-matrix${sessionId !== undefined ? `?session_id=${sessionId}` : ''}`,
    ),
  saveSeatMatrix: (orgId: number, instId: number, body: SeatMatrixBody) =>
    request<{ ok: true; saved: number }>(`/orgs/${orgId}/institutes/${instId}/seat-matrix`, { method: 'PUT', body }),

  // Roles and permission overrides
  listRoles: (orgId: number, instituteId?: number) =>
    request<{ roles: RoleInfo[]; permissions: PermissionInfo[] }>(
      `/orgs/${orgId}/roles${instituteId !== undefined ? `?institute_id=${instituteId}` : ''}`,
    ),
  createRole: (orgId: number, body: RoleBody) =>
    request<{ roleId: number }>(`/orgs/${orgId}/roles`, { method: 'POST', body }),
  updateRole: (orgId: number, roleId: number, body: RoleUpdateBody) =>
    request<{ ok: true }>(`/orgs/${orgId}/roles/${roleId}`, { method: 'PATCH', body }),
  deleteRole: (orgId: number, roleId: number) =>
    request<void>(`/orgs/${orgId}/roles/${roleId}`, { method: 'DELETE' }),
  getMembershipPermissions: (orgId: number, membershipId: number) =>
    request<{ overrides: PermissionOverride[] }>(`/orgs/${orgId}/members/${membershipId}/permissions`),
  setMembershipPermissions: (orgId: number, membershipId: number, overrides: PermissionOverride[]) =>
    request<{ ok: true }>(`/orgs/${orgId}/members/${membershipId}/permissions`, {
      method: 'PUT',
      body: { overrides },
    }),

  // Masters
  listStates: () => request<{ states: State[] }>('/masters/states'),
  listDistricts: (stateId?: number) =>
    request<{ districts: District[] }>(
      `/masters/districts${stateId !== undefined ? `?state_id=${stateId}` : ''}`,
    ),
  listTrades: () => request<{ trades: Trade[] }>('/masters/trades'),
  listTradeSubjects: (tradeId?: number) =>
    request<{ subjects: TradeSubject[] }>(
      `/masters/trade-subjects${tradeId !== undefined ? `?trade_id=${tradeId}` : ''}`,
    ),
  listAcademicSessions: () => request<{ sessions: AcademicSession[] }>('/masters/academic-sessions'),
  listIntakes: () => request<{ intakes: Intake[] }>('/masters/intakes'),
  listExamCycles: () => request<{ examCycles: ExamCycle[] }>('/masters/exam-cycles'),
  listReservationCategories: (stateId?: number) =>
    request<{ categories: ReservationCategory[] }>(`/masters/reservation-categories${queryString({ state_id: stateId })}`),
  listNormativeFees: (stateId?: number) =>
    request<{ normativeFees: NormativeFeeCap[] }>(`/masters/normative-fees${queryString({ state_id: stateId })}`),

  // Students
  listStudents: (orgId: number, params: { q?: string; institute_id?: number; limit?: number; offset?: number } = {}) =>
    request<{ students: Student[]; total: number }>(`/orgs/${orgId}/students${queryString(params)}`),
  createStudent: (orgId: number, body: StudentBody) =>
    request<{ studentId: number; studentCode: string }>(`/orgs/${orgId}/students`, { method: 'POST', body }),
  getStudent: (orgId: number, studentId: number) =>
    request<{ student: Student; documents: StudentDocument[]; qualifications: StudentQualification[]; photo_url: string | null; signature_url: string | null }>(`/orgs/${orgId}/students/${studentId}`),
  exportStudent: (orgId: number, studentId: number) => request<Record<string, unknown>>(`/orgs/${orgId}/students/${studentId}/export`),
  eraseStudent: (orgId: number, studentId: number, reason: string) =>
    request<{ ok: true }>(`/orgs/${orgId}/students/${studentId}/erase`, { method: 'POST', body: { reason } }),
  updateStudent: (orgId: number, studentId: number, body: Partial<StudentBody>) =>
    request<{ ok: true }>(`/orgs/${orgId}/students/${studentId}`, { method: 'PATCH', body }),
  addQualification: (orgId: number, studentId: number, body: QualificationBody) =>
    request<{ qualificationId: number }>(`/orgs/${orgId}/students/${studentId}/qualifications`, { method: 'POST', body }),
  updateQualification: (orgId: number, studentId: number, qualificationId: number, body: QualificationBody) =>
    request<{ ok: true }>(`/orgs/${orgId}/students/${studentId}/qualifications/${qualificationId}`, { method: 'PUT', body }),
  verifyQualification: (orgId: number, studentId: number, qualificationId: number) =>
    request<{ ok: true }>(`/orgs/${orgId}/students/${studentId}/qualifications/${qualificationId}/verify`, { method: 'POST' }),
  removeQualification: (orgId: number, studentId: number, qualificationId: number) =>
    request<void>(`/orgs/${orgId}/students/${studentId}/qualifications/${qualificationId}`, { method: 'DELETE' }),
  uploadStudentDocument: (orgId: number, studentId: number, body: StudentDocumentBody) =>
    request<{ documentId: number }>(`/orgs/${orgId}/students/${studentId}/documents`, { method: 'POST', body }),
  updateStudentDocument: (orgId: number, studentId: number, docId: number, body: { status: 'UPLOADED' | 'VERIFIED' | 'REJECTED'; remarks?: string | null }) =>
    request<{ ok: true }>(`/orgs/${orgId}/students/${studentId}/documents/${docId}`, { method: 'PATCH', body }),
  getStudentDocumentUrl: (orgId: number, studentId: number, docId: number) =>
    request<{ url: string; expires_at: string; file_id: number }>(`/orgs/${orgId}/students/${studentId}/documents/${docId}/url`),

  // Batches, admissions and enrollments
  listBatches: (orgId: number, instId: number) =>
    request<{ batches: Batch[] }>(`/orgs/${orgId}/institutes/${instId}/batches`),
  createBatch: (orgId: number, instId: number, body: BatchBody) =>
    request<{ batchId: number; batchCode: string }>(`/orgs/${orgId}/institutes/${instId}/batches`, { method: 'POST', body }),
  listAdmissions: (orgId: number, instId: number, params: { status?: string; batch_id?: number } = {}) =>
    request<{ admissions: Admission[] }>(`/orgs/${orgId}/institutes/${instId}/admissions${queryString(params)}`),
  createAdmission: (orgId: number, instId: number, body: AdmissionBody) =>
    request<{ admissionId: number }>(`/orgs/${orgId}/institutes/${instId}/admissions`, { method: 'POST', body }),
  getAdmission: (orgId: number, instId: number, admissionId: number) =>
    request<{ admission: Admission; statusHistory: AdmissionStatusHistory[]; documents: AdmissionDocument[] }>(`/orgs/${orgId}/institutes/${instId}/admissions/${admissionId}`),
  updateAdmission: (orgId: number, instId: number, admissionId: number, body: Partial<AdmissionBody>) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/admissions/${admissionId}`, { method: 'PATCH', body }),
  submitAdmission: (orgId: number, instId: number, admissionId: number) =>
    request<{ ok: true; status: string }>(`/orgs/${orgId}/institutes/${instId}/admissions/${admissionId}/submit`, { method: 'POST' }),
  reviewAdmission: (orgId: number, instId: number, admissionId: number) =>
    request<{ ok: true; status: string }>(`/orgs/${orgId}/institutes/${instId}/admissions/${admissionId}/review`, { method: 'POST' }),
  approveAdmission: (orgId: number, instId: number, admissionId: number, body: { admission_date?: string; remarks?: string; medical_fit_on?: string | null; medical_certificate_file_id?: number | null; missing_documents_reason?: string }) =>
    request<{ ok: true; status: string }>(`/orgs/${orgId}/institutes/${instId}/admissions/${admissionId}/approve`, { method: 'POST', body }),
  rejectAdmission: (orgId: number, instId: number, admissionId: number, body: { reason: string }) =>
    request<{ ok: true; status: string }>(`/orgs/${orgId}/institutes/${instId}/admissions/${admissionId}/reject`, { method: 'POST', body }),
  cancelAdmission: (orgId: number, instId: number, admissionId: number, body: { reason: string }) =>
    request<{ ok: true; status: string }>(`/orgs/${orgId}/institutes/${instId}/admissions/${admissionId}/cancel`, { method: 'POST', body }),
  returnAdmission: (orgId: number, instId: number, admissionId: number, body: { remarks: string }) =>
    request<{ ok: true; status: string }>(`/orgs/${orgId}/institutes/${instId}/admissions/${admissionId}/return`, { method: 'POST', body }),
  listEnrollments: (orgId: number, instId: number, params: { status?: string; batch_id?: number } = {}) =>
    request<{ enrollments: Enrollment[] }>(`/orgs/${orgId}/institutes/${instId}/enrollments${queryString(params)}`),
  createEnrollment: (orgId: number, instId: number, body: { admission_id: number; current_course_year?: 1 | 2 }) =>
    request<{ enrollmentId: number; feeAccountId: number | null; warning?: string }>(`/orgs/${orgId}/institutes/${instId}/enrollments`, { method: 'POST', body }),
  getEnrollment: (orgId: number, instId: number, enrollmentId: number) =>
    request<{ enrollment: Enrollment; statusHistory: Record<string, unknown>[]; verifications: TraineeVerification[]; feeAccount: FeeAccount | null }>(`/orgs/${orgId}/institutes/${instId}/enrollments/${enrollmentId}`),
  recordVerification: (orgId: number, instId: number, enrollmentId: number, body: VerificationBody) =>
    request<{ verificationId: number }>(`/orgs/${orgId}/institutes/${instId}/enrollments/${enrollmentId}/verification`, { method: 'POST', body }),
  withdrawEnrollment: (orgId: number, instId: number, enrollmentId: number, body: { reason: string; release_seat?: boolean }) =>
    request<{ ok: true; status: string }>(`/orgs/${orgId}/institutes/${instId}/enrollments/${enrollmentId}/withdraw`, { method: 'POST', body }),
  transferEnrollment: (orgId: number, instId: number, enrollmentId: number, body: { to_admission_id: number; exception_order_reference?: string | null }) =>
    request<{ ok: true; status: string; enrollmentId: number; feeAccountId: number | null }>(`/orgs/${orgId}/institutes/${instId}/enrollments/${enrollmentId}/transfer`, { method: 'POST', body }),

  // Fee setup
  listFeeHeads: (orgId: number, params: { status?: string; institute_id?: number } = {}) =>
    request<{ feeHeads: FeeHead[] }>(`/orgs/${orgId}/fee-heads${queryString(params)}`),
  createFeeHead: (orgId: number, body: FeeHeadBody) =>
    request<{ feeHeadId: number }>(`/orgs/${orgId}/fee-heads`, { method: 'POST', body }),
  updateFeeHead: (orgId: number, headId: number, body: Partial<FeeHeadBody>) =>
    request<{ ok: true }>(`/orgs/${orgId}/fee-heads/${headId}`, { method: 'PATCH', body }),
  listFeeStructures: (orgId: number, instId: number | null, params: Record<string, string | number | boolean | undefined> = {}) =>
    request<{ feeStructures: FeeStructure[] }>(
      instId === null
        ? `/orgs/${orgId}/fee-structures${queryString(params)}`
        : `/orgs/${orgId}/institutes/${instId}/fee-structures${queryString(params)}`,
    ),
  createFeeStructure: (orgId: number, instId: number | null, body: FeeStructureBody) =>
    request<{ feeStructureId: number; version_no: number; status: string }>(
      instId === null ? `/orgs/${orgId}/fee-structures` : `/orgs/${orgId}/institutes/${instId}/fee-structures`,
      { method: 'POST', body },
    ),
  getFeeStructure: (orgId: number, instId: number | null, structureId: number) =>
    request<{ feeStructure: FeeStructureDetail }>(
      instId === null ? `/orgs/${orgId}/fee-structures/${structureId}` : `/orgs/${orgId}/institutes/${instId}/fee-structures/${structureId}`,
    ),
  updateFeeStructure: (orgId: number, instId: number | null, structureId: number, body: Partial<FeeStructureBody>) =>
    request<{ ok: true; feeStructure: FeeStructureDetail }>(
      instId === null ? `/orgs/${orgId}/fee-structures/${structureId}` : `/orgs/${orgId}/institutes/${instId}/fee-structures/${structureId}`,
      { method: 'PATCH', body },
    ),
  activateFeeStructure: (orgId: number, instId: number | null, structureId: number) =>
    request<{ ok: true; feeStructure: FeeStructureDetail }>(
      instId === null ? `/orgs/${orgId}/fee-structures/${structureId}/activate` : `/orgs/${orgId}/institutes/${instId}/fee-structures/${structureId}/activate`,
      { method: 'POST' },
    ),
  copyFeeStructure: (orgId: number, instId: number | null, structureId: number, body: { institute_id?: number | null; reservation_category_id?: number | null; structure_code?: string; structure_name?: string; effective_from?: string; effective_to?: string | null }) =>
    request<{ feeStructureId: number; version_no: number; status: string }>(
      instId === null ? `/orgs/${orgId}/fee-structures/${structureId}/copy` : `/orgs/${orgId}/institutes/${instId}/fee-structures/${structureId}/copy`,
      { method: 'POST', body },
    ),

  // Attendance
  listAttendanceCourseYears: (orgId: number, instId: number) =>
    request<{ courseYears: AttendanceCourseYear[] }>(`/orgs/${orgId}/institutes/${instId}/attendance/course-years`),
  listWorkingDays: (orgId: number, instId: number, courseYearId: number, month: string) =>
    request<{ training_start_date: string; expected_end_date: string; days: WorkingDay[] }>(`/orgs/${orgId}/institutes/${instId}/attendance/course-years/${courseYearId}/days${queryString({ month })}`),
  saveWorkingDays: (orgId: number, instId: number, courseYearId: number, days: { work_date: string; day_type: AttendanceDayType; remarks: string | null }[]) =>
    request<{ ok: true; saved: number }>(`/orgs/${orgId}/institutes/${instId}/attendance/course-years/${courseYearId}/days`, { method: 'PUT', body: { days } }),
  deleteWorkingDay: (orgId: number, instId: number, courseYearId: number, date: string) =>
    request<void>(`/orgs/${orgId}/institutes/${instId}/attendance/course-years/${courseYearId}/days/${date}`, { method: 'DELETE' }),
  fillWorkingDays: (orgId: number, instId: number, courseYearId: number, body: { from_date: string; to_date: string; weekly_off: number[] }) =>
    request<{ added: number }>(`/orgs/${orgId}/institutes/${instId}/attendance/course-years/${courseYearId}/days/fill`, { method: 'POST', body }),
  getDailyAttendance: (orgId: number, instId: number, courseYearId: number, date: string) =>
    request<{ date: string; day: WorkingDay | null; trainees: AttendanceDailyRow[] }>(`/orgs/${orgId}/institutes/${instId}/attendance/course-years/${courseYearId}/daily${queryString({ date })}`),
  saveDailyAttendance: (orgId: number, instId: number, courseYearId: number, body: { attendance_date: string; marks: { enrollment_id: number; status: AttendanceMark }[]; correction_reason?: string }) =>
    request<{ ok: true; saved: number; corrected: number }>(`/orgs/${orgId}/institutes/${instId}/attendance/course-years/${courseYearId}/daily`, { method: 'PUT', body }),
  getMonthlyAttendance: (orgId: number, instId: number, courseYearId: number, month: string) =>
    request<{ month: string; trainees: AttendanceMonthlyRow[] }>(`/orgs/${orgId}/institutes/${instId}/attendance/course-years/${courseYearId}/monthly${queryString({ month })}`),
  saveMonthlyAttendance: (orgId: number, instId: number, courseYearId: number, body: { month: string; working_days: number; trainees: { enrollment_id: number; present_days: number | null }[] }) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/attendance/course-years/${courseYearId}/monthly`, { method: 'PUT', body }),
  getAttendanceSummary: (orgId: number, instId: number, courseYearId: number, examCycleId: number | null) =>
    request<AttendanceSummary>(`/orgs/${orgId}/institutes/${instId}/attendance/course-years/${courseYearId}/summary${queryString({ exam_cycle_id: examCycleId ?? undefined })}`),
  createMakeup: (orgId: number, instId: number, courseYearId: number, body: { enrollment_id: number; exam_cycle_id: number; makeup_days: number; from_date: string; to_date: string; remarks: string | null }) =>
    request<{ makeupId: number }>(`/orgs/${orgId}/institutes/${instId}/attendance/course-years/${courseYearId}/makeups`, { method: 'POST', body }),
  updateMakeup: (orgId: number, instId: number, makeupId: number, body: { status: 'COMPLETED' | 'CANCELLED' }) =>
    request<{ ok: true; status: string }>(`/orgs/${orgId}/institutes/${instId}/attendance/makeups/${makeupId}`, { method: 'PATCH', body }),

  // Formative assessment, exam fee and eligibility
  getFormativeMarks: (orgId: number, instId: number, courseYearId: number) =>
    request<FormativeSheet>(`/orgs/${orgId}/institutes/${instId}/assessment/course-years/${courseYearId}/marks`),
  saveFormativeMarks: (orgId: number, instId: number, courseYearId: number, body: { assessment_component: string; assessed_by_party: AssessmentParty; max_marks: number; assessed_on: string | null; assessed_by_staff_id: number | null; marks: { enrollment_id: number; marks_obtained: number | null }[] }) =>
    request<{ ok: true; saved: number; removed: number }>(`/orgs/${orgId}/institutes/${instId}/assessment/course-years/${courseYearId}/marks`, { method: 'PUT', body }),
  listExamFees: (orgId: number, instId: number, examCycleId: number) =>
    request<{ payments: ExamFeePayment[] }>(`/orgs/${orgId}/institutes/${instId}/exams/fees${queryString({ exam_cycle_id: examCycleId })}`),
  recordExamFee: (orgId: number, instId: number, body: { exam_cycle_id: number; fee_type: ExamFeeType; payer_type: string; payment_channel: string; sidh_transaction_ref: string; paid_on: string; items: { enrollment_id: number; amount: number }[]; proof: { original_name: string; content_base64: string } | null }) =>
    request<{ paymentId: number }>(`/orgs/${orgId}/institutes/${instId}/exams/fees`, { method: 'POST', body }),
  getExamFeeProof: (orgId: number, instId: number, paymentId: number) =>
    request<{ url: string; expires_at: string }>(`/orgs/${orgId}/institutes/${instId}/exams/fees/${paymentId}/proof`),
  cancelExamFee: (orgId: number, instId: number, paymentId: number, reason: string) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/exams/fees/${paymentId}/cancel`, { method: 'POST', body: { reason } }),
  getEligibility: (orgId: number, instId: number, courseYearId: number, examCycleId: number) =>
    request<EligibilityList>(`/orgs/${orgId}/institutes/${instId}/exams/eligibility${queryString({ exam_cycle_id: examCycleId, course_year_id: courseYearId })}`),
  finaliseEligibility: (orgId: number, instId: number, body: { exam_cycle_id: number; course_year_id: number; trainees: { enrollment_id: number; learning_hours?: number | null; ojt_hours?: number | null; declare_eligible?: boolean }[] }) =>
    request<{ ok: true; results: { enrollment_id: number; status: string }[] }>(`/orgs/${orgId}/institutes/${instId}/exams/eligibility/finalise`, { method: 'POST', body }),
  markEligibilityUploaded: (orgId: number, instId: number, body: { exam_cycle_id: number; course_year_id: number; enrollment_ids: number[] }) =>
    request<{ ok: true; uploaded: number }>(`/orgs/${orgId}/institutes/${instId}/exams/eligibility/uploaded`, { method: 'POST', body }),
  saveHallTicket: (orgId: number, instId: number, eligibilityId: number, hallTicketNumber: string | null) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/exams/eligibility/${eligibilityId}`, { method: 'PATCH', body: { hall_ticket_number: hallTicketNumber } }),
  reopenEligibility: (orgId: number, instId: number, eligibilityId: number, reason: string) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/exams/eligibility/${eligibilityId}/reopen`, { method: 'POST', body: { reason } }),
  getExamResults: (orgId: number, instId: number, courseYearId: number, examCycleId: number) =>
    request<ResultList>(`/orgs/${orgId}/institutes/${instId}/exams/results${queryString({ exam_cycle_id: examCycleId, course_year_id: courseYearId })}`),
  saveExamResults: (orgId: number, instId: number, body: ResultsSave) =>
    request<{ ok: true; results: { enrollment_id: number; attempt_id: number; attempt_no: number; result: AttemptResult }[] }>(`/orgs/${orgId}/institutes/${instId}/exams/results`, { method: 'POST', body }),
  removeExamAttempt: (orgId: number, instId: number, attemptId: number, reason: string) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/exams/results/${attemptId}/remove`, { method: 'POST', body: { reason } }),
  correctExamResult: (orgId: number, instId: number, attemptId: number, body: { trade_subject_id: number; marks_obtained: number | null; is_absent?: boolean; reason: string; order_reference: string }) =>
    request<{ ok: true; subject_result: string; result: AttemptResult }>(`/orgs/${orgId}/institutes/${instId}/exams/results/${attemptId}/corrections`, { method: 'POST', body }),
  listResultCorrections: (orgId: number, instId: number, attemptId: number) =>
    request<{ corrections: ResultCorrection[] }>(`/orgs/${orgId}/institutes/${instId}/exams/results/${attemptId}/corrections`),
  listCertificates: (orgId: number, instId: number, courseYearId: number) =>
    request<{ course_years: number; trainees: CertificateTrainee[] }>(`/orgs/${orgId}/institutes/${instId}/exams/certificates${queryString({ course_year_id: courseYearId })}`),
  addCertificate: (orgId: number, instId: number, body: { enrollment_id: number; certificate_type: CertificateType; course_year?: number; certificate_number?: string | null; issue_date?: string | null; received_at?: string | null; file: UploadedScan }) =>
    request<{ certificateId: number; certificate_number: string | null; status: string }>(`/orgs/${orgId}/institutes/${instId}/exams/certificates`, { method: 'POST', body }),
  receiveCertificate: (orgId: number, instId: number, certificateId: number, body: { certificate_number: string; issue_date: string; received_at: string; file: UploadedScan }) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/exams/certificates/${certificateId}/receive`, { method: 'POST', body }),
  handOverCertificate: (orgId: number, instId: number, certificateId: number, body: { handed_over_to: string; handed_over_relation: string | null; handed_over_on: string }) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/exams/certificates/${certificateId}/hand-over`, { method: 'POST', body }),
  cancelCertificate: (orgId: number, instId: number, certificateId: number, reason: string) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/exams/certificates/${certificateId}/cancel`, { method: 'POST', body: { reason } }),
  getCertificateFile: (orgId: number, instId: number, certificateId: number) =>
    request<{ url: string; expires_at: string }>(`/orgs/${orgId}/institutes/${instId}/exams/certificates/${certificateId}/file`),
  completeEnrollments: (orgId: number, instId: number, enrollmentIds: number[]) =>
    request<{ ok: true; completed: number }>(`/orgs/${orgId}/institutes/${instId}/enrollments/complete`, { method: 'POST', body: { enrollment_ids: enrollmentIds } }),

  // Institute compliance: instructors and NIMS, DST, affiliation, records
  getComplianceOverview: (orgId: number, instId: number) => request<ComplianceOverview>(`${complianceUrl(orgId, instId)}/overview`),
  listInstituteStaff: (orgId: number, instId: number) => request<{ staff: InstituteStaff[] }>(`${complianceUrl(orgId, instId)}/staff`),
  listDstMous: (orgId: number, instId: number) => request<{ mous: DstMou[] }>(`${complianceUrl(orgId, instId)}/dst-mous`),
  listAffiliationEvents: (orgId: number, instId: number) => request<{ events: AffiliationEvent[] }>(`${complianceUrl(orgId, instId)}/affiliation-events`),
  listComplianceRecords: (orgId: number, instId: number) => request<{ records: ComplianceRecord[] }>(`${complianceUrl(orgId, instId)}/records`),
  /** Every change on the compliance screen: `path` is below `/compliance`. */
  saveCompliance: (orgId: number, instId: number, method: 'POST' | 'PUT' | 'PATCH', path: string, body: object) =>
    request<Record<string, unknown>>(`${complianceUrl(orgId, instId)}${path}`, { method, body }),
  getComplianceFile: (orgId: number, instId: number, path: string) => request<{ url: string; expires_at: string }>(`${complianceUrl(orgId, instId)}${path}`),

  // Fee accounts
  listFeeAccounts: (orgId: number, instId: number, params: Record<string, string | number | boolean | undefined> = {}) =>
    request<{ feeAccounts: FeeAccount[]; total: number }>(`/orgs/${orgId}/institutes/${instId}/fee-accounts${queryString(params)}`),
  openFeeAccount: (orgId: number, instId: number, body: { enrollment_id: number; opening_reason?: string }) =>
    request<{ feeAccountId: number; feeStructureId: number; chargedAmount: string }>(`/orgs/${orgId}/institutes/${instId}/fee-accounts`, { method: 'POST', body }),
  getFeeAccount: (orgId: number, instId: number, accountId: number) =>
    request<FeeAccountDetail>(`/orgs/${orgId}/institutes/${instId}/fee-accounts/${accountId}`),
  getFeeSettlement: (orgId: number, instId: number, accountId: number) =>
    request<{ settlement: FeeSettlement }>(`/orgs/${orgId}/institutes/${instId}/fee-accounts/${accountId}/settlement`),
  settleFeeAccount: (orgId: number, instId: number, accountId: number, body: { refund_method: string; reason?: string }) =>
    request<{ feeRefundId: number | null; refund_amount: string; due_amount: string }>(`/orgs/${orgId}/institutes/${instId}/fee-accounts/${accountId}/settlement`, { method: 'POST', body }),
  addFeeCharge: (orgId: number, instId: number, accountId: number, body: FeeChargeBody) =>
    request<{ chargeId: number }>(`/orgs/${orgId}/institutes/${instId}/fee-accounts/${accountId}/charges`, { method: 'POST', body }),
  postYear2Charges: (orgId: number, instId: number, accountId: number) =>
    request<{ posted: number; chargedAmount: string }>(`/orgs/${orgId}/institutes/${instId}/fee-accounts/${accountId}/year2-charges`, { method: 'POST' }),
  updateBatchFeeDueDate: (orgId: number, instId: number, batchId: number, body: { next_due_date: string | null; reason: string }) =>
    request<{ updated: number }>(`/orgs/${orgId}/institutes/${instId}/batches/${batchId}/fee-due-date`, { method: 'POST', body }),
  updateFeeDueDate: (orgId: number, instId: number, accountId: number, body: { next_due_date: string | null; reason: string }) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/fee-accounts/${accountId}/due-date`, { method: 'PATCH', body }),
  confirmBatchCourseYear: (orgId: number, instId: number, batchId: number, courseYear: number, body: { training_start_date?: string; expected_end_date?: string }) =>
    request<{ bulkOperationId: number; status: string; totalItems: number; succeededItems: number; failedItems: number; postedCharges: number; chargedAmount: string }>(
      `/orgs/${orgId}/institutes/${instId}/batches/${batchId}/course-years/${courseYear}/confirm`,
      { method: 'POST', body },
    ),

  // Cash drawers and payments
  listCashDrawers: (orgId: number, instId: number, params: Record<string, string | number | undefined> = {}) =>
    request<{ cashDrawers: CashDrawer[] }>(`/orgs/${orgId}/institutes/${instId}/cash-drawers${queryString(params)}`),
  getCurrentDrawer: (orgId: number, instId: number) =>
    request<{ drawer: (CashDrawer & { movements: CashDrawerMovement[] }) | null }>(`/orgs/${orgId}/institutes/${instId}/cash-drawers/current`),
  openCashDrawer: (orgId: number, instId: number, body: { opening_balance?: number }) =>
    request<{ cashDrawerSessionId: number; opening_balance: string }>(`/orgs/${orgId}/institutes/${instId}/cash-drawers`, { method: 'POST', body }),
  getCashDrawer: (orgId: number, instId: number, drawerId: number) =>
    request<{ drawer: CashDrawer; movements: CashDrawerMovement[]; summary: Record<string, string | null> }>(`/orgs/${orgId}/institutes/${instId}/cash-drawers/${drawerId}`),
  addDrawerMovement: (orgId: number, instId: number, drawerId: number, body: { movement_type: string; amount: number; reason: string }) =>
    request<{ cashDrawerMovementId: number; expectedClosingBalance: string }>(`/orgs/${orgId}/institutes/${instId}/cash-drawers/${drawerId}/movements`, { method: 'POST', body }),
  closeCashDrawer: (orgId: number, instId: number, drawerId: number, body: { actual_closing_balance: number; closing_note?: string }) =>
    request<{ ok: true; status: string; difference_amount: string }>(`/orgs/${orgId}/institutes/${instId}/cash-drawers/${drawerId}/close`, { method: 'POST', body }),
  listFeePayments: (orgId: number, instId: number, params: Record<string, string | number | undefined> = {}) =>
    request<{ payments: FeePayment[] }>(`/orgs/${orgId}/institutes/${instId}/fee-payments${queryString(params)}`),
  createFeePayment: (orgId: number, instId: number, body: PaymentBody) =>
    request<PaymentResult>(`/orgs/${orgId}/institutes/${instId}/fee-payments`, { method: 'POST', body }),
  getFeePayment: (orgId: number, instId: number, paymentId: number) =>
    request<{ payment: FeePayment; receipt: FeeReceipt | null; allocations: PaymentResult['allocations']; reversals: FeePaymentReversal[] }>(`/orgs/${orgId}/institutes/${instId}/fee-payments/${paymentId}`),
  getPaymentReceipt: (orgId: number, instId: number, paymentId: number) =>
    request<ReceiptDetail>(`/orgs/${orgId}/institutes/${instId}/fee-payments/${paymentId}/receipt`),
  printPaymentReceipt: (orgId: number, instId: number, paymentId: number) =>
    request<{ receipt: FeeReceipt }>(`/orgs/${orgId}/institutes/${instId}/fee-payments/${paymentId}/receipt/print`, { method: 'POST' }),
  listFeeReceipts: (orgId: number, instId: number, params: Record<string, string | number | undefined> = {}) =>
    request<{ receipts: FeeReceipt[] }>(`/orgs/${orgId}/institutes/${instId}/fee-receipts${queryString(params)}`),

  // Fee waivers, adjustments, refunds and payment reversals
  listFeeWaivers: (orgId: number, instId: number, params: Record<string, string | number | undefined> = {}) =>
    request<{ feeWaivers: FeeWaiver[] }>(`/orgs/${orgId}/institutes/${instId}/fee-waivers${queryString(params)}`),
  createFeeWaiver: (orgId: number, instId: number, body: { student_fee_account_id: number; waiver_type: string; scheme_name?: string | null; amount: number; reason: string }) =>
    request<{ feeWaiverId: number }>(`/orgs/${orgId}/institutes/${instId}/fee-waivers`, { method: 'POST', body }),
  approveFeeWaiver: (orgId: number, instId: number, waiverId: number, body: { decision_reason?: string } = {}) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/fee-waivers/${waiverId}/approve`, { method: 'POST', body }),
  rejectFeeWaiver: (orgId: number, instId: number, waiverId: number, body: { decision_reason: string }) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/fee-waivers/${waiverId}/reject`, { method: 'POST', body }),
  cancelFeeWaiver: (orgId: number, instId: number, waiverId: number, body: { reason?: string } = {}) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/fee-waivers/${waiverId}/cancel`, { method: 'POST', body }),
  listFeeAdjustments: (orgId: number, instId: number, params: Record<string, string | number | undefined> = {}) =>
    request<{ feeAdjustments: FeeAdjustment[] }>(`/orgs/${orgId}/institutes/${instId}/fee-adjustments${queryString(params)}`),
  createFeeAdjustment: (orgId: number, instId: number, body: { student_fee_charge_id: number; adjustment_type: 'DEBIT' | 'CREDIT'; amount: number; reason: string }) =>
    request<{ feeAdjustmentId: number }>(`/orgs/${orgId}/institutes/${instId}/fee-adjustments`, { method: 'POST', body }),
  approveFeeAdjustment: (orgId: number, instId: number, adjustmentId: number, body: { decision_reason?: string } = {}) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/fee-adjustments/${adjustmentId}/approve`, { method: 'POST', body }),
  rejectFeeAdjustment: (orgId: number, instId: number, adjustmentId: number, body: { decision_reason: string }) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/fee-adjustments/${adjustmentId}/reject`, { method: 'POST', body }),
  listFeeRefunds: (orgId: number, instId: number, params: Record<string, string | number | undefined> = {}) =>
    request<{ feeRefunds: FeeRefund[] }>(`/orgs/${orgId}/institutes/${instId}/fee-refunds${queryString(params)}`),
  createFeeRefund: (orgId: number, instId: number, body: { student_fee_account_id: number; amount: number; refund_method: string; reference_number?: string | null; reason: string }) =>
    request<{ feeRefundId: number }>(`/orgs/${orgId}/institutes/${instId}/fee-refunds`, { method: 'POST', body }),
  approveFeeRefund: (orgId: number, instId: number, refundId: number, body: { decision_reason?: string } = {}) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/fee-refunds/${refundId}/approve`, { method: 'POST', body }),
  rejectFeeRefund: (orgId: number, instId: number, refundId: number, body: { decision_reason: string }) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/fee-refunds/${refundId}/reject`, { method: 'POST', body }),
  cancelFeeRefund: (orgId: number, instId: number, refundId: number, body: { reason?: string } = {}) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/fee-refunds/${refundId}/cancel`, { method: 'POST', body }),
  payFeeRefund: (orgId: number, instId: number, refundId: number, body: { reference_number?: string | null } = {}) =>
    request<{ ok: true; status: string }>(`/orgs/${orgId}/institutes/${instId}/fee-refunds/${refundId}/pay`, { method: 'POST', body }),
  listFeeReversals: (orgId: number, instId: number, params: Record<string, string | number | undefined> = {}) =>
    request<{ feePaymentReversals: FeePaymentReversal[] }>(`/orgs/${orgId}/institutes/${instId}/fee-payment-reversals${queryString(params)}`),
  createFeeReversal: (orgId: number, instId: number, body: { original_payment_id: number; reason: string }) =>
    request<{ feePaymentReversalId: number }>(`/orgs/${orgId}/institutes/${instId}/fee-payment-reversals`, { method: 'POST', body }),
  approveFeeReversal: (orgId: number, instId: number, reversalId: number, body: { decision_reason?: string } = {}) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/fee-payment-reversals/${reversalId}/approve`, { method: 'POST', body }),
  rejectFeeReversal: (orgId: number, instId: number, reversalId: number, body: { decision_reason: string }) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/fee-payment-reversals/${reversalId}/reject`, { method: 'POST', body }),
  cancelFeeReversal: (orgId: number, instId: number, reversalId: number, body: { reason?: string } = {}) =>
    request<{ ok: true }>(`/orgs/${orgId}/institutes/${instId}/fee-payment-reversals/${reversalId}/cancel`, { method: 'POST', body }),
  executeFeeReversal: (orgId: number, instId: number, reversalId: number) =>
    request<{ ok: true; status: string }>(`/orgs/${orgId}/institutes/${instId}/fee-payment-reversals/${reversalId}/execute`, { method: 'POST' }),

  // Fee reports
  feeDayBook: (orgId: number, instId: number, params: Record<string, string | undefined> = {}) =>
    request<FeeReportDayBook>(`/orgs/${orgId}/institutes/${instId}/fee-reports/day-book${queryString(params)}`),
  feeHeadWiseCollection: (orgId: number, params: Record<string, string | number | undefined> = {}) =>
    request<FeeReportHeadWise>(`/orgs/${orgId}/fee-reports/head-wise-collection${queryString(params)}`),
  feeOutstanding: (orgId: number, instId: number, params: Record<string, string | number | undefined> = {}) =>
    request<FeeReportOutstanding>(`/orgs/${orgId}/institutes/${instId}/fee-reports/outstanding${queryString(params)}`),
  feeDefaulters: (orgId: number, instId: number, params: Record<string, string | number | undefined> = {}) =>
    request<FeeReportDefaulters>(`/orgs/${orgId}/institutes/${instId}/fee-reports/defaulters${queryString(params)}`),
  feeDrawerReconciliation: (orgId: number, instId: number, params: Record<string, string | undefined> = {}) =>
    request<FeeReportDrawerReconciliation>(`/orgs/${orgId}/institutes/${instId}/fee-reports/drawer-reconciliation${queryString(params)}`),
  feeWaiverRefundRegister: (orgId: number, params: Record<string, string | number | undefined> = {}) =>
    request<FeeReportWaiverRefundRegister>(`/orgs/${orgId}/fee-reports/waiver-refund-register${queryString(params)}`),
};
