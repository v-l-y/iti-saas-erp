export interface ValidationIssue {
  path?: string;
  message?: string;
}

export interface ApiErrorDetails {
  constraint?: string | null;
  key?: string | null;
  [key: string]: unknown;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Database CHECK constraint names mapped to plain messages (see docs/API.md and the schema). */
export const CONSTRAINT_MESSAGES: Record<string, string> = {
  chk_tu_third_shift_dst: 'Third shift is allowed only in DST mode',
  chk_tu_unit: 'Unit number must be between 1 and 40',
  chk_tu_seats: 'Sanctioned seats must be between 1 and 60',
  chk_tu_dates: 'Affiliation end date cannot be before the start date',
  chk_tu_shift: 'SIDH shift number must be 1, 2, 3, 6, 7 or 8',
  fk_inst_district: 'The district does not belong to the selected state',
  fk_org_district: 'The district does not belong to the selected state',
  chk_org_district_state: 'Choose a state before choosing a district',
  chk_org_pin: 'PIN code must be 6 digits',
  chk_inst_pin: 'PIN code must be 6 digits',
  fk_tu_shift: 'The shift does not belong to this institute',
  fk_tu_trade: 'The selected trade does not exist',
  chk_invite_contact: 'Enter an email or a mobile number',
};

/** Unique key names mapped to plain messages (details.key). */
export const KEY_MESSAGES: Record<string, string> = {
  uq_shift_code: 'A shift with this code already exists in this institute',
  uq_institute_mis: 'An institute with this MIS code already exists',
  uq_trade_unit: 'This trade unit already exists for this trade, shift and unit number',
  uq_org_code: 'An organization with this code already exists',
  uq_membership: 'This person already has this role in this organization or institute',
  uq_user_email: 'A user with this email already exists',
  uq_user_mobile: 'A user with this mobile number already exists',
};

/** Error codes mapped to plain fallback messages when the server message is empty. */
export const CODE_MESSAGES: Record<string, string> = {
  UNAUTHORIZED: 'Your session has expired. Please sign in again.',
  INVALID_LOGIN: 'Wrong login or password',
  FORBIDDEN: 'You do not have permission for this action',
  ORGANIZATION_READ_ONLY: 'This organization is suspended or cancelled; changes are not allowed',
  NO_SUBSCRIPTION: 'This organization has no active subscription',
  PLAN_LIMIT: 'Your plan limit has been reached',
  USER_NOT_ACTIVE: 'This account cannot be used for this action',
  NOT_FOUND: 'The record was not found',
  INVITATION_INVALID: 'This invitation is invalid or has already been used',
  INVITATION_EXPIRED: 'This invitation has expired',
  INVITATION_SUPERSEDED: 'This access was revoked after the invitation was sent; ask for a new invitation',
  DUPLICATE: 'A record with these details already exists',
  IN_USE: 'The record is in use and cannot be removed',
  LAST_ADMIN: 'The organization must keep at least one active administrator',
  VALIDATION: 'Please check the input and try again',
  RULE_VIOLATION: 'The data breaks a business rule',
  INVALID_REFERENCE: 'A referenced record does not exist in this organization',
  TOO_LONG: 'A value is too long',
  INVALID_VALUE: 'A value is not valid for its field',
  THIRD_SHIFT_DST_ONLY: 'Third shift is allowed only in DST mode',
  UNIT_DE_AFFILIATED: 'A de-affiliated unit cannot be reactivated; record a new affiliation instead',
  ROLE_SCOPE: 'This role needs a different scope (organization-wide or one institute)',
  UNKNOWN_PLAN: 'Unknown plan',
  UNKNOWN_ROLE: 'Unknown role',
  UNKNOWN_TRADE: 'Unknown or inactive trade',
  SHIFT_NOT_ALLOWED: 'SIDH shifts 6, 7 and 8 are only for 6-month trades (session II)',
  INVALID_TIME: 'Shift must end after it starts',
  WEAK_PASSWORD: 'Password must be at least 10 characters and include a letter and a digit',
  NOTHING_TO_UPDATE: 'Nothing has changed',
  TOO_MANY_ATTEMPTS: 'Too many failed attempts. Try again later.',
  NETWORK_ERROR: 'Could not reach the server. Check your connection and try again.',
  CANNOT_GRANT: 'You cannot give a permission that you do not have yourself',
  ROLE_IN_USE: 'This role is given to staff or has pending invitations, so it cannot be deleted',
  ADMIN_OVERRIDE: 'Organization administrators have every permission; give another role instead',
  UNKNOWN_PERMISSION: 'Unknown permission',
  DUPLICATE_OVERRIDE: 'A permission is listed twice',
};

export interface DescribedError {
  message: string;
  /** API error code, if the error came from the API. */
  code: string | null;
  /** The machine-readable code and constraint/key, shown in small text so support can trace it. */
  technical: string | null;
}

export function describeError(error: unknown): DescribedError {
  if (!(error instanceof ApiError)) {
    const message = error instanceof Error && error.message ? error.message : 'Something went wrong';
    return { message, code: null, technical: null };
  }

  const details =
    error.details && typeof error.details === 'object' && !Array.isArray(error.details)
      ? (error.details as ApiErrorDetails)
      : undefined;
  const constraint = typeof details?.constraint === 'string' ? details.constraint : null;
  const key = typeof details?.key === 'string' ? details.key : null;

  let message = '';
  if (error.code === 'VALIDATION' && Array.isArray(error.details)) {
    const issues = error.details as ValidationIssue[];
    const parts = issues
      .map((issue) => {
        const text = issue.message?.trim() || 'is invalid';
        return issue.path ? `${issue.path}: ${text}` : text;
      })
      .filter(Boolean);
    message = parts.length ? `Please check the input — ${parts.join('; ')}` : CODE_MESSAGES.VALIDATION!;
  } else if (constraint && CONSTRAINT_MESSAGES[constraint]) {
    message = CONSTRAINT_MESSAGES[constraint]!;
  } else if (key && KEY_MESSAGES[key]) {
    message = KEY_MESSAGES[key]!;
  } else if (error.message) {
    message = error.message;
  } else {
    message = CODE_MESSAGES[error.code] ?? 'Request failed';
  }

  const codeText = error.status > 0 ? `${error.code} (HTTP ${error.status})` : error.code;
  const technical = [
    codeText,
    constraint ? `constraint: ${constraint}` : null,
    key ? `key: ${key}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return { message, code: error.code, technical };
}
