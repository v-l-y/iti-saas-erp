/** Whether every word of the search text is in one of the values, in any order and any case. */
export function matches(search: string, ...values: (string | null | undefined)[]): boolean {
  const text = values.join(' ').toLowerCase();
  return search.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}
