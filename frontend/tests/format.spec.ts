import { describe, expect, it } from 'vitest';
import { formatDate } from '../src/format';

describe('formatDate', () => {
  it('shows a timestamp on its Indian date and leaves plain dates alone', () => {
    expect(formatDate('2026-12-22T19:00:00.000Z')).toBe('2026-12-23');
    expect(formatDate('2026-12-22T18:00:00.000Z')).toBe('2026-12-22');
    expect(formatDate('2026-12-22')).toBe('2026-12-22');
    expect(formatDate(null)).toBe('—');
  });
});
