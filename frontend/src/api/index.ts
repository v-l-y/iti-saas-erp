import { request } from './client';
import type {
  AcceptInvitationBody,
  AcademicSession,
  CreateOrgBody,
  District,
  ExamCycle,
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
  MasterSessionBody,
  MasterSessionUpdateBody,
  MasterSubjectBody,
  MasterSubjectUpdateBody,
  MasterTradeBody,
  MasterTradeUpdateBody,
  MeResponse,
  Member,
  Organization,
  OrgUpdateBody,
  PermissionInfo,
  PermissionOverride,
  PlanSummary,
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
} from './types';

export const api = {
  // Auth
  login: (body: LoginBody) => request<LoginResult>('/auth/login', { method: 'POST', body, auth: false }),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),
  me: () => request<MeResponse>('/auth/me'),
  acceptInvitation: (body: AcceptInvitationBody) =>
    request<{ userId: number; organizationId: number }>('/auth/invitations/accept', {
      method: 'POST',
      body,
      auth: false,
    }),

  // Platform administration
  listPlatformOrganizations: () =>
    request<{ organizations: PlatformOrganization[] }>('/platform/organizations'),
  listPlans: () => request<{ plans: PlanSummary[] }>('/platform/plans'),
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

  // Organization
  getOrganization: (orgId: number) =>
    request<{ organization: Organization; subscription: Subscription | null }>(`/orgs/${orgId}`),
  updateOrganization: (orgId: number, body: OrgUpdateBody) =>
    request<{ ok: true }>(`/orgs/${orgId}`, { method: 'PATCH', body }),

  // Institutes
  listInstitutes: (orgId: number) => request<{ institutes: InstituteSummary[] }>(`/orgs/${orgId}/institutes`),
  getInstitute: (orgId: number, instId: number) =>
    request<{ institute: Institute }>(`/orgs/${orgId}/institutes/${instId}`),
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
};
