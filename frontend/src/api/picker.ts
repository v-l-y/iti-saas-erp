/**
 * Lists sent by the API are capped, so a picker must also ask the server while the user types.
 * Returns a handler for the `filter` event of a Select; `search` should add its rows with mergeById.
 */
export function searchWhileTyping(search: (q: string) => Promise<void>): (event: { value?: string }) => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (event) => {
    clearTimeout(timer);
    const q = (event.value ?? '').trim();
    // A failed search only leaves the list as it was.
    if (q.length >= 2) timer = setTimeout(() => void search(q).catch(() => undefined), 300);
  };
}

export function mergeById<T extends { id: number }>(current: T[], found: T[]): T[] {
  const known = new Set(current.map((row) => row.id));
  return [...current, ...found.filter((row) => !known.has(row.id))];
}
