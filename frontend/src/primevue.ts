import { definePreset } from '@primeuix/themes';
import Aura from '@primeuix/themes/aura';

/** Aura theme preset with the ERP brand colour (#0f4c5c) as the primary palette. */
export const appPreset = definePreset(Aura, {
  semantic: {
    primary: {
      50: '#e3f0f3',
      100: '#c8e1e7',
      200: '#9cc8d2',
      300: '#6fadb9',
      400: '#3f8797',
      500: '#0f4c5c',
      600: '#0c3f4c',
      700: '#0a3642',
      800: '#082c36',
      900: '#06222a',
      950: '#04181e',
    },
  },
});

export const primeVueOptions = {
  theme: {
    preset: appPreset,
    options: { darkModeSelector: '.app-dark' },
  },
  ripple: false,
};
