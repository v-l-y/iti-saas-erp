import { request } from './client';
import type {
  AcceptInvitationBody,
  CreateOrgBody,
  District,
  Institute,
  InstituteCreateBody,
  InstituteSummary,
  InstituteUpdateBody,
  InviteBody,
  LoginBody,
  LoginResult,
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
  Shift,
  ShiftBody,
  State,
  Subscription,
  Trade,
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
};
