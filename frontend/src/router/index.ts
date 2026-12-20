import { createRouter, createWebHistory } from 'vue-router';
import { safeRedirect } from '../auth/redirect';
import { getToken } from '../auth/token';
import { useAuthStore } from '../stores/auth';
import AppLayout from '../components/AppLayout.vue';
import AcceptInvitationView from '../views/AcceptInvitationView.vue';
import InstituteFormView from '../views/InstituteFormView.vue';
import InstitutesView from '../views/InstitutesView.vue';
import LoginView from '../views/LoginView.vue';
import MemberPermissionsView from '../views/MemberPermissionsView.vue';
import OrganizationView from '../views/OrganizationView.vue';
import PlatformOrganizationNewView from '../views/PlatformOrganizationNewView.vue';
import PlatformMastersView from '../views/PlatformMastersView.vue';
import PlatformOrganizationsView from '../views/PlatformOrganizationsView.vue';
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
      path: '/',
      component: AppLayout,
      children: [
        { path: '', redirect: '/institutes' },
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
