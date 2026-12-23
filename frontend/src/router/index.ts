import { createRouter, createWebHistory } from 'vue-router';
import { safeRedirect } from '../auth/redirect';
import { getToken } from '../auth/token';
import type { Permission } from '../auth/permissions';
import { useAuthStore } from '../stores/auth';
import AppLayout from '../components/AppLayout.vue';
import AccountView from '../views/AccountView.vue';
import AcceptInvitationView from '../views/AcceptInvitationView.vue';
import AdmissionsView from '../views/AdmissionsView.vue';
import AssessmentView from '../views/AssessmentView.vue';
import AttendanceView from '../views/AttendanceView.vue';
import AuditLogView from '../views/AuditLogView.vue';
import BatchesView from '../views/BatchesView.vue';
import ComplianceView from '../views/ComplianceView.vue';
import DashboardView from '../views/DashboardView.vue';
import EnrollmentsView from '../views/EnrollmentsView.vue';
import ExamsView from '../views/ExamsView.vue';
import FeeAccountsView from '../views/FeeAccountsView.vue';
import FeeApprovalsView from '../views/FeeApprovalsView.vue';
import FeeCollectionView from '../views/FeeCollectionView.vue';
import FeeReceiptView from '../views/FeeReceiptView.vue';
import FeeReportsView from '../views/FeeReportsView.vue';
import ForgotPasswordView from '../views/ForgotPasswordView.vue';
import ResetPasswordView from '../views/ResetPasswordView.vue';
import FeeSetupView from '../views/FeeSetupView.vue';
import StudentsView from '../views/StudentsView.vue';
import InstituteFormView from '../views/InstituteFormView.vue';
import InvoicesView from '../views/InvoicesView.vue';
import InvoiceView from '../views/InvoiceView.vue';
import InstitutesView from '../views/InstitutesView.vue';
import LoginView from '../views/LoginView.vue';
import MemberPermissionsView from '../views/MemberPermissionsView.vue';
import NotificationsView from '../views/NotificationsView.vue';
import OrganizationView from '../views/OrganizationView.vue';
import PlatformOrganizationNewView from '../views/PlatformOrganizationNewView.vue';
import PlatformMastersView from '../views/PlatformMastersView.vue';
import PlatformOrganizationsView from '../views/PlatformOrganizationsView.vue';
import ResultsView from '../views/ResultsView.vue';
import RolesView from '../views/RolesView.vue';
import SeatMatrixView from '../views/SeatMatrixView.vue';
import ShiftsView from '../views/ShiftsView.vue';
import StaffView from '../views/StaffView.vue';
import TradeUnitsView from '../views/TradeUnitsView.vue';

export const router = createRouter({
  history: createWebHistory(),
  scrollBehavior: () => ({ top: 0 }),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: LoginView,
      meta: { public: true, title: 'Sign in' },
    },
    {
      path: '/accept-invitation',
      name: 'accept-invitation',
      component: AcceptInvitationView,
      meta: { public: true, title: 'Accept invitation' },
    },
    {
      path: '/forgot-password',
      name: 'forgot-password',
      component: ForgotPasswordView,
      meta: { public: true, title: 'Forgot password' },
    },
    {
      path: '/reset-password',
      name: 'reset-password',
      component: ResetPasswordView,
      meta: { public: true, title: 'Set a new password' },
    },
    {
      path: '/',
      component: AppLayout,
      children: [
        { path: '', redirect: '/institutes' },
        {
          path: 'dashboard',
          name: 'dashboard',
          component: DashboardView,
          meta: { title: 'Dashboard' },
        },
        {
          path: 'account',
          name: 'account',
          component: AccountView,
          meta: { title: 'My account' },
        },
        {
          path: 'messages',
          name: 'messages',
          component: NotificationsView,
          meta: { title: 'Messages', permission: 'setup.view' },
        },
        {
          path: 'organization',
          name: 'organization',
          component: OrganizationView,
          meta: { title: 'Organization profile' },
        },
        {
          path: 'institutes',
          name: 'institutes',
          component: InstitutesView,
          meta: { title: 'Institutes' },
        },
        {
          path: 'institutes/new',
          name: 'institute-new',
          component: InstituteFormView,
          meta: { title: 'Add institute' },
        },
        {
          path: 'institutes/:id/edit',
          name: 'institute-edit',
          component: InstituteFormView,
          meta: { title: 'Edit institute' },
        },
        {
          path: 'staff',
          name: 'staff',
          component: StaffView,
          meta: { title: 'Staff' },
        },
        {
          path: 'staff/:membershipId/permissions',
          name: 'member-permissions',
          component: MemberPermissionsView,
          meta: { title: 'Permissions' },
        },
        {
          path: 'roles',
          name: 'roles',
          component: RolesView,
          meta: { title: 'Roles' },
        },
        {
          path: 'shifts',
          name: 'shifts',
          component: ShiftsView,
          meta: { title: 'Shifts' },
        },
        {
          path: 'trade-units',
          name: 'trade-units',
          component: TradeUnitsView,
          meta: { title: 'Trade units (ITSU)' },
        },
        {
          path: 'seat-matrix',
          name: 'seat-matrix',
          component: SeatMatrixView,
          meta: { title: 'Seat matrix' },
        },
        {
          path: 'students',
          name: 'students',
          component: StudentsView,
          meta: { title: 'Students', permission: 'admission.view' },
        },
        {
          path: 'batches',
          name: 'batches',
          component: BatchesView,
          meta: { title: 'Batches', permission: 'admission.view' },
        },
        {
          path: 'admissions',
          name: 'admissions',
          component: AdmissionsView,
          meta: { title: 'Admissions', permission: 'admission.view' },
        },
        {
          path: 'enrollments',
          name: 'enrollments',
          component: EnrollmentsView,
          meta: { title: 'Enrollments', permission: 'admission.view' },
        },
        {
          path: 'attendance',
          name: 'attendance',
          component: AttendanceView,
          meta: { title: 'Attendance', permission: 'training.view' },
        },
        {
          path: 'assessment',
          name: 'assessment',
          component: AssessmentView,
          meta: { title: 'Formative marks', permission: 'training.view' },
        },
        {
          path: 'exams',
          name: 'exams',
          component: ExamsView,
          meta: { title: 'Exam eligibility', permission: 'exam.view' },
        },
        {
          path: 'results',
          name: 'results',
          component: ResultsView,
          meta: { title: 'Results and certificates', permission: 'exam.view' },
        },
        {
          path: 'compliance',
          name: 'compliance',
          component: ComplianceView,
          meta: { title: 'Compliance', permission: 'compliance.view' },
        },
        {
          path: 'fee-setup',
          name: 'fee-setup',
          component: FeeSetupView,
          meta: { title: 'Fee setup', permission: 'fees.view' },
        },
        {
          path: 'fee-accounts',
          name: 'fee-accounts',
          component: FeeAccountsView,
          meta: { title: 'Fee accounts', permission: 'fees.view' },
        },
        {
          path: 'fee-collection',
          name: 'fee-collection',
          component: FeeCollectionView,
          meta: { title: 'Fee collection', permission: 'fees.view' },
        },
        {
          path: 'fee-collection/:paymentId/receipt',
          name: 'fee-receipt',
          component: FeeReceiptView,
          meta: { title: 'Fee receipt', permission: 'fees.view' },
        },
        {
          path: 'fee-approvals',
          name: 'fee-approvals',
          component: FeeApprovalsView,
          meta: { title: 'Fee approvals', permission: 'fees.view' },
        },
        {
          path: 'fee-reports',
          name: 'fee-reports',
          component: FeeReportsView,
          meta: { title: 'Fee reports', permission: 'reports.view' },
        },
        {
          path: 'audit-log',
          name: 'audit-log',
          component: AuditLogView,
          meta: { title: 'Audit log', permission: 'audit.view' },
        },
        {
          path: 'organization/invoices/:invoiceId',
          name: 'organization-invoice',
          component: InvoiceView,
          meta: { title: 'Invoice' },
        },
        {
          path: 'platform/invoices',
          name: 'platform-invoices',
          component: InvoicesView,
          meta: { title: 'Invoices', platform: true },
        },
        {
          path: 'platform/invoices/:invoiceId',
          name: 'platform-invoice',
          component: InvoiceView,
          meta: { title: 'Invoice', platform: true },
        },
        {
          path: 'platform/organizations',
          name: 'platform-organizations',
          component: PlatformOrganizationsView,
          meta: { title: 'All organizations', platform: true },
        },
        {
          path: 'platform/masters',
          name: 'platform-masters',
          component: PlatformMastersView,
          meta: { title: 'Platform masters', platform: true },
        },
        {
          path: 'platform/organizations/new',
          name: 'platform-organization-new',
          component: PlatformOrganizationNewView,
          meta: { title: 'New organization', platform: true },
        },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/institutes' },
  ],
});

router.beforeEach(async (to) => {
  const auth = useAuthStore();

  if (to.meta.public) {
    if (to.name === 'login' && getToken() && !auth.initialized) {
      try {
        await auth.restore();
      } catch {
        // The stored session is no longer valid; stay on the login page.
      }
    }
    if (to.name === 'login' && auth.isAuthenticated) {
      return safeRedirect(to.query.redirect);
    }
    return true;
  }

  if (!getToken()) {
    return { name: 'login', query: { redirect: to.fullPath } };
  }
  if (!auth.initialized) {
    try {
      await auth.restore();
    } catch {
      return { name: 'login', query: { redirect: to.fullPath } };
    }
  }
  if (!auth.isAuthenticated) {
    return { name: 'login', query: { redirect: to.fullPath } };
  }
  const platform = auth.user?.userType === 'PLATFORM';
  if (to.meta.platform && !platform) {
    return { name: 'institutes' };
  }
  if (typeof to.meta.permission === 'string' && !auth.canAnywhere(to.meta.permission as Permission)) {
    return { name: 'institutes' };
  }
  // A platform administrator usually belongs to no organization; send them to the customer list.
  if (to.name === 'institutes' && platform && auth.memberships.length === 0) {
    return { name: 'platform-organizations' };
  }
  return true;
});

router.afterEach((to) => {
  const title = to.meta.title ? `${to.meta.title} · ITI SaaS ERP` : 'ITI SaaS ERP';
  document.title = title;
});
