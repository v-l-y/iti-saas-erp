import { describe, expect, it } from 'vitest';
import { safeRedirect } from '../src/auth/redirect';

describe('safeRedirect', () => {
  it('keeps in-app paths', () => {
    expect(safeRedirect('/staff?x=1')).toBe('/staff?x=1');
  });
  it('rejects other hosts and non-strings', () => {
    expect(safeRedirect('//evil.example')).toBe('/institutes');
    expect(safeRedirect('/\\evil.example')).toBe('/institutes');
    expect(safeRedirect('https://evil.example')).toBe('/institutes');
    expect(safeRedirect(['/a'])).toBe('/institutes');
  });
});
