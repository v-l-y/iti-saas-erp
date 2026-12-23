import { sql } from 'kysely';

const IST_OFFSET_MS = 330 * 60 * 1000;

/** The calendar date in India (YYYY-MM-DD) at a moment; the server and database run in UTC. */
export function indianDate(at: Date = new Date()): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** SQL for the Indian calendar date of a UTC timestamp column, for date filters. */
export function indianDateOf(column: string) {
  return sql<string>`DATE(${sql.ref(column)} + INTERVAL 330 MINUTE)`;
}
