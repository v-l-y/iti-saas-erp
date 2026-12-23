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
