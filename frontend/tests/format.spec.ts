import { describe, expect, it } from 'vitest';
import { amountInWords, formatDate } from '../src/format';
import { matches } from '../src/search';

describe('formatDate', () => {
  it('shows a timestamp on its Indian date and leaves plain dates alone', () => {
    expect(formatDate('2026-12-22T19:00:00.000Z')).toBe('2026-12-23');
    expect(formatDate('2026-12-22T18:00:00.000Z')).toBe('2026-12-22');
    expect(formatDate('2026-12-22')).toBe('2026-12-22');
    expect(formatDate(null)).toBe('—');
  });
});

it('writes an amount the Indian way', () => {
  expect(amountInWords('12500.50')).toBe('Rupees Twelve Thousand Five Hundred and Fifty Paise Only');
  expect(amountInWords(1_025_019)).toBe('Rupees Ten Lakh Twenty Five Thousand Nineteen Only');
  expect(amountInWords('1000.00')).toBe('Rupees One Thousand Only');
});

it('finds a row by any words of its fields', () => {
  expect(matches('fitter asha', 'Asha Kumari', null, 'Fitter')).toBe(true);
  expect(matches('', 'Asha Kumari')).toBe(true);
  expect(matches('ravi', 'Asha Kumari', undefined)).toBe(false);
});
