<script setup lang="ts">
import { t } from '../i18n';
import { computed } from 'vue';
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import LanguageToggle from './LanguageToggle.vue';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const showOrganization = computed(() => auth.canOrg('org.view'));
const showStaff = computed(() => auth.canAnywhere('members.view'));
const showRoles = computed(() => auth.canOrg('members.view'));
const showSetup = computed(() => auth.canAnywhere('setup.view'));
const showPlatform = computed(() => auth.user?.userType === 'PLATFORM');
const hasNav = computed(() => auth.memberships.length > 0 || showPlatform.value);

const roleSummary = computed(() => {
  const codes = [...new Set(auth.activeOrgMemberships.map((m) => t(m.role.name)))];
  return codes.join(', ');
});

async function onOrganizationChange(event: Event): Promise<void> {
  const orgId = Number((event.target as HTMLSelectElement).value);
  if (!orgId || orgId === auth.activeOrgId) return;
  await auth.selectOrganization(orgId);
  if (route.name === 'organization' && !auth.canOrg('org.view')) {
    void router.replace({ name: 'institutes' });
  } else if (route.name === 'staff' && !auth.canAnywhere('members.view')) {
    void router.replace({ name: 'institutes' });
  } else if ((route.name === 'shifts' || route.name === 'trade-units' || route.name === 'seat-matrix') && !auth.canAnywhere('setup.view')) {
    void router.replace({ name: 'institutes' });
  }
}

function onInstituteChange(event: Event): void {
  const value = (event.target as HTMLSelectElement).value;
  auth.selectInstitute(value ? Number(value) : null);
}

async function onLogout(): Promise<void> {
  await auth.logout();
  await router.push({ name: 'login' });
}
</script>

<template>
  <div class="app-shell">
    <header class="app-header">
      <div class="header-row">
        <RouterLink to="/institutes" class="brand">
          <span class="brand-mark" aria-hidden="true">ITI</span>
          <span class="brand-text">SaaS ERP</span>
        </RouterLink>

        <div class="header-controls">
          <label v-if="auth.organizations.length > 0" class="switcher">
            <span>{{ t('Organization') }}</span>
            <select
              :aria-label="t('Organization')"
              :value="auth.activeOrgId ?? ''"
              :disabled="auth.organizations.length < 2"
              @change="onOrganizationChange"
            >
              <option v-for="org in auth.organizations" :key="org.id" :value="org.id">
                {{ org.name }}
              </option>
            </select>
          </label>

          <label v-if="auth.institutes.length > 0" class="switcher">
            <span>{{ t('Institute') }}</span>
            <select :aria-label="t('Institute')" :value="auth.activeInstituteId ?? ''" @change="onInstituteChange">
              <option v-for="inst in auth.institutes" :key="inst.id" :value="inst.id">
                {{ inst.official_name }}
              </option>
            </select>
          </label>

          <div class="user-box">
            <span class="user-name">{{ auth.user?.name }}</span>
            <span v-if="roleSummary" class="user-role">{{ roleSummary }}</span>
          </div>

          <LanguageToggle />
          <button type="button" class="btn btn-secondary btn-small" @click="onLogout">{{ t('Log out') }}</button>
        </div>
      </div>

      <nav v-if="hasNav" class="app-nav" :aria-label="t('Main navigation')">
        <RouterLink v-if="showPlatform" :to="{ name: 'platform-organizations' }" class="nav-link">
          {{ t('All organizations') }}
        </RouterLink>
        <RouterLink v-if="showPlatform" :to="{ name: 'platform-masters' }" class="nav-link">
          {{ t('Masters') }}
        </RouterLink>
        <RouterLink v-if="auth.memberships.length > 0" :to="{ name: 'institutes' }" class="nav-link">{{ t('Institutes') }}</RouterLink>
        <RouterLink v-if="showOrganization" :to="{ name: 'organization' }" class="nav-link">
          {{ t('Organization') }}
        </RouterLink>
        <RouterLink v-if="showStaff" :to="{ name: 'staff' }" class="nav-link">{{ t('Staff') }}</RouterLink>
        <RouterLink v-if="showRoles" :to="{ name: 'roles' }" class="nav-link">{{ t('Roles') }}</RouterLink>
        <template v-if="showSetup">
          <RouterLink :to="{ name: 'shifts' }" class="nav-link">{{ t('Shifts') }}</RouterLink>
          <RouterLink :to="{ name: 'trade-units' }" class="nav-link">{{ t('Trade units (ITSU)') }}</RouterLink>
          <RouterLink :to="{ name: 'seat-matrix' }" class="nav-link">{{ t('Seat matrix') }}</RouterLink>
        </template>
      </nav>
    </header>

    <main class="app-main">
      <div v-if="auth.memberships.length === 0 && !showPlatform" class="card empty-state">
        <h1>{{ t('No organization access') }}</h1>
        <p>
          {{ t('Your account is not an active member of any organization yet. Ask your organization administrator for an invitation, or contact support.') }}
        </p>
        <button type="button" class="btn btn-primary" @click="onLogout">{{ t('Log out') }}</button>
      </div>

      <template v-else>
        <div
          v-if="auth.readOnly"
          class="alert alert-warning"
          role="status"
          data-testid="read-only-banner"
        >
          <p class="alert-message">
            {{ t('This organization is {status}. Data is read-only; changes are not allowed.', { status: t(auth.activeOrganization?.status ?? '') }) }}
          </p>
        </div>
        <RouterView />
      </template>
    </main>
  </div>
</template>
