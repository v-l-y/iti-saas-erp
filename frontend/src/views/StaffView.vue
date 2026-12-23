<script setup lang="ts">
import { t } from '../i18n';
import { computed, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Column from 'primevue/column';
import DataTable from 'primevue/datatable';
import InputText from 'primevue/inputtext';
import Message from 'primevue/message';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import { api } from '../api';
import type { InviteBody, Member } from '../api/types';
import { BUILT_IN_ROLES, type Permission } from '../auth/permissions';
import FormAlert from '../components/FormAlert.vue';
import { useAuthStore } from '../stores/auth';
import { formatDate } from '../format';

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

const roleSelectOptions = computed(() =>
  roleOptions.value.map((role) => ({
    value: role.code,
    label: `${t(role.name)} (${role.code}) — ${role.scope === 'ORGANIZATION' ? t('organization-wide') : t('one institute')}`,
  })),
);
const inviteInstituteOptions = computed(() =>
  inviteInstitutes.value.map((inst) => ({ value: String(inst.id), label: inst.official_name })),
);
const filterInstituteOptions = computed(() => [
  ...(canViewAll.value ? [{ value: '', label: t('All institutes') }] : []),
  ...filterableInstitutes.value.map((inst) => ({ value: String(inst.id), label: inst.official_name })),
]);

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

async function onFilterChange(value: string | null): Promise<void> {
  filterInstituteId.value = value ?? '';
  await load();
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

function onRoleSelect(value: string | null): void {
  inviteRole.value = value ?? '';
  onRoleChange();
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
  <section class="flex flex-column gap-3">
    <div class="flex flex-wrap align-items-start justify-content-between gap-3">
      <div>
        <h1 class="m-0">{{ t('Staff') }}</h1>
        <p class="m-0 mt-1">{{ t('Staff logins, roles and invitations') }}</p>
      </div>
      <Button
        v-if="canInviteAny"
        :label="showInvite ? t('Close invite form') : t('Invite staff')"
        @click="openInvite"
      />
    </div>

    <Card v-if="!canViewAny">
      <template #content>
        <p class="m-0">{{ t('You do not have permission to view staff with your current role.') }}</p>
      </template>
    </Card>

    <template v-else>
      <Message v-if="actionSuccess" severity="success" :closable="false" role="status">{{ actionSuccess }}</Message>
      <FormAlert :error="actionError" />

      <Card v-if="showInvite && canInviteAny">
        <template #title>{{ t('Invite staff') }}</template>
        <template #content>
          <div class="flex flex-column gap-3">
            <p class="m-0 text-sm">
              {{ t('The person receives an invitation link by email or SMS. Organization-wide roles do not need an institute; institute roles need one.') }}
            </p>
            <FormAlert :error="inviteError" />

            <Message v-if="inviteResult" severity="success" :closable="false" role="status" data-testid="invite-result">
              <div class="flex flex-column gap-2 align-items-start">
                <span class="font-semibold">
                  {{ t('Invitation created (ID {id}).', { id: inviteResult.invitationId }) }}
                  <template v-if="inviteResult.token">
                    {{ t('Share this link with the person (shown only outside production):') }}
                  </template>
                  <template v-else>
                    {{ t('The invitation will be delivered by email or SMS.') }}
                  </template>
                </span>
                <div v-if="inviteLink" class="flex flex-wrap align-items-center gap-2">
                  <a :href="inviteLink" data-testid="invite-link" class="text-sm">{{ inviteLink }}</a>
                  <Button
                    size="small"
                    severity="secondary"
                    :label="copied ? t('Copied') : t('Copy link')"
                    @click="copyInviteLink"
                  />
                </div>
              </div>
            </Message>

            <form class="grid formgrid" novalidate @submit.prevent="submitInvite">
              <div class="field col-12 md:col-6">
                <label for="invite-email">{{ t('Email') }}</label>
                <InputText id="invite-email" v-model="inviteEmail" type="email" maxlength="191" placeholder="name@example.in" fluid />
              </div>
              <div class="field col-12 md:col-6">
                <label for="invite-mobile">{{ t('Mobile') }}</label>
                <InputText id="invite-mobile" v-model="inviteMobile" type="tel" inputmode="numeric" maxlength="10" placeholder="9876543210" fluid />
                <small>{{ t('Email or mobile is required. Mobile: 10 digits, without +91 or 0.') }}</small>
              </div>
              <div class="field col-12 md:col-6">
                <label for="invite-role">{{ t('Role *') }}</label>
                <Select
                  :model-value="inviteRole"
                  input-id="invite-role"
                  :options="roleSelectOptions"
                  option-label="label"
                  option-value="value"
                  :placeholder="t('Select role')"
                  @update:model-value="onRoleSelect"
                />
              </div>
              <div v-if="needsInstitute" class="field col-12 md:col-6">
                <label for="invite-institute">{{ t('Institute *') }}</label>
                <Select
                  v-model="inviteInstituteId"
                  input-id="invite-institute"
                  :options="inviteInstituteOptions"
                  option-label="label"
                  option-value="value"
                  :placeholder="t('Select institute')"
                />
              </div>
              <div class="col-12 flex flex-wrap gap-2">
                <Button type="submit" :label="inviteBusy ? t('Sending…') : t('Send invitation')" :disabled="inviteBusy" />
              </div>
            </form>
          </div>
        </template>
      </Card>

      <Card>
        <template #content>
          <div class="flex flex-column gap-3">
            <div class="flex flex-wrap align-items-center justify-content-between gap-2">
              <h2 class="m-0">{{ t('Members') }}</h2>
              <div v-if="canViewAll || filterableInstitutes.length > 1" class="flex flex-column gap-1">
                <label for="staff-filter-institute" class="text-sm">{{ t('Filter by institute') }}</label>
                <Select
                  :model-value="filterInstituteId"
                  input-id="staff-filter-institute"
                  :options="filterInstituteOptions" :placeholder="filterInstituteOptions[0]?.label"
                  option-label="label"
                  option-value="value"
                  @update:model-value="onFilterChange"
                />
              </div>
            </div>

            <FormAlert :error="error" />

            <p v-if="loading && members.length === 0" class="m-0">{{ t('Loading staff…') }}</p>
            <p v-else-if="members.length === 0" class="m-0">{{ t('No staff found.') }}</p>

            <DataTable v-else :value="members" paginator :rows="25" :always-show-paginator="false">
              <Column :header="t('Name')">
                <template #body="{ data }"><span class="font-semibold">{{ data.name }}</span></template>
              </Column>
              <Column :header="t('Contact')">
                <template #body="{ data }">
                  <div v-if="data.email">{{ data.email }}</div>
                  <div v-if="data.mobile" class="text-sm">{{ data.mobile }}</div>
                  <span v-if="!data.email && !data.mobile">—</span>
                </template>
              </Column>
              <Column :header="t('Role')">
                <template #body="{ data }">
                  {{ t(data.role_name) }}
                  <div class="text-sm">{{ data.role_code }}</div>
                </template>
              </Column>
              <Column :header="t('Institute')">
                <template #body="{ data }">{{ data.institute_name ?? t('Organization-wide') }}</template>
              </Column>
              <Column :header="t('Status')">
                <template #body="{ data }">
                  <Tag :value="t(data.status)" :severity="data.status === 'ACTIVE' ? 'success' : 'secondary'" />
                </template>
              </Column>
              <Column :header="t('Added')">
                <template #body="{ data }">{{ formatDate(data.created_at) }}</template>
              </Column>
              <Column :header="t('Actions')">
                <template #body="{ data }">
                  <div class="flex flex-wrap align-items-center gap-2">
                    <Button
                      v-if="canEditPermissions(data)"
                      as="router-link"
                      :to="{ name: 'member-permissions', params: { membershipId: data.id } }"
                      size="small"
                      severity="secondary"
                      :data-testid="`permissions-${data.id}`"
                      :label="t('Permissions')"
                    />
                    <template v-if="canRevoke(data)">
                      <template v-if="pendingRevokeId === data.id">
                        <Button
                          size="small"
                          severity="danger"
                          :disabled="revokingId === data.id"
                          :label="revokingId === data.id ? t('Revoking…') : t('Confirm revoke')"
                          @click="confirmRevoke(data)"
                        />
                        <Button size="small" severity="secondary" :label="t('Cancel')" @click="pendingRevokeId = null" />
                      </template>
                      <Button
                        v-else
                        size="small"
                        severity="secondary"
                        :label="t('Revoke')"
                        @click="askRevoke(data)"
                      />
                    </template>
                    <span v-else-if="data.user_id === auth.user?.id" class="text-sm">{{ t('You') }}</span>
                    <span v-else class="text-sm">—</span>
                  </div>
                </template>
              </Column>
            </DataTable>
          </div>
        </template>
      </Card>
    </template>
  </section>
</template>
