const IST_OFFSET_MS = 330 * 60 * 1000;

/** The calendar date in India (YYYY-MM-DD) at a moment; the server and database run in UTC. */
export function indianDate(at: Date = new Date()): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}
