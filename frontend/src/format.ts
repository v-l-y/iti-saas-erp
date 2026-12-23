const IST_OFFSET_MS = 330 * 60_000;

/** Today in India (YYYY-MM-DD), whatever the clock zone of this computer is. */
export function indianToday(): string {
  return new Date(Date.now() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** YYYY-MM-DD. The API sends plain dates as they are and timestamps in UTC; those are shown as the Indian date. */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const at = value.length > 10 ? new Date(value).getTime() : NaN;
  return Number.isNaN(at) ? value.slice(0, 10) : new Date(at + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** YYYY-MM-DD HH:MM in India, of a UTC timestamp from the API. */
export function formatDateTime(value: string | null | undefined): string {
  const at = value ? new Date(value).getTime() : NaN;
  return Number.isNaN(at) ? '—' : new Date(at + IST_OFFSET_MS).toISOString().slice(0, 16).replace('T', ' ');
}

/** STUDENT_UPDATED -> Student updated: the English key of a code that comes from the API. */
export function codeLabel(code: string): string {
  const text = code.replaceAll('_', ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}
