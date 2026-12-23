import type { Directive } from 'vue';

/**
 * v-reveal: a form or a detail card opens away from the list or button that opened it, so bring it into view. With a
 * value (v-reveal="selected.id") it comes into view again when the value changes.
 */
export const vReveal: Directive<HTMLElement, unknown> = {
  // jsdom, where the unit tests run, cannot scroll.
  mounted: (el) => el.scrollIntoView?.({ block: 'start' }),
  updated: (el, { value, oldValue }) => {
    if (value !== oldValue) el.scrollIntoView?.({ block: 'start' });
  },
};
