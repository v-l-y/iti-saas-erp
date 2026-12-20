<script setup lang="ts">
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { api } from '../api';
import type { InviteBody, Member } from '../api/types';
import { BUILT_IN_ROLES, type Permission } from '../auth/permissions';
import FormAlert from '../components/FormAlert.vue';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const router = useRouter();

const members = ref<Member[]>([]);
const loading = ref(false);
const error = ref<unknown>(null);
const availableRoles = ref<{ code: string; name: string; scope: 'ORGANIZATION' | 'INSTITUTE'; permissions: string[] | null }[]>(
  BUILT_IN_ROLES.map((r) => ({ code: r.code, name: r.name, scope: r.scope, permissions: null })),
);

const filterInstituteId = ref('');
const showInvite = ref(false);
const inviteEmail = ref('');
const inviteMobile = ref('');
const inviteRole = ref('');
const inviteInstituteId = ref('');
const inviteError = ref<unknown>(null);
const inviteBusy = ref(false);
const inviteResult = ref<{ invitationId: number; token?: string } | null>(null);
const copied = ref(false);

const actionError = ref<unknown>(null);
const actionSuccess = ref('');
const pendingRevokeId = ref<number | null>(null);
const revokingId = ref<number | null>(null);

const canViewAll = computed(() => auth.canOrg('members.view'));
const filterableInstitutes = computed(() =>
  auth.institutes.filter((inst) => auth.canInInstitute('members.view', inst.id)),
);
const canViewAny = computed(() => canViewAll.value || filterableInstitutes.value.length > 0);
const canInviteOrg = computed(() => auth.canOrg('members.manage'));
const invitableInstitutes = computed(() =>
  auth.institutes.filter((inst) => auth.canInInstitute('members.manage', inst.id)),
);
const canInviteAny = computed(
  () => canInviteOrg.value || invitableInstitutes.value.some((i) => auth.canInInstitute('members.manage', i.id)),
);

/** A role can be offered only if the inviter holds all its permissions (the API enforces the same). */
function canGrantRole(role: { scope: string; permissions: string[] | null }): boolean {
  const perms = (role.permissions ?? []) as Permission[];
  if (role.scope === 'ORGANIZATION') return canInviteOrg.value && perms.every((p) => auth.canOrg(p));
  return invitableInstitutes.value.some((inst) => perms.every((p) => auth.canInInstitute(p, inst.id)));
}

const roleOptions = computed(() => availableRoles.value.filter(canGrantRole));

function canEditPermissions(member: Member): boolean {
  return auth.canOrg('members.manage') && !auth.readOnly && member.status === 'ACTIVE' && member.user_id !== auth.user?.id && member.role_code !== 'ORG_ADMIN';
}
const selectedRole = computed(() => availableRoles.value.find((r) => r.code === inviteRole.value) ?? null);
const needsInstitute = computed(() => selectedRole.value?.scope === 'INSTITUTE');
const inviteInstitutes = computed(() =>
  selectedRole.value?.scope === 'INSTITUTE' ? invitableInstitutes.value : [],
);

const inviteLink = computed(() => {
  const token = inviteResult.value?.token;
  if (!token) return '';
  return `${window.location.origin}${router.resolve({ name: 'accept-invitation', query: { token } }).href}`;
});

function nullableText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function formatDate(value: string | null): string {
  if (!value) return '—';
  return value.slice(0, 10);
}

function ensureFilter(): void {
  const options = filterableInstitutes.value;
  if (canViewAll.value) {
    if (filterInstituteId.value && !options.some((i) => String(i.id) === filterInstituteId.value)) {
      filterInstituteId.value = '';
    }
    return;
  }
  if (!filterInstituteId.value || !options.some((i) => String(i.id) === filterInstituteId.value)) {
    filterInstituteId.value = options[0] ? String(options[0].id) : '';
  }
}

async function load(): Promise<void> {
  error.value = null;
  if (!auth.activeOrgId || !canViewAny.value) {
    members.value = [];
    return;
  }
  ensureFilter();
  loading.value = true;
  try {
    const instituteId = filterInstituteId.value ? Number(filterInstituteId.value) : undefined;
    const result = await api.listMembers(auth.activeOrgId, instituteId);
    members.value = result.members;
    try {
      const roles = await api.listRoles(
        auth.activeOrgId,
        instituteId ?? auth.activeInstituteId ?? undefined,
      );
      if (roles.roles.length > 0) {
        availableRoles.value = roles.roles.map((r) => ({ code: r.code, name: r.name, scope: r.scope, permissions: r.permissions }));
      }
    } catch {
      // Keep the built-in role list as a fallback; the API still enforces permissions.
    }
  } catch (err) {
    error.value = err;
  } finally {
    loading.value = false;
  }
}

async function reloadForOrg(): Promise<void> {
  actionError.value = null;
  actionSuccess.value = '';
  inviteResult.value = null;
  inviteError.value = null;
  showInvite.value = false;
  pendingRevokeId.value = null;
  filterInstituteId.value = '';
  await load();
}

function openInvite(): void {
  showInvite.value = !showInvite.value;
  inviteError.value = null;
  inviteResult.value = null;
  copied.value = false;
  if (showInvite.value) {
    inviteRole.value = '';
    inviteEmail.value = '';
    inviteMobile.value = '';
    inviteInstituteId.value = invitableInstitutes.value[0] ? String(invitableInstitutes.value[0].id) : '';
  }
}

function onRoleChange(): void {
  inviteError.value = null;
  if (selectedRole.value?.scope === 'ORGANIZATION') {
    inviteInstituteId.value = '';
  } else if (!inviteInstituteId.value && invitableInstitutes.value[0]) {
    inviteInstituteId.value = String(invitableInstitutes.value[0].id);
  }
}

async function submitInvite(): Promise<void> {
  if (!auth.activeOrgId) return;
  inviteError.value = null;
  inviteResult.value = null;
  copied.value = false;

  const role = selectedRole.value;
  if (!role) {
    inviteError.value = new Error(t('Choose a role for the invitation.'));
    return;
  }
  if (!inviteEmail.value.trim() && !inviteMobile.value.trim()) {
    inviteError.value = new Error(t('Enter an email or a mobile number.'));
    return;
  }
  let instituteId: number | null = null;
  if (role.scope === 'INSTITUTE') {
    if (!inviteInstituteId.value) {
      inviteError.value = new Error(t('Choose the institute for this role.'));
      return;
    }
    instituteId = Number(inviteInstituteId.value);
    if (!auth.canInInstitute('members.manage', instituteId)) {
      inviteError.value = new Error(t('You do not have permission to invite staff in this institute.'));
      return;
    }
  } else if (!auth.canOrg('members.manage')) {
    inviteError.value = new Error(t('You do not have permission to invite organization-wide staff.'));
    return;
  }

  inviteBusy.value = true;
  try {
    const body: InviteBody = {
      email: nullableText(inviteEmail.value),
      mobile: nullableText(inviteMobile.value),
      role_code: role.code,
      institute_id: instituteId,
    };
    inviteResult.value = await api.inviteMember(auth.activeOrgId, body);
    inviteEmail.value = '';
    inviteMobile.value = '';
  } catch (err) {
    inviteError.value = err;
  } finally {
    inviteBusy.value = false;
  }
}

async function copyInviteLink(): Promise<void> {
  if (!inviteLink.value) return;
  try {
    await navigator.clipboard.writeText(inviteLink.value);
    copied.value = true;
  } catch {
    copied.value = false;
  }
}

function canRevoke(member: Member): boolean {
  if (member.user_id === auth.user?.id || member.status !== 'ACTIVE') return false;
  return member.institute_id === null
    ? auth.canOrg('members.manage')
    : auth.canInInstitute('members.manage', member.institute_id);
}

function askRevoke(member: Member): void {
  actionError.value = null;
  actionSuccess.value = '';
  pendingRevokeId.value = member.id;
}

async function confirmRevoke(member: Member): Promise<void> {
  if (!auth.activeOrgId) return;
  actionError.value = null;
  revokingId.value = member.id;
  try {
    await api.revokeMember(auth.activeOrgId, member.id);
    pendingRevokeId.value = null;
    actionSuccess.value = t('Access revoked for {name}.', { name: member.name });
    await load();
  } catch (err) {
    actionError.value = err;
  } finally {
    revokingId.value = null;
  }
}

onMounted(() => {
  void reloadForOrg();
});

watch(
  () => auth.activeOrgId,
  () => {
    void reloadForOrg();
  },
);

watch(
  () => auth.institutes.map((i) => i.id).join(','),
  () => {
    if (!auth.activeOrgId) return;
    ensureFilter();
    void load();
  },
);
</script>

<template>
  <section class="page">
    <div class="page-head">
      <div>
        <h1>{{ t('Staff') }}</h1>
        <p class="muted">{{ t('Staff logins, roles and invitations') }}</p>
      </div>
      <button v-if="canInviteAny" type="button" class="btn btn-primary" @click="openInvite">
        {{ showInvite ? t('Close invite form') : t('Invite staff') }}
      </button>
    </div>

    <div v-if="!canViewAny" class="card">
      <p>{{ t('You do not have permission to view staff with your current role.') }}</p>
    </div>

    <template v-else>
      <div v-if="actionSuccess" class="alert alert-success" role="status">{{ actionSuccess }}</div>
      <FormAlert :error="actionError" />

      <div v-if="showInvite && canInviteAny" class="card">
        <h2>{{ t('Invite staff') }}</h2>
        <p class="muted small">
          {{ t('The person receives an invitation link by email or SMS. Organization-wide roles do not need an institute; institute roles need one.') }}
        </p>
        <FormAlert :error="inviteError" />

        <div v-if="inviteResult" class="alert alert-success" role="status" data-testid="invite-result">
          <p class="alert-message">
            {{ t('Invitation created (ID {id}).', { id: inviteResult.invitationId }) }}
            <template v-if="inviteResult.token">
              {{ t('Share this link with the person (shown only outside production):') }}
            </template>
            <template v-else>
              {{ t('The invitation will be delivered by email or SMS.') }}
            </template>
          </p>
          <div v-if="inviteLink" class="invite-link-row">
            <a :href="inviteLink" class="invite-link" data-testid="invite-link">{{ inviteLink }}</a>
            <button type="button" class="btn btn-secondary btn-small" @click="copyInviteLink">
              {{ copied ? t('Copied') : t('Copy link') }}
            </button>
          </div>
        </div>

        <form class="form-grid" novalidate @submit.prevent="submitInvite">
          <div class="field">
            <label for="invite-email">{{ t('Email') }}</label>
            <input id="invite-email" v-model="inviteEmail" type="email" maxlength="191" placeholder="name@example.in" />
          </div>
          <div class="field">
            <label for="invite-mobile">{{ t('Mobile') }}</label>
            <input id="invite-mobile" v-model="inviteMobile" type="tel" inputmode="numeric" maxlength="10" placeholder="9876543210" />
            <p class="hint">{{ t('Email or mobile is required. Mobile: 10 digits, without +91 or 0.') }}</p>
          </div>
          <div class="field">
            <label for="invite-role">{{ t('Role *') }}</label>
            <select id="invite-role" v-model="inviteRole" required @change="onRoleChange">
              <option value="">{{ t('Select role') }}</option>
              <option v-for="role in roleOptions" :key="role.code" :value="role.code">
                {{ t(role.name) }} ({{ role.code }}) — {{ role.scope === 'ORGANIZATION' ? t('organization-wide') : t('one institute') }}
              </option>
            </select>
          </div>
          <div v-if="needsInstitute" class="field">
            <label for="invite-institute">{{ t('Institute *') }}</label>
            <select id="invite-institute" v-model="inviteInstituteId" required>
              <option value="">{{ t('Select institute') }}</option>
              <option v-for="inst in inviteInstitutes" :key="inst.id" :value="String(inst.id)">
                {{ inst.official_name }}
              </option>
            </select>
          </div>
          <div class="form-actions field-wide">
            <button type="submit" class="btn btn-primary" :disabled="inviteBusy">
              {{ inviteBusy ? t('Sending…') : t('Send invitation') }}
            </button>
          </div>
        </form>
      </div>

      <div class="card">
        <div class="section-head">
          <h2>{{ t('Members') }}</h2>
          <label v-if="canViewAll || filterableInstitutes.length > 1" class="switcher inline-switcher">
            <span>{{ t('Filter by institute') }}</span>
            <select :aria-label="t('Filter by institute')" v-model="filterInstituteId" @change="load">
              <option v-if="canViewAll" value="">{{ t('All institutes') }}</option>
              <option v-for="inst in filterableInstitutes" :key="inst.id" :value="String(inst.id)">
                {{ inst.official_name }}
              </option>
            </select>
          </label>
        </div>

        <FormAlert :error="error" />

        <div v-if="loading && members.length === 0" class="muted">{{ t('Loading staff…') }}</div>
        <p v-else-if="members.length === 0" class="muted">{{ t('No staff found.') }}</p>

        <div v-else class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>{{ t('Name') }}</th>
                <th>{{ t('Contact') }}</th>
                <th>{{ t('Role') }}</th>
                <th>{{ t('Institute') }}</th>
                <th>{{ t('Status') }}</th>
                <th>{{ t('Added') }}</th>
                <th>{{ t('Actions') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="member in members" :key="member.id">
                <td><strong>{{ member.name }}</strong></td>
                <td>
                  <div v-if="member.email">{{ member.email }}</div>
                  <div v-if="member.mobile" class="muted small">{{ member.mobile }}</div>
                  <span v-if="!member.email && !member.mobile">—</span>
                </td>
                <td>
                  {{ t(member.role_name) }}
                  <div class="muted small">{{ member.role_code }}</div>
                </td>
                <td>{{ member.institute_name ?? t('Organization-wide') }}</td>
                <td>
                  <span class="badge" :class="member.status === 'ACTIVE' ? 'badge-active' : 'badge-inactive'">
                    {{ t(member.status) }}
                  </span>
                </td>
                <td>{{ formatDate(member.created_at) }}</td>
                <td>
                  <RouterLink
                    v-if="canEditPermissions(member)"
                    :to="{ name: 'member-permissions', params: { membershipId: member.id } }"
                    class="btn btn-secondary btn-small"
                    :data-testid="`permissions-${member.id}`"
                  >{{ t('Permissions') }}</RouterLink>
                  <template v-if="canRevoke(member)">
                    <template v-if="pendingRevokeId === member.id">
                      <button
                        type="button"
                        class="btn btn-danger btn-small"
                        :disabled="revokingId === member.id"
                        @click="confirmRevoke(member)"
                      >
                        {{ revokingId === member.id ? t('Revoking…') : t('Confirm revoke') }}
                      </button>
                      <button type="button" class="btn btn-secondary btn-small" @click="pendingRevokeId = null">
                        {{ t('Cancel') }}
                      </button>
                    </template>
                    <button v-else type="button" class="btn btn-secondary btn-small" @click="askRevoke(member)">
                      {{ t('Revoke') }}
                    </button>
                  </template>
                  <span v-else-if="member.user_id === auth.user?.id" class="muted small">{{ t('You') }}</span>
                  <span v-else class="muted small">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </section>
</template>
