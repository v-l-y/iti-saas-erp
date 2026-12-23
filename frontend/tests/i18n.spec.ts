import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CODE_MESSAGES, CONSTRAINT_MESSAGES, KEY_MESSAGES } from '../src/api/errors';
import { codeLabel } from '../src/format';
import { missingHindi, setLocale, t } from '../src/i18n';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(vue|ts)$/.test(f) ? [p] : [];
  });
}

/** Every t('…') literal in the app source. */
export function usedKeys(): string[] {
  const keys: string[] = [];
  for (const file of files(join(import.meta.dirname, '..', 'src'))) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)) keys.push(m[1]!.replace(/\\'/g, "'"));
  }
  return keys;
}

describe('Hindi translation', () => {
  it('has a Hindi entry for every UI string and error message', () => {
    // Values the screens pass through t() from data: built-in role names, permission modules, statuses.
    const dynamic = ['Organization administrator', 'Organization viewer', 'Principal', 'Accountant', 'Office clerk', 'Instructor',
      'org', 'institute', 'members', 'setup', 'admission', 'fees', 'training', 'exam', 'compliance', 'reports', 'audit',
      'ENGINEERING', 'NON_ENGINEERING', 'TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED', 'INACTIVE', 'REVOKED', 'DE_AFFILIATED',
      'TRIALING', 'PAST_DUE', 'EXPIRED', 'INVITED', 'MONTHLY', 'QUARTERLY', 'YEARLY', 'PLANNED', 'COMPLETED'];
    const keys = [...usedKeys(), ...dynamic, ...Object.values(CODE_MESSAGES), ...Object.values(CONSTRAINT_MESSAGES), ...Object.values(KEY_MESSAGES)];
    expect(missingHindi(keys)).toEqual([]);
  });

  it('has a Hindi entry for every fixed message of the API', () => {
    const messages = files(join(import.meta.dirname, '..', '..', 'backend', 'src')).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/AppError\(\d+, '[A-Z_]+',\s*'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]!.replace(/\\'/g, "'")));
    expect(messages.length).toBeGreaterThan(200);
    expect(missingHindi(messages)).toEqual([]);
  });

  it('has a Hindi entry for every action and record of the audit log', () => {
    const source = files(join(import.meta.dirname, '..', '..', 'backend', 'src')).map((file) => readFileSync(file, 'utf8')).join('\n');
    const codes = [...source.matchAll(/(?:action: |action: [^,`']+\? '[A-Z_]+' : )'([A-Z_]+)'|entityType: '([a-z_]+)'/g)].map((m) => m[1] ?? m[2]!);
    expect(codes.length).toBeGreaterThan(200);
    expect(missingHindi(codes.map(codeLabel))).toEqual([]);
  });

  it('switches language and fills placeholders', () => {
    setLocale('hi');
    expect(t('Sign in')).not.toBe('Sign in');
    expect(t('Unit {n}', { n: 3 })).toContain('3');
    setLocale('en');
    expect(t('Unit {n}', { n: 3 })).toBe('Unit 3');
  });
});
