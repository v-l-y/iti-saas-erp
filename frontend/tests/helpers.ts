import { createPinia, setActivePinia } from 'pinia';
import { createMemoryHistory, createRouter } from 'vue-router';
import { defineComponent, nextTick } from 'vue';
import type { VueWrapper } from '@vue/test-utils';
import Select from 'primevue/select';
import { vi } from 'vitest';
import { clearToken } from '../src/auth/token';
import { useAuthStore } from '../src/stores/auth';
import type { Membership } from '../src/api/types';
import { ROLE_PERMISSIONS } from '../src/auth/permissions';

export function mockResponse(status: number, body?: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  } as Response;
}

const Stub = defineComponent({ template: '<div />' });

export async function createTestContext(
  initialRoute = '/',
  configure?: (auth: ReturnType<typeof useAuthStore>) => void,
) {
  clearToken();
  sessionStorage.clear();
  localStorage.clear();
  const pinia = createPinia();
  setActivePinia(pinia);
  const auth = useAuthStore();
  configure?.(auth);

  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/login', name: 'login', component: Stub },
      { path: '/accept-invitation', name: 'accept-invitation', component: Stub },
      { path: '/forgot-password', name: 'forgot-password', component: Stub },
      { path: '/reset-password', name: 'reset-password', component: Stub },
      { path: '/institutes', name: 'institutes', component: Stub },
      { path: '/institutes/new', name: 'institute-new', component: Stub },
      { path: '/institutes/:id/edit', name: 'institute-edit', component: Stub },
      { path: '/organization', name: 'organization', component: Stub },
      { path: '/staff', name: 'staff', component: Stub },
      { path: '/fee-collection/:paymentId/receipt', name: 'fee-receipt', component: Stub },
      { path: '/shifts', name: 'shifts', component: Stub },
      { path: '/trade-units', name: 'trade-units', component: Stub },
      { path: '/seat-matrix', name: 'seat-matrix', component: Stub },
      { path: '/roles', name: 'roles', component: Stub },
      { path: '/staff/:membershipId/permissions', name: 'member-permissions', component: Stub },
      { path: '/platform/organizations', name: 'platform-organizations', component: Stub },
      { path: '/platform/organizations/new', name: 'platform-organization-new', component: Stub },
      { path: '/platform/masters', name: 'platform-masters', component: Stub },
    ],
  });
  await router.push(initialRoute);
  await router.isReady();
  return { pinia, auth, router };
}

/** Find the PrimeVue Select that contains the element matched by the selector. */
function findSelect(wrapper: VueWrapper, selector: string) {
  const target = wrapper.find(selector).element;
  const select = wrapper.findAllComponents(Select).find((c) => c.element === target || c.element.contains(target));
  if (!select) throw new Error(`No PrimeVue Select found for ${selector}`);
  return select;
}

/** Choose a value in a PrimeVue Select (it has no native <select> to setValue on). */
export async function chooseSelect(wrapper: VueWrapper, selector: string, value: unknown): Promise<void> {
  findSelect(wrapper, selector).vm.$emit('update:modelValue', value);
  await nextTick();
}

/** Read the current value of a PrimeVue Select. */
export function selectValue(wrapper: VueWrapper, selector: string): unknown {
  return findSelect(wrapper, selector).props('modelValue');
}

/** Whether a PrimeVue Select is disabled. */
export function selectDisabled(wrapper: VueWrapper, selector: string): boolean {
  return Boolean(findSelect(wrapper, selector).props('disabled'));
}

/** The options offered by a PrimeVue Select. */
export function selectOptions(wrapper: VueWrapper, selector: string): { value: unknown; label: string }[] {
  return (findSelect(wrapper, selector).props('options') ?? []) as { value: unknown; label: string }[];
}

export function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => handler(String(input), init));
  vi.stubGlobal('fetch', mock);
  return mock;
}

/** A membership as /auth/me returns it; permissions default to the built-in matrix for the role. */
export function membership(overrides: Partial<Membership> & Pick<Membership, 'membershipId' | 'role'>): Membership {
  return {
    organization: { id: 1, name: 'Shiksha Society', status: 'ACTIVE' },
    institute: null,
    permissions: [...(ROLE_PERMISSIONS[overrides.role.code] ?? [])],
    ...overrides,
  };
}
