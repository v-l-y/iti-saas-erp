import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import ForgotPasswordView from '../src/views/ForgotPasswordView.vue';
import ResetPasswordView from '../src/views/ResetPasswordView.vue';
import { createTestContext, mockResponse, stubFetch } from './helpers';

afterEach(() => vi.unstubAllGlobals());

describe('password reset', () => {
  it('asks for a link', async () => {
    const { pinia, router } = await createTestContext('/forgot-password');
    const fetchMock = stubFetch((url, init) => {
      expect([url, JSON.parse(String(init?.body))]).toEqual(['/api/auth/password/forgot', { login: 'a@example.in' }]);
      return mockResponse(202, { ok: true });
    });
    const wrapper = mount(ForgotPasswordView, { global: { plugins: [pinia, router] } });
    await wrapper.find('form').trigger('submit');
    expect(fetchMock).not.toHaveBeenCalled();
    await wrapper.find('#forgot-login').setValue(' a@example.in ');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(wrapper.find('[data-testid="reset-sent"]').exists()).toBe(true);
  });

  it('sets the password and takes the token out of the address', async () => {
    const { pinia, router } = await createTestContext('/reset-password?token=tok-12345678901234567890');
    const sent: unknown[] = [];
    stubFetch((_url, init) => {
      sent.push(JSON.parse(String(init?.body)));
      return mockResponse(200, { ok: true });
    });
    const wrapper = mount(ResetPasswordView, { global: { plugins: [pinia, router] } });
    await flushPromises();
    expect(router.currentRoute.value.fullPath).toBe('/reset-password');
    await wrapper.find('#reset-password').setValue('Strong-pass-2027');
    await wrapper.find('#reset-repeat').setValue('Strong-pass-2028');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(sent).toEqual([]);
    await wrapper.find('#reset-repeat').setValue('Strong-pass-2027');
    await wrapper.find('form').trigger('submit');
    await flushPromises();
    expect(sent).toEqual([{ token: 'tok-12345678901234567890', password: 'Strong-pass-2027' }]);
    expect(wrapper.find('[data-testid="reset-done"]').exists()).toBe(true);
  });
});
