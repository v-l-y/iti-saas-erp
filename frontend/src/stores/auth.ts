import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { api } from '../api';
import { clearToken, getToken, setToken } from '../auth/token';
import type { Permission } from '../auth/permissions';
import type { InstituteSummary, Membership, OrgStatus, User, UserType } from '../api/types';

export interface OrganizationChoice {
  id: number;
  name: string;
  status: OrgStatus;
}

export const useAuthStore = defineStore('auth', () => {
  const token = ref<string | null>(getToken());
  const user = ref<User | null>(null);
  const memberships = ref<Membership[]>([]);
  const activeOrgId = ref<number | null>(null);
  const activeInstituteId = ref<number | null>(null);
  const institutes = ref<InstituteSummary[]>([]);
  const initialized = ref(false);
  const restoring = ref(false);
  const institutesLoading = ref(false);

  const isAuthenticated = computed(() => Boolean(token.value && user.value));

  const organizations = computed<OrganizationChoice[]>(() => {
    const seen = new Map<number, OrganizationChoice>();
    for (const m of memberships.value) {
      if (!seen.has(m.organization.id)) seen.set(m.organization.id, m.organization);
    }
    return [...seen.values()];
  });

  const activeOrganization = computed(
    () => organizations.value.find((o) => o.id === activeOrgId.value) ?? null,
  );

  const activeOrgMemberships = computed(() =>
    memberships.value.filter((m) => m.organization.id === activeOrgId.value),
  );

  const activeInstitute = computed(
    () => institutes.value.find((i) => i.id === activeInstituteId.value) ?? null,
  );

  const readOnly = computed(() => {
    const status = activeOrganization.value?.status;
    return status === 'SUSPENDED' || status === 'CANCELLED';
  });

  /** True when the user holds an organization-wide role in the active organization. */
  const orgWide = computed(() => activeOrgMemberships.value.some((m) => m.institute === null));

  function membershipAllows(membership: Membership, permission: Permission): boolean {
    if (readOnly.value && !permission.endsWith('.view')) return false;
    // Effective permissions come from /auth/me (role + per-person overrides), so custom roles work too.
    return membership.permissions.includes(permission);
  }

  /** Organization-level permission: only organization-wide memberships count (same rule as the API). */
  function canOrg(permission: Permission): boolean {
    return activeOrgMemberships.value.some(
      (m) => m.institute === null && membershipAllows(m, permission),
    );
  }

  /** Permission inside one institute: organization-wide roles plus roles held in that institute. */
  function canInInstitute(permission: Permission, instituteId: number | null): boolean {
    if (instituteId === null) return canOrg(permission);
    return activeOrgMemberships.value.some(
      (m) => (m.institute === null || m.institute.id === instituteId) && membershipAllows(m, permission),
    );
  }

  /** True if any active membership in the organization grants the permission (for navigation). */
  function canAnywhere(permission: Permission): boolean {
    return activeOrgMemberships.value.some((m) => membershipAllows(m, permission));
  }

  function applySession(newToken: string): void {
    setToken(newToken);
    token.value = newToken;
  }

  function ensureActiveOrg(): void {
    if (organizations.value.length === 0) {
      activeOrgId.value = null;
      activeInstituteId.value = null;
      institutes.value = [];
      return;
    }
    if (!activeOrgId.value || !organizations.value.some((o) => o.id === activeOrgId.value)) {
      activeOrgId.value = organizations.value[0]!.id;
      activeInstituteId.value = null;
      institutes.value = [];
    }
  }

  async function applyMe(): Promise<void> {
    const me = await api.me();
    user.value = {
      id: me.user.id,
      name: me.user.name,
      userType: me.user.userType as UserType,
      mfaEnabled: me.user.mfaEnabled,
    };
    memberships.value = me.memberships;
    initialized.value = true;
    ensureActiveOrg();
    if (activeOrgId.value !== null) await loadInstitutes();
  }

  async function loadInstitutes(): Promise<void> {
    if (activeOrgId.value === null) {
      institutes.value = [];
      activeInstituteId.value = null;
      return;
    }
    if (!canAnywhere('institute.view')) {
      institutes.value = [];
      activeInstituteId.value = null;
      return;
    }
    institutesLoading.value = true;
    try {
      const result = await api.listInstitutes(activeOrgId.value);
      institutes.value = result.institutes;
      if (
        activeInstituteId.value === null ||
        !result.institutes.some((i) => i.id === activeInstituteId.value)
      ) {
        activeInstituteId.value = result.institutes[0]?.id ?? null;
      }
    } catch {
      institutes.value = [];
      activeInstituteId.value = null;
    } finally {
      institutesLoading.value = false;
    }
  }

  /** Restore the session from sessionStorage (called by the router guard on first navigation). */
  async function restore(): Promise<void> {
    if (!getToken()) {
      token.value = null;
      initialized.value = true;
      return;
    }
    if (restoring.value) return;
    restoring.value = true;
    token.value = getToken();
    try {
      await applyMe();
    } catch (error) {
      clearSession();
      throw error;
    } finally {
      restoring.value = false;
    }
  }

  async function login(loginId: string, password: string, code?: string): Promise<void> {
    const result = await api.login({ login: loginId, password, ...(code ? { code } : {}) });
    if (!result.token) throw new Error('The server did not return a session token');
    applySession(result.token);
    await applyMe();
  }

  /** After two-step sign-in was turned on or off. */
  function setMfaEnabled(enabled: boolean): void {
    if (user.value) user.value.mfaEnabled = enabled;
  }

  async function logout(): Promise<void> {
    try {
      if (getToken()) await api.logout();
    } catch {
      // The local session must still end even if the server cannot be reached.
    }
    clearSession();
  }

  async function selectOrganization(orgId: number): Promise<void> {
    activeOrgId.value = orgId;
    activeInstituteId.value = null;
    institutes.value = [];
    await loadInstitutes();
  }

  function selectInstitute(instituteId: number | null): void {
    activeInstituteId.value =
      instituteId !== null && institutes.value.some((i) => i.id === instituteId) ? instituteId : null;
  }

  function clearSession(): void {
    clearToken();
    token.value = null;
    user.value = null;
    memberships.value = [];
    activeOrgId.value = null;
    activeInstituteId.value = null;
    institutes.value = [];
    initialized.value = false;
  }

  return {
    token,
    user,
    memberships,
    activeOrgId,
    activeInstituteId,
    institutes,
    initialized,
    restoring,
    institutesLoading,
    isAuthenticated,
    organizations,
    activeOrganization,
    activeOrgMemberships,
    activeInstitute,
    readOnly,
    orgWide,
    canOrg,
    canInInstitute,
    canAnywhere,
    loadInstitutes,
    restore,
    login,
    logout,
    setMfaEnabled,
    selectOrganization,
    selectInstitute,
    clearSession,
  };
});
