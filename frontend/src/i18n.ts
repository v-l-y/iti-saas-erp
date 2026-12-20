import { ref } from 'vue';
import { hi } from './locales/hi';

/**
 * UI language. Templates call t('English text'); the English text is the key, so a string without
 * a Hindi entry simply stays in English. Only UI labels are translated, never data from the API
 * (names of people, institutes, trades stay exactly as entered).
 */
export type Locale = 'en' | 'hi';

const STORAGE_KEY = 'iti-saas-erp.locale';

function initialLocale(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'hi' || saved === 'en') return saved;
  } catch {
    // Storage may be unavailable (tests, private mode).
  }
  return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('hi') ? 'hi' : 'en';
}

export const locale = ref<Locale>(initialLocale());

function applyDocumentLang(): void {
  if (typeof document !== 'undefined') document.documentElement.lang = locale.value;
}
applyDocumentLang();

export function setLocale(next: Locale): void {
  locale.value = next;
  applyDocumentLang();
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Ignore storage failures; the choice still applies to this page.
  }
}

export function toggleLocale(): void {
  setLocale(locale.value === 'en' ? 'hi' : 'en');
}

/** Translate a UI string. `{name}` placeholders are filled from params after translation. */
export function t(text: string, params?: Record<string, string | number>): string {
  let out = locale.value === 'hi' ? (hi[text] ?? text) : text;
  if (params) for (const [k, v] of Object.entries(params)) out = out.replaceAll(`{${k}}`, String(v));
  return out;
}

/** Strings that have no Hindi entry (used by the test that keeps the dictionary complete). */
export function missingHindi(keys: string[]): string[] {
  return [...new Set(keys)].filter((k) => !(k in hi));
}
