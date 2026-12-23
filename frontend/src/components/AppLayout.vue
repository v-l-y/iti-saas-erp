<script setup lang="ts">
import { t } from '../i18n';
import { computed } from 'vue';
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router';
import Button from 'primevue/button';
import Card from 'primevue/card';
import Message from 'primevue/message';
import Select from 'primevue/select';
import Tag from 'primevue/tag';
import Toolbar from 'primevue/toolbar';
import { useAuthStore } from '../stores/auth';
import LanguageToggle from './LanguageToggle.vue';
import StepUpDialog from './StepUpDialog.vue';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const showOrganization = computed(() => auth.canOrg('org.view'));
const showStaff = computed(() => auth.canAnywhere('members.view'));
const showRoles = computed(() => auth.canOrg('members.view'));
const showSetup = computed(() => auth.canAnywhere('setup.view'));
const showAdmission = computed(() => auth.canAnywhere('admission.view'));
const showTraining = computed(() => auth.canAnywhere('training.view'));
const showExam = computed(() => auth.canAnywhere('exam.view'));
const showCompliance = computed(() => auth.canAnywhere('compliance.view'));
const showFees = computed(() => auth.canAnywhere('fees.view'));
const showReports = computed(() => auth.canAnywhere('reports.view'));
const showAudit = computed(() => auth.canAnywhere('audit.view'));
const showPlatform = computed(() => auth.user?.userType === 'PLATFORM');
const hasNav = computed(() => auth.memberships.length > 0 || showPlatform.value);

const roleSummary = computed(() => {
  const codes = [...new Set(auth.activeOrgMemberships.map((m) => t(m.role.name)))];
  return codes.join(', ');
});

const orgOptions = computed(() => auth.organizations.map((org) => ({ value: org.id, label: org.name })));
const instituteOptions = computed(() =>
  auth.institutes.map((inst) => ({ value: inst.id, label: inst.official_name })),
);

async function onOrgChange(value: number | null): Promise<void> {
  const orgId = value;
  if (!orgId || orgId === auth.activeOrgId) return;
  await auth.selectOrganization(orgId);
  if (route.name === 'organization' && !auth.canOrg('org.view')) {
    void router.replace({ name: 'institutes' });
  } else if (route.name === 'staff' && !auth.canAnywhere('members.view')) {
    void router.replace({ name: 'institutes' });
  } else if ((route.name === 'shifts' || route.name === 'trade-units' || route.name === 'seat-matrix') && !auth.canAnywhere('setup.view')) {
    void router.replace({ name: 'institutes' });
  } else if (route.meta.permission && !auth.canAnywhere(route.meta.permission as never)) {
    void router.replace({ name: 'institutes' });
  }
}

function onInstituteChange(value: number | null): void {
  auth.selectInstitute(value ?? null);
}

async function onLogout(): Promise<void> {
  await auth.logout();
  await router.push({ name: 'login' });
}
</script>

<template>
  <div class="flex flex-column min-h-screen">
    <header class="sticky top-0 z-5 no-print">
      <Toolbar>
        <template #start>
          <div class="flex flex-wrap align-items-center gap-2">
            <RouterLink to="/institutes" class="flex align-items-center gap-2 no-underline">
              <Tag value="ITI" />
              <span class="font-bold text-lg">SaaS ERP</span>
            </RouterLink>

            <nav v-if="hasNav" class="flex flex-wrap align-items-center gap-1" :aria-label="t('Main navigation')">
              <Button
                v-if="showPlatform"
                as="router-link"
                :to="{ name: 'platform-organizations' }"
                variant="text"
                size="small"
                :label="t('All organizations')"
              />
              <Button v-if="showPlatform" as="router-link" :to="{ name: 'platform-invoices' }" variant="text" size="small" :label="t('Invoices')" />
              <Button
                v-if="showPlatform"
                as="router-link"
                :to="{ name: 'platform-masters' }"
                variant="text"
                size="small"
                :label="t('Masters')"
              />
              <Button v-if="auth.memberships.length > 0" as="router-link" :to="{ name: 'dashboard' }" variant="text" size="small" :label="t('Dashboard')" />
              <Button
                v-if="auth.memberships.length > 0"
                as="router-link"
                :to="{ name: 'institutes' }"
                variant="text"
                size="small"
                :label="t('Institutes')"
              />
              <Button
                v-if="showOrganization"
                as="router-link"
                :to="{ name: 'organization' }"
                variant="text"
                size="small"
                :label="t('Organization')"
              />
              <Button
                v-if="showStaff"
                as="router-link"
                :to="{ name: 'staff' }"
                variant="text"
                size="small"
                :label="t('Staff')"
              />
              <Button
                v-if="showRoles"
                as="router-link"
                :to="{ name: 'roles' }"
                variant="text"
                size="small"
                :label="t('Roles')"
              />
              <template v-if="showSetup">
                <Button as="router-link" :to="{ name: 'shifts' }" variant="text" size="small" :label="t('Shifts')" />
                <Button
                  as="router-link"
                  :to="{ name: 'trade-units' }"
                  variant="text"
                  size="small"
                  :label="t('Trade units (ITSU)')"
                />
                <Button
                  as="router-link"
                  :to="{ name: 'seat-matrix' }"
                  variant="text"
                  size="small"
                  :label="t('Seat matrix')"
                />
                <Button as="router-link" :to="{ name: 'messages' }" variant="text" size="small" :label="t('Messages')" />
              </template>
              <template v-if="showAdmission">
                <Button as="router-link" :to="{ name: 'students' }" variant="text" size="small" :label="t('Students')" />
                <Button as="router-link" :to="{ name: 'batches' }" variant="text" size="small" :label="t('Batches')" />
                <Button as="router-link" :to="{ name: 'admissions' }" variant="text" size="small" :label="t('Admissions')" />
                <Button as="router-link" :to="{ name: 'enrollments' }" variant="text" size="small" :label="t('Enrollments')" />
              </template>
              <Button v-if="showTraining" as="router-link" :to="{ name: 'attendance' }" variant="text" size="small" :label="t('Attendance')" />
              <Button v-if="showTraining" as="router-link" :to="{ name: 'assessment' }" variant="text" size="small" :label="t('Formative marks')" />
              <Button v-if="showExam" as="router-link" :to="{ name: 'exams' }" variant="text" size="small" :label="t('Exam eligibility')" />
              <Button v-if="showExam" as="router-link" :to="{ name: 'results' }" variant="text" size="small" :label="t('Results and certificates')" />
              <Button v-if="showCompliance" as="router-link" :to="{ name: 'compliance' }" variant="text" size="small" :label="t('Compliance')" />
              <template v-if="showFees">
                <Button as="router-link" :to="{ name: 'fee-setup' }" variant="text" size="small" :label="t('Fee setup')" />
                <Button as="router-link" :to="{ name: 'fee-accounts' }" variant="text" size="small" :label="t('Fee accounts')" />
                <Button as="router-link" :to="{ name: 'fee-collection' }" variant="text" size="small" :label="t('Fee collection')" />
                <Button as="router-link" :to="{ name: 'fee-approvals' }" variant="text" size="small" :label="t('Fee approvals')" />
              </template>
              <Button v-if="showReports" as="router-link" :to="{ name: 'fee-reports' }" variant="text" size="small" :label="t('Fee reports')" />
              <Button v-if="showAudit" as="router-link" :to="{ name: 'audit-log' }" variant="text" size="small" :label="t('Audit log')" />
            </nav>
          </div>
        </template>

        <template #end>
          <div class="flex flex-wrap align-items-center gap-3">
            <div v-if="auth.organizations.length > 0" class="flex flex-column gap-1">
              <label for="header-org" class="text-sm">{{ t('Organization') }}</label>
              <Select
                input-id="header-org"
                :model-value="auth.activeOrgId"
                :options="orgOptions"
                option-label="label"
                option-value="value"
                :disabled="auth.organizations.length < 2"
                @update:model-value="onOrgChange"
              />
            </div>

            <div v-if="auth.institutes.length > 0" class="flex flex-column gap-1">
              <label for="header-institute" class="text-sm">{{ t('Institute') }}</label>
              <Select
                input-id="header-institute"
                :model-value="auth.activeInstituteId"
                :options="instituteOptions"
                option-label="label"
                option-value="value"
                :placeholder="t('Select institute')"
                @update:model-value="onInstituteChange"
              />
            </div>

            <div class="flex flex-column text-sm">
              <RouterLink :to="{ name: 'account' }" class="font-semibold" :title="t('My account')">{{ auth.user?.name }}</RouterLink>
              <span v-if="roleSummary" class="text-sm">{{ roleSummary }}</span>
            </div>

            <LanguageToggle />
            <Button size="small" severity="secondary" :label="t('Log out')" @click="onLogout" />
          </div>
        </template>
      </Toolbar>
    </header>

    <StepUpDialog />

    <main class="w-full px-3 py-4 md:px-5">
      <Card v-if="auth.memberships.length === 0 && !showPlatform && route.name !== 'account'">
        <template #content>
          <div class="flex flex-column gap-3 align-items-start">
            <h1 class="m-0">{{ t('No organization access') }}</h1>
            <p class="m-0">
              {{ t('Your account is not an active member of any organization yet. Ask your organization administrator for an invitation, or contact support.') }}
            </p>
            <Button :label="t('Log out')" @click="onLogout" />
          </div>
        </template>
      </Card>

      <div v-else class="flex flex-column gap-3">
        <Message v-if="auth.readOnly" severity="warn" :closable="false" role="status" data-testid="read-only-banner">
          <span class="font-semibold">
            {{ t('This organization is {status}. Data is read-only; changes are not allowed.', { status: t(auth.activeOrganization?.status ?? '') }) }}
          </span>
        </Message>
        <RouterView />
      </div>
    </main>
  </div>
</template>

<style>
@media print {
  /* Twice, to win over the utility classes, which are !important too. */
  .no-print.no-print {
    display: none !important;
  }
}
</style>
