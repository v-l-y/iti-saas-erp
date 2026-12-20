import { describe, expect, it } from 'vitest';
import { ApiError, describeError } from '../src/api/errors';

describe('describeError', () => {
  it('maps the third-shift DB constraint to a plain message and shows the code and constraint', () => {
    const error = new ApiError(422, 'RULE_VIOLATION', 'The data breaks a business rule', {
      constraint: 'chk_tu_third_shift_dst',
    });
    const described = describeError(error);
    expect(described.message).toBe('Third shift is allowed only in DST mode');
    expect(described.technical).toContain('RULE_VIOLATION');
    expect(described.technical).toContain('(HTTP 422)');
    expect(described.technical).toContain('constraint: chk_tu_third_shift_dst');
  });

  it('maps a district/state mismatch constraint to a plain message', () => {
    const error = new ApiError(422, 'INVALID_REFERENCE', 'A referenced record does not exist', {
      constraint: 'fk_inst_district',
    });
    const described = describeError(error);
    expect(described.message).toBe('The district does not belong to the selected state');
    expect(described.technical).toContain('constraint: fk_inst_district');
  });

  it('maps trade-unit check constraints to plain messages', () => {
    const cases: [string, string][] = [
      ['chk_tu_unit', 'Unit number must be between 1 and 40'],
      ['chk_tu_seats', 'Sanctioned seats must be between 1 and 60'],
      ['chk_tu_dates', 'Affiliation end date cannot be before the start date'],
    ];
    for (const [constraint, expected] of cases) {
      const described = describeError(
        new ApiError(422, 'RULE_VIOLATION', 'The data breaks a business rule', { constraint }),
      );
      expect(described.message).toBe(expected);
      expect(described.technical).toContain(`constraint: ${constraint}`);
    }
  });

  it('maps duplicate key errors to plain messages using details.key', () => {
    const described = describeError(
      new ApiError(409, 'DUPLICATE', 'A record with these details already exists', { key: 'uq_shift_code' }),
    );
    expect(described.message).toBe('A shift with this code already exists in this institute');
    expect(described.technical).toContain('DUPLICATE');
    expect(described.technical).toContain('key: uq_shift_code');
  });

  it('formats validation details with field paths', () => {
    const described = describeError(
      new ApiError(422, 'VALIDATION', 'Invalid input', [
        { path: 'pin_code', message: 'PIN code must be 6 digits' },
        { path: 'state_id', message: 'Too small: expected number to be >0' },
      ]),
    );
    expect(described.message).toContain('pin_code: PIN code must be 6 digits');
    expect(described.message).toContain('state_id: Too small: expected number to be >0');
    expect(described.technical).toBe('VALIDATION (HTTP 422)');
  });

  it('uses the server message for API rule codes', () => {
    const cases: [number, string, string][] = [
      [422, 'SHIFT_NOT_ALLOWED', 'SIDH shifts 6, 7, 8 are only for 6-month trades (session II)'],
      [422, 'THIRD_SHIFT_DST_ONLY', 'A third-shift unit is allowed only in DST mode'],
      [422, 'UNIT_DE_AFFILIATED', 'A de-affiliated unit cannot be reactivated; record a new affiliation instead'],
      [403, 'PLAN_LIMIT', 'Your plan allows 3 institutes'],
      [409, 'LAST_ADMIN', 'The organization must keep at least one active administrator'],
      [422, 'ROLE_SCOPE', 'ORG_ADMIN is an organization-wide role; do not give an institute'],
      [422, 'WEAK_PASSWORD', 'Password must be at least 10 characters'],
      [422, 'INVALID_TIME', 'Shift must end after it starts'],
    ];
    for (const [status, code, message] of cases) {
      const described = describeError(new ApiError(status, code, message));
      expect(described.message).toBe(message);
      expect(described.technical).toContain(code);
    }
  });

  it('falls back to a code message when the server message is empty', () => {
    const described = describeError(new ApiError(403, 'ORGANIZATION_READ_ONLY', ''));
    expect(described.message).toBe('This organization is suspended or cancelled; changes are not allowed');
  });

  it('handles non-API errors and network errors', () => {
    expect(describeError(new Error('Boom')).message).toBe('Boom');
    const network = new ApiError(0, 'NETWORK_ERROR', '');
    expect(describeError(network).message).toContain('Could not reach the server');
    expect(describeError(network).technical).toBe('NETWORK_ERROR');
  });
});
