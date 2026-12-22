// Shared test setup (components import t() from src/i18n themselves).
// PrimeVue components need the plugin installed, like in main.ts.
import { config } from '@vue/test-utils';
import PrimeVue from 'primevue/config';
import { primeVueOptions } from '../src/primevue';

config.global.plugins.push([PrimeVue, primeVueOptions]);

// jsdom has no ResizeObserver; PrimeVue's TabList uses it for the active bar.
if (!('ResizeObserver' in globalThis)) {
  class ResizeObserverStub {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
}
