/**
 * Generate docs/openapi.json from the request schemas the API actually validates with.
 *   npm run docs:openapi
 * Request bodies come from the exported Zod schemas, so the spec cannot drift from validation.
 * Responses are described here; keep them in step when a route's output changes.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { acceptBody, forgotPasswordBody, loginBody, resetPasswordBody } from '../src/auth/routes.js';
import { confirmBody, mfaEnableBody, mfaSetupBody } from '../src/auth/second-step.js';
import { createInstitute, logoBody, updateInstitute } from '../src/routes/institutes.js';
import { admissionBody, admissionUpdate, approveBody, batchBody, completeBody, documentBody, documentUpdate, enrollBody, rejectBody, returnBody, studentBody, studentUpdate, transferBody, verificationBody, withdrawBody } from '../src/routes/admissions.js';
import { feeHeadBody, feeHeadUpdate, feeStructureBody, feeStructureCopyBody, feeStructureUpdate } from '../src/routes/fee-setup.js';
import { formativeMarksBody } from '../src/routes/assessment.js';
import { calendarFillBody, dailyAttendanceBody, makeupBody, makeupUpdate, monthlyAttendanceBody, workingDaysBody } from '../src/routes/attendance.js';
import { examFeeBody, examFeeCancelBody, finaliseBody, hallTicketBody, reopenBody, uploadedBody } from '../src/routes/exams.js';
import { courseYearConfirmBody, dueDateBody, feeAccountOpenBody, feeChargeBody } from '../src/routes/fee-accounts.js';
import { cashDrawerCloseBody, cashDrawerMovementBody, cashDrawerOpenBody, paymentBody } from '../src/routes/fee-collections.js';
import { adjustmentRequestBody, cancelBody, decisionOptional, decisionRequired, refundPayBody, refundRequestBody, reversalRequestBody, waiverRequestBody } from '../src/routes/fee-approvals.js';
import { settlementBody } from '../src/routes/fee-settlement.js';
import { inviteBody } from '../src/routes/members.js';
import { createOrg, renewSubscriptionBody, updateOrg } from '../src/routes/organizations.js';
import { categoryBody, categoryUpdate, districtBody, districtUpdate, quotaBody, quotaUpdate, statePolicyBody, tradeExceptionBody } from '../src/routes/platform-states.js';
import { cycleBody, cycleUpdate, intakeBody, intakeUpdate, normativeCapBody, normativeCapUpdate, normativeYearlyBody, planBody, planUpdate, reservationRulesBody, sessionBody, sessionUpdate, subjectBody, subjectUpdate, tradeBody, tradeUpdate } from '../src/routes/platform-masters.js';
import { overrideBody, roleBody, roleUpdateBody } from '../src/routes/roles.js';
import { seatMatrixBody, shiftBody, unitBody, unitUpdate } from '../src/routes/setup.js';
import { qualificationBody } from '../src/routes/qualifications.js';
import { attemptRemoveBody, correctionBody, resultsBody } from '../src/routes/results.js';
import { certificateBody, certificateCancelBody, certificateHandOverBody, certificateReceiveBody } from '../src/routes/certificates.js';
import { affiliationEventBody, affiliationEventStatusBody, assignmentBody, assignmentUpdate, complianceRecordBody, complianceRemoveBody, gradingBody, mouBody, mouFileBody, mouStatusBody, mouUpdate, nimsBody, relieveBody, staffMemberBody, staffMemberUpdate } from '../src/routes/compliance.js';
import { calendarEventBody } from '../src/routes/calendar.js';
import { billingReasonBody, invoiceBody, invoicePaymentBody, orgStatusBody } from '../src/routes/billing.js';
import { notificationRuleBody } from '../src/routes/notifications.js';
import { eraseBody } from '../src/routes/privacy.js';

type Json = Record<string, unknown>;

function body(schema: z.ZodType, example?: Json): Json {
  const s = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as Json;
  delete s.$schema;
  return { required: true, content: { 'application/json': { schema: s, ...(example ? { example } : {}) } } };
}

const err = (codes: string[]) => ({
  description: `Error (${codes.join(', ')})`,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
});
const ok = (description: string, schema: Json = { type: 'object' }, status = '200') => ({
  [status]: { description, content: { 'application/json': { schema } } },
});
const authErrors = { '401': err(['UNAUTHORIZED']), '403': err(['FORBIDDEN', 'ORGANIZATION_READ_ONLY']) };
const writeErrors = { ...authErrors, '409': err(['DUPLICATE']), '422': err(['VALIDATION', 'RULE_VIOLATION', 'INVALID_REFERENCE', 'INVALID_VALUE', 'TOO_LONG']) };
const idParam = (name: string) => ({ name, in: 'path', required: true, schema: { type: 'integer', minimum: 1 } });
const intQuery = (name: string, description: string) => ({ name, in: 'query', required: false, description, schema: { type: 'integer', minimum: 1 } });
const org = idParam('orgId');
const inst = idParam('instId');
const secured = [{ bearer: [] }];

const listOf = (key: string) => ({ type: 'object', properties: { [key]: { type: 'array', items: { type: 'object' } } } });

const paths: Json = {
  '/health': {
    get: { tags: ['System'], summary: 'Liveness and database check', security: [], responses: ok('Healthy', { type: 'object', properties: { status: { type: 'string', enum: ['ok'] } } }) },
  },
  '/auth/login': {
    post: {
      tags: ['Auth'], summary: 'Sign in with email or 10-digit mobile', security: [],
      requestBody: body(loginBody, { login: 'admin@example.in', password: 'Strong-pass-2026' }),
      description: 'Locked for 15 minutes after 5 failures from one address or 20 from any addresses.',
      responses: { ...ok('Session created', { $ref: '#/components/schemas/LoginResponse' }), '401': err(['INVALID_LOGIN', 'MFA_REQUIRED', 'MFA_CODE_WRONG']), '429': err(['TOO_MANY_ATTEMPTS', 'RATE_LIMITED']), '422': err(['VALIDATION']) },
    },
  },
  '/auth/logout': {
    post: { tags: ['Auth'], summary: 'End the current session', security: secured, responses: { '204': { description: 'Signed out' }, '401': err(['UNAUTHORIZED']) } },
  },
  '/auth/me': {
    get: { tags: ['Auth'], summary: 'Current user and active memberships', security: secured, responses: { ...ok('Me', { $ref: '#/components/schemas/Me' }), '401': err(['UNAUTHORIZED']) } },
  },
  '/auth/invitations/accept': {
    post: {
      tags: ['Auth'], summary: 'Accept a staff invitation (creates or reuses the user)', security: [],
      requestBody: body(acceptBody, { token: '<from the invitation>', name: 'Ravi Kumar', password: 'Strong-pass-2026' }),
      responses: {
        ...ok('Accepted', { type: 'object', properties: { userId: { type: 'integer' }, organizationId: { type: 'integer' } } }),
        '401': err(['INVALID_LOGIN']), '403': err(['ORGANIZATION_READ_ONLY', 'USER_NOT_ACTIVE']), '404': err(['INVITATION_INVALID']), '409': err(['INVITATION_INVALID', 'INVITATION_SUPERSEDED']), '410': err(['INVITATION_EXPIRED']), '422': err(['VALIDATION', 'WEAK_PASSWORD']), '429': err(['TOO_MANY_ATTEMPTS']),
      },
    },
  },
  '/auth/password/forgot': {
    post: {
      tags: ['Auth'], summary: 'Send a password-reset link to the account', security: [], description: 'Always the same answer, whether or not the account exists. At most 3 links an hour.',
      requestBody: body(forgotPasswordBody, { login: 'admin@example.in' }),
      responses: { ...ok('Accepted', { type: 'object', properties: { ok: { type: 'boolean' } } }, '202'), '422': err(['VALIDATION']) },
    },
  },
  '/auth/password/reset': {
    post: {
      tags: ['Auth'], summary: 'Set a new password with a reset link; signs the account out everywhere', security: [],
      requestBody: body(resetPasswordBody, { token: '<from the message>', password: 'Strong-pass-2027' }),
      responses: { ...ok('Changed', { type: 'object', properties: { ok: { type: 'boolean' } } }), '410': err(['RESET_LINK_INVALID']), '422': err(['VALIDATION', 'WEAK_PASSWORD']) },
    },
  },
  '/auth/mfa/setup': {
    post: {
      tags: ['Auth'], summary: 'Start two-step sign-in: a new key for the authenticator app', security: secured,
      requestBody: body(mfaSetupBody, { password: 'Strong-pass-2026' }),
      responses: { ...ok('Key', { type: 'object', properties: { secret: { type: 'string' }, uri: { type: 'string' } } }), '409': err(['MFA_ALREADY_ON']), '422': err(['VALIDATION', 'WRONG_PASSWORD']), '503': err(['MFA_NOT_CONFIGURED']) },
    },
  },
  '/auth/mfa/enable': {
    post: {
      tags: ['Auth'], summary: 'Turn two-step sign-in on with the first code', security: secured,
      requestBody: body(mfaEnableBody, { code: '123456' }),
      responses: { ...ok('On', { type: 'object', properties: { ok: { type: 'boolean' } } }), '409': err(['MFA_ALREADY_ON']), '422': err(['VALIDATION', 'MFA_CODE_WRONG']) },
    },
  },
  '/auth/mfa/disable': {
    post: {
      tags: ['Auth'], summary: 'Turn two-step sign-in off', security: secured,
      requestBody: body(confirmBody, { password: 'Strong-pass-2026', code: '123456' }),
      responses: { ...ok('Off', { type: 'object', properties: { ok: { type: 'boolean' } } }), '422': err(['VALIDATION', 'WRONG_PASSWORD', 'MFA_REQUIRED', 'MFA_CODE_WRONG']) },
    },
  },
  '/auth/step-up': {
    post: {
      tags: ['Auth'], summary: 'Password again, before sensitive actions', security: secured,
      requestBody: body(confirmBody, { password: 'Strong-pass-2026' }),
      responses: { ...ok('Open', { type: 'object', properties: { ok: { type: 'boolean' }, minutes: { type: 'integer' } } }), '422': err(['VALIDATION', 'WRONG_PASSWORD', 'MFA_REQUIRED', 'MFA_CODE_WRONG']) },
    },
  },
  '/platform/organizations/{orgId}/subscription/renew': {
    parameters: [org],
    post: {
      tags: ['Platform'], summary: 'Start or extend the paid period of an organization (platform admins)', security: secured,
      description: 'A paid period continues from its last day; after a trial or an ended subscription the new period starts today.',
      requestBody: body(renewSubscriptionBody, { plan_code: 'YEARLY', expected_period_end: '2026-12-31', payment_reference: 'NEFT 123' }),
      responses: { ...ok('Renewed'), ...authErrors, '404': err(['NOT_FOUND']), '409': err(['SUBSCRIPTION_CHANGED']), '422': err(['VALIDATION', 'UNKNOWN_PLAN', 'INVALID_STATUS']) },
    },
  },
  '/platform/organizations': {
    post: {
      tags: ['Platform'], summary: 'Onboard an organization with a subscription and an ORG_ADMIN invitation (platform admins)', security: secured,
      requestBody: body(createOrg, { code: 'shiksha-society', legal_name: 'Shiksha Seva Society', display_name: 'Shiksha Society', org_type: 'SOCIETY', plan_code: 'TRIAL', admin: { email: 'admin@shiksha.in' } }),
      responses: {
        ...ok('Created; token returned only outside production', { type: 'object', properties: { organizationId: { type: 'integer' }, invitation: { type: 'object', properties: { invitationId: { type: 'integer' }, token: { type: 'string' } } } } }, '201'),
        ...writeErrors, '422': err(['VALIDATION', 'UNKNOWN_PLAN', 'INVALID_REFERENCE']),
      },
    },
    get: { tags: ['Platform'], summary: 'All organizations with plan and subscription status (platform admins)', security: secured, responses: { ...ok('Organizations', listOf('organizations')), ...authErrors } },
  },
  '/platform/plans': {
    get: { tags: ['Platform'], summary: 'Active plans for onboarding (platform admins)', security: secured, responses: { ...ok('Plans', listOf('plans')), ...authErrors } },
  },
  '/orgs/{orgId}': {
    parameters: [org],
    get: { tags: ['Organization'], summary: 'Organization profile and live subscription', description: 'Permission: org.view', security: secured, responses: { ...ok('Organization'), ...authErrors, '404': err(['NOT_FOUND']) } },
    patch: { tags: ['Organization'], summary: 'Edit the organization profile', description: 'Permission: org.manage', security: secured, requestBody: body(updateOrg), responses: { ...ok('Updated'), ...writeErrors, '422': err(['VALIDATION', 'NOTHING_TO_UPDATE', 'RULE_VIOLATION', 'INVALID_REFERENCE']) } },
  },
  '/orgs/{orgId}/institutes': {
    parameters: [org],
    get: { tags: ['Institutes'], summary: 'Institutes the caller can reach', description: 'Permission: institute.view (organization-wide) or any role in the institute', security: secured, responses: { ...ok('Institutes', listOf('institutes')), ...authErrors } },
    post: {
      tags: ['Institutes'], summary: 'Create an institute within the plan limit', description: 'Permission: institute.manage. The district must belong to the state.', security: secured,
      requestBody: body(createInstitute, { official_name: 'Govt ITI Patna', mis_code: 'GR10000032', ownership: 'GOVT', address_line: 'Main Road', village_city: 'Patna', district_id: 26, state_id: 4, pin_code: '800001' }),
      responses: { ...ok('Created', { type: 'object', properties: { instituteId: { type: 'integer' } } }, '201'), ...writeErrors, '403': err(['FORBIDDEN', 'PLAN_LIMIT', 'NO_SUBSCRIPTION', 'ORGANIZATION_READ_ONLY']) },
    },
  },
  '/orgs/{orgId}/institutes/{instId}': {
    parameters: [org, inst],
    get: { tags: ['Institutes'], summary: 'One institute', description: 'Permission: institute.view', security: secured, responses: { ...ok('Institute'), ...authErrors, '404': err(['NOT_FOUND']) } },
    patch: { tags: ['Institutes'], summary: 'Edit an institute (MIS code cannot change)', description: 'Permission: institute.manage', security: secured, requestBody: body(updateInstitute), responses: { ...ok('Updated'), ...writeErrors, '404': err(['NOT_FOUND']) } },
  },
  '/orgs/{orgId}/institutes/{instId}/logo': {
    parameters: [org, inst],
    put: { tags: ['Institutes'], summary: 'Set the logo printed on fee receipts (JPEG, PNG or WEBP, base64)', description: 'Permission: institute.manage', security: secured, requestBody: body(logoBody), responses: { ...ok('Saved'), ...writeErrors } },
    delete: { tags: ['Institutes'], summary: 'Remove the logo', description: 'Permission: institute.manage', security: secured, responses: { '204': { description: 'Removed' }, ...authErrors } },
  },
  '/orgs/{orgId}/members': {
    parameters: [org],
    get: { tags: ['Staff'], summary: 'Staff memberships', description: 'Permission: members.view. Organization-wide admins see all; others see their institutes.', security: secured, parameters: [intQuery('institute_id', 'Only this institute')], responses: { ...ok('Members', listOf('members')), ...authErrors } },
  },
  '/orgs/{orgId}/invitations': {
    parameters: [org],
    post: {
      tags: ['Staff'], summary: 'Invite staff with a role', description: 'Permission: members.manage at the role scope. Organization roles take no institute; institute roles need one.', security: secured,
      requestBody: body(inviteBody, { email: 'clerk@example.in', role_code: 'CLERK', institute_id: 1 }),
      responses: { ...ok('Invitation created; token returned only outside production', { type: 'object', properties: { invitationId: { type: 'integer' }, token: { type: 'string' } } }, '201'), ...writeErrors, '403': err(['FORBIDDEN', 'CANNOT_GRANT', 'ORGANIZATION_READ_ONLY']), '422': err(['VALIDATION', 'UNKNOWN_ROLE', 'ROLE_SCOPE']) },
    },
  },
  '/orgs/{orgId}/members/{membershipId}/revoke': {
    parameters: [org, idParam('membershipId')],
    post: { tags: ['Staff'], summary: 'Revoke a membership (not your own, not the last ORG_ADMIN)', description: 'Permission: members.manage at the membership scope. Expires pending invitations for the same person, role and scope.', security: secured, responses: { ...ok('Revoked'), ...authErrors, '404': err(['NOT_FOUND']), '409': err(['LAST_ADMIN']) } },
  },
  '/orgs/{orgId}/roles': {
    parameters: [org],
    get: { tags: ['Staff'], summary: 'Built-in and custom roles with their permissions, plus the permission catalogue', description: 'Permission: members.view', security: secured, parameters: [intQuery('institute_id', 'Check members.view in this institute')], responses: { ...ok('Roles', { type: 'object', properties: { roles: { type: 'array', items: { $ref: '#/components/schemas/Role' } }, permissions: { type: 'array', items: { type: 'object', properties: { code: { type: 'string' }, module: { type: 'string' }, description: { type: 'string' } } } } } }), ...authErrors } },
    post: {
      tags: ['Staff'], summary: 'Create a custom role', description: 'Organization-wide members.manage. Built-in codes are reserved. The caller must hold every permission given (CANNOT_GRANT).', security: secured,
      requestBody: body(roleBody, { code: 'CASHIER', name: 'Cashier', scope: 'INSTITUTE', permissions: ['institute.view', 'fees.view', 'fees.collect'] }),
      responses: { ...ok('Created', { type: 'object', properties: { roleId: { type: 'integer' } } }, '201'), ...writeErrors, '403': err(['FORBIDDEN', 'CANNOT_GRANT', 'ORGANIZATION_READ_ONLY']), '422': err(['VALIDATION', 'UNKNOWN_PERMISSION', 'UNKNOWN_ROLE']) },
    },
  },
  '/orgs/{orgId}/roles/{roleId}': {
    parameters: [org, idParam('roleId')],
    patch: { tags: ['Staff'], summary: 'Rename a custom role or replace its permissions', description: 'Organization-wide members.manage. Built-in roles cannot be changed (404).', security: secured, requestBody: body(roleUpdateBody), responses: { ...ok('Updated'), ...writeErrors, '403': err(['FORBIDDEN', 'CANNOT_GRANT', 'ORGANIZATION_READ_ONLY']), '404': err(['NOT_FOUND']), '422': err(['VALIDATION', 'UNKNOWN_PERMISSION', 'NOTHING_TO_UPDATE']) } },
    delete: { tags: ['Staff'], summary: 'Delete an unused custom role', description: 'Organization-wide members.manage', security: secured, responses: { '204': { description: 'Deleted' }, ...authErrors, '404': err(['NOT_FOUND']), '409': err(['ROLE_IN_USE']) } },
  },
  '/orgs/{orgId}/members/{membershipId}/permissions': {
    parameters: [org, idParam('membershipId')],
    get: { tags: ['Staff'], summary: 'Per-person permission overrides of a membership', description: 'Permission: members.view', security: secured, responses: { ...ok('Overrides', listOf('overrides')), ...authErrors, '404': err(['NOT_FOUND']) } },
    put: {
      tags: ['Staff'], summary: 'Replace the per-person overrides (GRANT adds, DENY removes)', description: 'Organization-wide members.manage. Not on your own membership, not on ORG_ADMIN, GRANT only what you hold.', security: secured,
      requestBody: body(overrideBody, { overrides: [{ permission_code: 'admission.manage', effect: 'DENY' }] }),
      responses: { ...ok('Saved'), ...authErrors, '403': err(['FORBIDDEN', 'CANNOT_GRANT', 'ORGANIZATION_READ_ONLY']), '404': err(['NOT_FOUND']), '422': err(['VALIDATION', 'UNKNOWN_PERMISSION', 'DUPLICATE_OVERRIDE', 'ADMIN_OVERRIDE']) },
    },
  },
  '/orgs/{orgId}/institutes/{instId}/shifts': {
    parameters: [org, inst],
    get: { tags: ['Institute setup'], summary: 'Shifts', description: 'Permission: setup.view', security: secured, responses: { ...ok('Shifts', listOf('shifts')), ...authErrors } },
    post: { tags: ['Institute setup'], summary: 'Add a shift', description: 'Permission: setup.manage', security: secured, requestBody: body(shiftBody, { code: 'S1', name: 'Shift 1', start_time: '08:00', end_time: '13:00' }), responses: { ...ok('Created', { type: 'object', properties: { shiftId: { type: 'integer' } } }, '201'), ...writeErrors, '422': err(['VALIDATION', 'INVALID_TIME']) } },
  },
  '/orgs/{orgId}/institutes/{instId}/trade-units': {
    parameters: [org, inst],
    get: { tags: ['Institute setup'], summary: 'Trade units (ITSU)', description: 'Permission: setup.view', security: secured, responses: { ...ok('Trade units', listOf('tradeUnits')), ...authErrors } },
    post: {
      tags: ['Institute setup'], summary: 'Add an affiliated trade unit', description: 'Permission: setup.manage. Third shift only in DST; SIDH shift 1/2/3 or 6/7/8 (6/7/8 only for 6-month trades); unit 1–40.', security: secured,
      requestBody: body(unitBody, { cts_trade_id: 1, shift_id: 1, sidh_shift_no: 1, unit_no: 1, affiliation_body: 'NCVT', training_mode: 'REGULAR', sanctioned_seats: 20 }),
      responses: { ...ok('Created', { type: 'object', properties: { tradeUnitId: { type: 'integer' } } }, '201'), ...writeErrors, '422': err(['VALIDATION', 'RULE_VIOLATION', 'UNKNOWN_TRADE', 'SHIFT_NOT_ALLOWED', 'THIRD_SHIFT_DST_ONLY']) },
    },
  },
  '/orgs/{orgId}/institutes/{instId}/seat-matrix': {
    parameters: [org, inst],
    get: { tags: ['Institute setup'], summary: 'SIDH seat matrix (seats and approved instructors per trade unit)', description: 'Permission: setup.view', security: secured, parameters: [intQuery('session_id', 'Only this academic session')], responses: { ...ok('Seat matrix', listOf('seatMatrix')), ...authErrors } },
    put: {
      tags: ['Institute setup'], summary: 'Replace the seat matrix of one academic session',
      description: 'Permission: setup.manage. Refused: a unit of another institute (UNKNOWN_TRADE_UNIT), two rows for one unit (DUPLICATE_UNIT), seats above the sanctioned seats (MATRIX_ABOVE_SANCTIONED), seats without an approved instructor (MATRIX_NO_INSTRUCTOR).',
      security: secured,
      requestBody: body(seatMatrixBody, { academic_session_id: 1, rows: [{ trade_unit_id: 1, seats_in_matrix: 20, mapped_instructors: 2 }] }),
      responses: { ...ok('Saved', { type: 'object', properties: { ok: { type: 'boolean' }, saved: { type: 'integer' } } }), ...writeErrors, '422': err(['VALIDATION', 'UNKNOWN_SESSION', 'UNKNOWN_TRADE_UNIT', 'DUPLICATE_UNIT', 'MATRIX_ABOVE_SANCTIONED', 'MATRIX_NO_INSTRUCTOR']) },
    },
  },
  '/orgs/{orgId}/institutes/{instId}/trade-units/{unitId}': {
    parameters: [org, inst, idParam('unitId')],
    patch: { tags: ['Institute setup'], summary: 'Edit a trade unit (same rules as create)', description: 'Permission: setup.manage', security: secured, requestBody: body(unitUpdate), responses: { ...ok('Updated'), ...writeErrors, '404': err(['NOT_FOUND']), '422': err(['VALIDATION', 'RULE_VIOLATION', 'SHIFT_NOT_ALLOWED', 'THIRD_SHIFT_DST_ONLY', 'UNIT_DE_AFFILIATED']) } },
  },
};

paths['/platform/trades'] = {
  post: {
    tags: ['Platform'], summary: 'Add a trade (CTS) to the global master (platform admins)', security: secured,
    requestBody: body(tradeBody, { dgt_trade_code: 'ELEC', name: 'Electrician', trade_type: 'ENGINEERING', duration_months: 24, min_qualification: '10TH', seats_per_unit: 20, min_age_years: 14 }),
    responses: { ...ok('Created', { type: 'object', properties: { tradeId: { type: 'integer' } } }, '201'), ...writeErrors },
  },
};
paths['/platform/trades/{tradeId}'] = {
  parameters: [idParam('tradeId')],
  patch: { tags: ['Platform'], summary: 'Change a trade (unknown fields are refused)', security: secured, requestBody: body(tradeUpdate), responses: { ...ok('Updated'), ...writeErrors, '404': err(['NOT_FOUND']), '422': err(['VALIDATION', 'NOTHING_TO_UPDATE']) } },
};
paths['/platform/trade-subjects'] = {
  post: {
    tags: ['Platform'], summary: 'Add a subject to a trade (platform admins)', description: 'Pass marks cannot be more than maximum marks.', security: secured,
    requestBody: body(subjectBody, { cts_trade_id: 1, course_year: 1, subject_code: 'TT1', name: 'Trade Theory 1', assessment_type: 'TRADE_THEORY', max_marks: 100, pass_marks: 33 }),
    responses: { ...ok('Created', { type: 'object', properties: { subjectId: { type: 'integer' } } }, '201'), ...writeErrors, '422': err(['VALIDATION', 'UNKNOWN_TRADE', 'RULE_VIOLATION']) },
  },
};
paths['/platform/trade-subjects/{subjectId}'] = {
  parameters: [idParam('subjectId')],
  patch: { tags: ['Platform'], summary: 'Change a subject (the trade cannot change)', security: secured, requestBody: body(subjectUpdate), responses: { ...ok('Updated'), ...writeErrors, '404': err(['NOT_FOUND']), '422': err(['VALIDATION', 'NOTHING_TO_UPDATE', 'RULE_VIOLATION']) } },
};
paths['/platform/academic-sessions'] = {
  post: {
    tags: ['Platform'], summary: 'Add an academic session (platform admins)', security: secured,
    requestBody: body(sessionBody, { session_year: 2027, session_code: 'S27', label: '2027-28' }),
    responses: { ...ok('Created', { type: 'object', properties: { sessionId: { type: 'integer' } } }, '201'), ...writeErrors },
  },
};
paths['/platform/academic-sessions/{sessionId}'] = {
  parameters: [idParam('sessionId')],
  patch: { tags: ['Platform'], summary: 'Change an academic session', security: secured, requestBody: body(sessionUpdate), responses: { ...ok('Updated'), ...writeErrors, '404': err(['NOT_FOUND']), '422': err(['VALIDATION', 'NOTHING_TO_UPDATE']) } },
};
paths['/platform/exam-cycles'] = {
  post: {
    tags: ['Platform'], summary: 'Add an exam cycle with its eligibility rules (platform admins)', description: 'The entry window must end on or after it starts; the makeup limit cannot be more than the minimum attendance.', security: secured,
    requestBody: body(cycleBody, { code: 'AITT-2027-07-MAINS', name: 'AITT Mains 2027', cycle_type: 'MAINS', eligibility_entry_start: '2027-04-01', eligibility_entry_end: '2027-04-30', min_attendance_pct: 80, min_fa_pct: 60, cbt_fee_per_trainee: 213, source_order_reference: 'DGT-15013/2027' }),
    responses: { ...ok('Created', { type: 'object', properties: { cycleId: { type: 'integer' } } }, '201'), ...writeErrors, '422': err(['VALIDATION', 'RULE_VIOLATION']) },
  },
};
paths['/platform/exam-cycles/{cycleId}'] = {
  parameters: [idParam('cycleId')],
  patch: { tags: ['Platform'], summary: 'Change an exam cycle (same rules as create)', security: secured, requestBody: body(cycleUpdate), responses: { ...ok('Updated'), ...writeErrors, '404': err(['NOT_FOUND']), '422': err(['VALIDATION', 'NOTHING_TO_UPDATE', 'RULE_VIOLATION']) } },
};

const masters: [string, string, Json[]][] = [
  ['/masters/states', 'states', []],
  ['/masters/districts', 'districts', [intQuery('state_id', 'Only this state')]],
  ['/masters/trades', 'trades', []],
  ['/masters/trade-subjects', 'subjects', [intQuery('trade_id', 'Only this trade')]],
  ['/masters/academic-sessions', 'sessions', []],
  ['/masters/intakes', 'intakes', [intQuery('session_id', 'Only this session')]],
  ['/masters/exam-cycles', 'examCycles', []],
  ['/masters/reservation-categories', 'categories', [intQuery('state_id', 'This state plus central categories')]],
  ['/masters/horizontal-quotas', 'quotas', [intQuery('state_id', 'The state (required)')]],
  ['/masters/normative-fees', 'normativeFees', [intQuery('state_id', 'This state plus the DGT norm')]],
];
for (const [path, key, params] of masters) {
  paths[path] = { get: { tags: ['Masters'], summary: `List ${key}`, security: secured, parameters: params, responses: { ...ok(key, listOf(key)), '401': err(['UNAUTHORIZED']) } } };
}

// Admission, fee and platform routes: [method, path, tag, summary, body?]
const routes: [string, string, string, string, z.ZodType?][] = [
  ['get', '/orgs/:orgId/institutes/:instId/seat-reservation', 'Setup', 'Seats of each trade by reservation category, against the admissions that hold a seat'],
  ['get', '/orgs/:orgId/dashboard', 'Dashboard', 'Figures of every active institute the person can see, and their totals; a figure is null without the permission for it'],
  ['get', '/orgs/:orgId/audit-logs', 'Audit', 'Audit trail, newest first; ?institute_id=, date_from, date_to, entity_type, entity_id, outcome, q (person or action), limit, offset'],
  ['get', '/orgs/:orgId/institutes/:instId/sidh-trainees', 'Enrollments', 'Trainees in the format of the SIDH admission upload, each with the fields SIDH would refuse; ?batch_id=, without_prn=false'],
  ['get', '/masters/calendar', 'Masters', 'Dates of intakes, exam cycles and calendar events; ?from=&to='],
  ['get', '/platform/calendar-events', 'Platform', 'Events of the intakes'],
  ['post', '/platform/calendar-events', 'Platform', 'Add an event', calendarEventBody],
  ['put', '/platform/calendar-events/:eventId', 'Platform', 'Replace the event', calendarEventBody],
  ['delete', '/platform/calendar-events/:eventId', 'Platform', 'Remove the event'],
  ['get', '/orgs/:orgId/institutes/:instId/notifications', 'Notifications', 'Rules, channels set up on the server, and the last 100 messages with masked recipients'],
  ['put', '/orgs/:orgId/institutes/:instId/notifications/rules/:ruleCode', 'Notifications', 'Switch FEE_DUE or COMPLIANCE_DIGEST on or off, with channel, language and the days between two messages', notificationRuleBody],
  ['post', '/orgs/:orgId/institutes/:instId/notifications/messages/:messageId/retry', 'Notifications', 'Send a FAILED message again'],
  ['get', '/platform/invoices', 'Platform', 'Invoices of all organizations; ?status=ISSUED\\|PAID\\|VOID, ?organization_id='],
  ['get', '/platform/invoices/:invoiceId', 'Platform', 'One invoice with its payments'],
  ['post', '/platform/organizations/:orgId/invoices', 'Platform', 'Issue the invoice of the next period on the present or another plan; one unpaid invoice at a time', invoiceBody],
  ['post', '/platform/invoices/:invoiceId/payments', 'Platform', 'Record money received; the payment that completes the invoice starts the paid period', invoicePaymentBody],
  ['post', '/platform/invoices/:invoiceId/payments/:paymentId/cancel', 'Platform', 'Bounced cheque or wrong entry: the invoice is open again, the paid period stays', billingReasonBody],
  ['post', '/platform/invoices/:invoiceId/void', 'Platform', 'Cancel an invoice without payments; its number stays used', billingReasonBody],
  ['get', '/platform/organizations/:orgId/usage', 'Platform', 'Usage, limits of the plan and the last 31 daily figures'],
  ['post', '/platform/organizations/:orgId/status', 'Platform', 'Suspend, reactivate or close an organization; a reason is needed except for ACTIVE', orgStatusBody],
  ['get', '/orgs/:orgId/usage', 'Organization', 'Own usage, limits of the plan and the last 31 daily figures'],
  ['get', '/orgs/:orgId/invoices', 'Organization', 'Own invoices'],
  ['get', '/orgs/:orgId/invoices/:invoiceId', 'Organization', 'One own invoice with its payments'],
  ['get', '/orgs/:orgId/institutes/:instId/compliance/overview', 'Compliance', 'Affiliation, gradings and everything the institute has to act on (reminders)'],
  ['put', '/orgs/:orgId/institutes/:instId/compliance/gradings', 'Compliance', 'Record the DGT grading of a session', gradingBody],
  ['get', '/orgs/:orgId/institutes/:instId/compliance/staff', 'Compliance', 'Staff with NIMS status, IPRN and units'],
  ['post', '/orgs/:orgId/institutes/:instId/compliance/staff', 'Compliance', 'Add a staff member', staffMemberBody],
  ['patch', '/orgs/:orgId/institutes/:instId/compliance/staff/:staffId', 'Compliance', 'Change a staff member', staffMemberUpdate],
  ['post', '/orgs/:orgId/institutes/:instId/compliance/staff/:staffId/nims', 'Compliance', 'Record the NIMS stage; approval needs the IPRN', nimsBody],
  ['post', '/orgs/:orgId/institutes/:instId/compliance/staff/:staffId/relieve', 'Compliance', 'The staff member left; ends the assignments', relieveBody],
  ['post', '/orgs/:orgId/institutes/:instId/compliance/staff/:staffId/assignments', 'Compliance', 'Give an instructor a trade unit and subject', assignmentBody],
  ['patch', '/orgs/:orgId/institutes/:instId/compliance/assignments/:assignmentId', 'Compliance', 'Record the NIMS mapping, or end the assignment', assignmentUpdate],
  ['get', '/orgs/:orgId/institutes/:instId/compliance/dst-mous', 'Compliance', 'DST MoUs with industry partners'],
  ['post', '/orgs/:orgId/institutes/:instId/compliance/dst-mous', 'Compliance', 'Add a DST MoU (draft)', mouBody],
  ['patch', '/orgs/:orgId/institutes/:instId/compliance/dst-mous/:mouId', 'Compliance', 'Change a draft or rejected MoU', mouUpdate],
  ['post', '/orgs/:orgId/institutes/:instId/compliance/dst-mous/:mouId/status', 'Compliance', 'Submit, approve with the DGT order, reject or terminate', mouStatusBody],
  ['put', '/orgs/:orgId/institutes/:instId/compliance/dst-mous/:mouId/files/:kind', 'Compliance', 'Upload the MoU (mou) or the OJT plan (ojt-plan)', mouFileBody],
  ['get', '/orgs/:orgId/institutes/:instId/compliance/dst-mous/:mouId/files/:kind', 'Compliance', 'Short-lived link to that file'],
  ['get', '/orgs/:orgId/institutes/:instId/compliance/affiliation-events', 'Compliance', 'Applications and orders about the affiliation'],
  ['post', '/orgs/:orgId/institutes/:instId/compliance/affiliation-events', 'Compliance', 'Start an application (renewal, new unit, name change and others)', affiliationEventBody],
  ['post', '/orgs/:orgId/institutes/:instId/compliance/affiliation-events/:eventId/status', 'Compliance', 'Move it forward; approval needs the order and applies the change', affiliationEventStatusBody],
  ['get', '/orgs/:orgId/institutes/:instId/compliance/affiliation-events/:eventId/file', 'Compliance', 'Short-lived link to the order'],
  ['get', '/orgs/:orgId/institutes/:instId/compliance/records', 'Compliance', 'Water tests, certificates, drills and other inspection records'],
  ['post', '/orgs/:orgId/institutes/:instId/compliance/records', 'Compliance', 'Add a record with its next due date', complianceRecordBody],
  ['get', '/orgs/:orgId/institutes/:instId/compliance/records/:recordId/file', 'Compliance', 'Short-lived link to its file'],
  ['post', '/orgs/:orgId/institutes/:instId/compliance/records/:recordId/remove', 'Compliance', 'Remove a record entered by mistake', complianceRemoveBody],
  ['get', '/orgs/:orgId/students', 'Admissions', "List students"],
  ['post', '/orgs/:orgId/students', 'Admissions', "Add a trainee; the student code is numbered automatically", studentBody],
  ['get', '/orgs/:orgId/students/:studentId', 'Admissions', "One student with details"],
  ['patch', '/orgs/:orgId/students/:studentId', 'Admissions', "Change the student", studentUpdate],
  ['get', '/orgs/:orgId/students/:studentId/export', 'Admissions', 'Everything stored about one person as JSON, for a request of the person. Needs the password again'],
  ['post', '/orgs/:orgId/students/:studentId/erase', 'Admissions', 'Erase the personal data of a person who was never enrolled (reason). Needs the password again', eraseBody],
  ['post', '/orgs/:orgId/students/:studentId/documents', 'Admissions', "Upload a document (base64)", documentBody],
  ['get', '/orgs/:orgId/students/:studentId/documents', 'Admissions', "List documents"],
  ['patch', '/orgs/:orgId/students/:studentId/documents/:docId', 'Admissions', "Change the document", documentUpdate],
  ['get', '/orgs/:orgId/students/:studentId/documents/:docId/url', 'Admissions', "Short-lived signed link to the file"],
  ['post', '/orgs/:orgId/students/:studentId/qualifications', 'Admissions', 'Add an examination the trainee passed before admission; the percentage is worked out from the marks', qualificationBody],
  ['put', '/orgs/:orgId/students/:studentId/qualifications/:qualificationId', 'Admissions', 'Replace the entry; it has to be verified again', qualificationBody],
  ['post', '/orgs/:orgId/students/:studentId/qualifications/:qualificationId/verify', 'Admissions', 'Mark the entry as checked against the marksheet'],
  ['delete', '/orgs/:orgId/students/:studentId/qualifications/:qualificationId', 'Admissions', 'Remove the entry'],
  ['get', '/orgs/:orgId/institutes/:instId/batches', 'Admissions', "List batches"],
  ['post', '/orgs/:orgId/institutes/:instId/batches', 'Admissions', "Create a batch", batchBody],
  ['get', '/orgs/:orgId/institutes/:instId/admissions', 'Admissions', "List admissions"],
  ['post', '/orgs/:orgId/institutes/:instId/admissions', 'Admissions', "Create a draft admission", admissionBody],
  ['get', '/orgs/:orgId/institutes/:instId/admissions/:admissionId', 'Admissions', "One admission with details"],
  ['patch', '/orgs/:orgId/institutes/:instId/admissions/:admissionId', 'Admissions', "Change the admission", admissionUpdate],
  ['post', '/orgs/:orgId/institutes/:instId/admissions/:admissionId/submit', 'Admissions', "Submit; checks age, qualification, window and seats"],
  ['post', '/orgs/:orgId/institutes/:instId/admissions/:admissionId/review', 'Admissions', "Move to under review"],
  ['post', '/orgs/:orgId/institutes/:instId/admissions/:admissionId/approve', 'Admissions', "Approve", approveBody],
  ['post', '/orgs/:orgId/institutes/:instId/admissions/:admissionId/reject', 'Admissions', "Reject with a reason", rejectBody],
  ['post', '/orgs/:orgId/institutes/:instId/admissions/:admissionId/return', 'Admissions', "Return for correction", returnBody],
  ['post', '/orgs/:orgId/institutes/:instId/admissions/:admissionId/cancel', 'Admissions', "Cancel an admission that has no enrollment and free its seat", rejectBody],
  ['get', '/orgs/:orgId/institutes/:instId/enrollments', 'Admissions', "List enrollments"],
  ['post', '/orgs/:orgId/institutes/:instId/enrollments', 'Admissions', "Enroll from an approved admission; opens the fee account", enrollBody],
  ['get', '/orgs/:orgId/institutes/:instId/enrollments/:enrollmentId', 'Admissions', "One enrollment with details"],
  ['post', '/orgs/:orgId/institutes/:instId/enrollments/:enrollmentId/verification', 'Admissions', "Record a SIDH verification attempt; a PRN activates the enrollment", verificationBody],
  ['post', '/orgs/:orgId/institutes/:instId/enrollments/:enrollmentId/withdraw', 'Admissions', "Withdraw the trainee; releases the seat unless told otherwise", withdrawBody],
  ['post', '/orgs/:orgId/institutes/:instId/enrollments/complete', 'Admissions', 'Mark the training of the listed trainees as completed, after the last day of the course', completeBody],
  ['post', '/orgs/:orgId/institutes/:instId/enrollments/:enrollmentId/transfer', 'Admissions', "Transfer to an approved admission in another institute", transferBody],
  ['get', '/files/:fileId', 'Admissions', "Download a file through its signed link"],
  ['get', '/orgs/:orgId/institutes/:instId/attendance/course-years', 'Attendance', "Confirmed batch years, for choosing a class"],
  ['get', '/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/days', 'Attendance', "Calendar of a batch year, optionally one month (YYYY-MM)"],
  ['put', '/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/days', 'Attendance', "Set the type of days: working, holiday, exam or OJT", workingDaysBody],
  ['post', '/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/days/fill', 'Attendance', "Add the missing days of a period, with weekly offs as holidays", calendarFillBody],
  ['delete', '/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/days/:workDate', 'Attendance', "Remove a day that has no attendance"],
  ['get', '/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/daily', 'Attendance', "Trainees and their marks on a date"],
  ['put', '/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/daily', 'Attendance', "Mark a day; changing a mark after the day needs a reason", dailyAttendanceBody],
  ['get', '/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/monthly', 'Attendance', "Totals of a month from the paper register"],
  ['put', '/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/monthly', 'Attendance', "Enter or remove totals of a month", monthlyAttendanceBody],
  ['get', '/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/summary', 'Attendance', "Attendance percentage per trainee, against an exam cycle if given, and makeups"],
  ['post', '/orgs/:orgId/institutes/:instId/attendance/course-years/:courseYearId/makeups', 'Attendance', "Approve makeup classes for a trainee short of attendance", makeupBody],
  ['patch', '/orgs/:orgId/institutes/:instId/attendance/makeups/:makeupId', 'Attendance', "Complete or cancel planned makeup classes", makeupUpdate],
  ['get', '/orgs/:orgId/institutes/:instId/assessment/course-years/:courseYearId/marks', 'Assessment and exam', "Formative marks of a batch year: components, marks per trainee, total and percentage"],
  ['put', '/orgs/:orgId/institutes/:instId/assessment/course-years/:courseYearId/marks', 'Assessment and exam', "Enter, change or remove the marks of one component", formativeMarksBody],
  ['get', '/orgs/:orgId/institutes/:instId/exams/fees', 'Assessment and exam', "Exam fee payments of an exam_cycle_id, with the trainees of each"],
  ['post', '/orgs/:orgId/institutes/:instId/exams/fees', 'Assessment and exam', "Record a CBT or practical fee paid for one or many trainees, with the proof (base64) if any", examFeeBody],
  ['get', '/orgs/:orgId/institutes/:instId/exams/fees/:paymentId/proof', 'Assessment and exam', "Short-lived signed link to the proof"],
  ['post', '/orgs/:orgId/institutes/:instId/exams/fees/:paymentId/cancel', 'Assessment and exam', "Remove a wrong entry, with a reason", examFeeCancelBody],
  ['get', '/orgs/:orgId/institutes/:instId/exams/eligibility', 'Assessment and exam', "Hall-ticket eligibility of a class (exam_cycle_id, course_year_id) as the records are now, next to the finalised result"],
  ['post', '/orgs/:orgId/institutes/:instId/exams/eligibility/finalise', 'Assessment and exam', "Save the result of the listed trainees, with learning hours and the declaration for makeup cases", finaliseBody],
  ['post', '/orgs/:orgId/institutes/:instId/exams/eligibility/uploaded', 'Assessment and exam', "Mark finalised results as uploaded to SIDH; locks the formative marks", uploadedBody],
  ['patch', '/orgs/:orgId/institutes/:instId/exams/eligibility/:eligibilityId', 'Assessment and exam', "Enter or clear the hall ticket number", hallTicketBody],
  ['post', '/orgs/:orgId/institutes/:instId/exams/eligibility/:eligibilityId/reopen', 'Assessment and exam', "Undo the upload, with a reason; unlocks the formative marks", reopenBody],
  ['get', '/orgs/:orgId/institutes/:instId/exams/results', 'Assessment and exam', 'Attempts and marks of a class (query: exam cycle id and course year id), with the subjects still open for each trainee'],
  ['post', '/orgs/:orgId/institutes/:instId/exams/results', 'Assessment and exam', 'Save marks as a draft, or declare the result; numbers the attempts and works out the results', resultsBody],
  ['post', '/orgs/:orgId/institutes/:instId/exams/results/:attemptId/remove', 'Assessment and exam', 'Take back an attempt whose result is not declared', attemptRemoveBody],
  ['get', '/orgs/:orgId/institutes/:instId/exams/results/:attemptId/corrections', 'Assessment and exam', 'Corrections of an attempt with their orders'],
  ['post', '/orgs/:orgId/institutes/:instId/exams/results/:attemptId/corrections', 'Assessment and exam', 'Correct a declared mark by an order; works out this and later attempts again', correctionBody],
  ['get', '/orgs/:orgId/institutes/:instId/exams/certificates', 'Assessment and exam', 'Results of every year and the certificates of a class (query: course year id), with what still blocks a marksheet or NTC'],
  ['post', '/orgs/:orgId/institutes/:instId/exams/certificates', 'Assessment and exam', 'Record a marksheet or NTC (awaited or received), or write a certificate of the ITI itself', certificateBody],
  ['post', '/orgs/:orgId/institutes/:instId/exams/certificates/:certificateId/receive', 'Assessment and exam', 'An awaited marksheet or NTC has arrived', certificateReceiveBody],
  ['post', '/orgs/:orgId/institutes/:instId/exams/certificates/:certificateId/hand-over', 'Assessment and exam', 'Record who took the certificate, and when', certificateHandOverBody],
  ['post', '/orgs/:orgId/institutes/:instId/exams/certificates/:certificateId/cancel', 'Assessment and exam', 'Cancel a lost or wrong certificate, with a reason; its number can be used again', certificateCancelBody],
  ['get', '/orgs/:orgId/institutes/:instId/exams/certificates/:certificateId/file', 'Assessment and exam', 'Short-lived signed link to the scan'],
  ['get', '/orgs/:orgId/fee-heads', 'Fees', "List fee heads"],
  ['post', '/orgs/:orgId/fee-heads', 'Fees', "Create: fee heads", feeHeadBody],
  ['patch', '/orgs/:orgId/fee-heads/:headId', 'Fees', "Change the fee head", feeHeadUpdate],
  ['get', '/orgs/:orgId/fee-structures', 'Fees', "List fee structures"],
  ['post', '/orgs/:orgId/fee-structures', 'Fees', "Create: fee structures", feeStructureBody],
  ['get', '/orgs/:orgId/fee-structures/:structureId', 'Fees', "One fee structure with details"],
  ['patch', '/orgs/:orgId/fee-structures/:structureId', 'Fees', "Change the fee structure", feeStructureUpdate],
  ['post', '/orgs/:orgId/fee-structures/:structureId/activate', 'Fees', "Activate a draft structure"],
  ['post', '/orgs/:orgId/fee-structures/:structureId/copy', 'Fees', "Copy to a new draft version", feeStructureCopyBody],
  ['get', '/orgs/:orgId/institutes/:instId/fee-structures', 'Fees', "List fee structures"],
  ['post', '/orgs/:orgId/institutes/:instId/fee-structures', 'Fees', "Create: fee structures", feeStructureBody],
  ['get', '/orgs/:orgId/institutes/:instId/fee-structures/:structureId', 'Fees', "One fee structure with details"],
  ['patch', '/orgs/:orgId/institutes/:instId/fee-structures/:structureId', 'Fees', "Change the fee structure", feeStructureUpdate],
  ['post', '/orgs/:orgId/institutes/:instId/fee-structures/:structureId/activate', 'Fees', "Activate a draft structure"],
  ['post', '/orgs/:orgId/institutes/:instId/fee-structures/:structureId/copy', 'Fees', "Copy to a new draft version", feeStructureCopyBody],
  ['get', '/orgs/:orgId/institutes/:instId/fee-accounts', 'Fees', "List fee accounts"],
  ['post', '/orgs/:orgId/institutes/:instId/fee-accounts', 'Fees', "Open a fee account by hand", feeAccountOpenBody],
  ['get', '/orgs/:orgId/institutes/:instId/fee-accounts/:accountId', 'Fees', "One fee account with details"],
  ['post', '/orgs/:orgId/institutes/:instId/fee-accounts/:accountId/charges', 'Fees', "Add a miscellaneous charge or late fine", feeChargeBody],
  ['post', '/orgs/:orgId/institutes/:instId/fee-accounts/:accountId/year2-charges', 'Fees', "Post Year 2 charges for one account"],
  ['patch', '/orgs/:orgId/institutes/:instId/fee-accounts/:accountId/due-date', 'Fees', "Change the next due date", dueDateBody],
  ['post', '/orgs/:orgId/institutes/:instId/batches/:batchId/fee-due-date', 'Fees', "The same due date for every open account of the batch that still has dues", dueDateBody],
  ['get', '/orgs/:orgId/institutes/:instId/fee-accounts/:accountId/settlement', 'Fees', "What the refund rule gives back when training has ended"],
  ['post', '/orgs/:orgId/institutes/:instId/fee-accounts/:accountId/settlement', 'Fees', "Settle the account: credit the refundable charges and approve the refund", settlementBody],
  ['post', '/orgs/:orgId/institutes/:instId/batches/:batchId/course-years/:courseYear/confirm', 'Fees', "Confirm a course year and post its charges for the batch", courseYearConfirmBody],
  ['get', '/orgs/:orgId/institutes/:instId/cash-drawers', 'Fees', "List cash drawers"],
  ['get', '/orgs/:orgId/institutes/:instId/cash-drawers/current', 'Fees', "The caller's open drawer"],
  ['post', '/orgs/:orgId/institutes/:instId/cash-drawers', 'Fees', "Open a cash drawer", cashDrawerOpenBody],
  ['get', '/orgs/:orgId/institutes/:instId/cash-drawers/:drawerId', 'Fees', "One cash drawer with details"],
  ['post', '/orgs/:orgId/institutes/:instId/cash-drawers/:drawerId/movements', 'Fees', "Record a cash adjustment or bank deposit", cashDrawerMovementBody],
  ['post', '/orgs/:orgId/institutes/:instId/cash-drawers/:drawerId/close', 'Fees', "Close the drawer; a difference needs a note", cashDrawerCloseBody],
  ['get', '/orgs/:orgId/institutes/:instId/fee-payments', 'Fees', "List fee payments"],
  ['post', '/orgs/:orgId/institutes/:instId/fee-payments', 'Fees', "Collect a payment and issue its receipt; needs an idempotency key", paymentBody],
  ['get', '/orgs/:orgId/institutes/:instId/fee-payments/:paymentId', 'Fees', "One fee payment with details"],
  ['get', '/orgs/:orgId/institutes/:instId/fee-payments/:paymentId/receipt', 'Fees', "Receipt of a payment"],
  ['post', '/orgs/:orgId/institutes/:instId/fee-payments/:paymentId/receipt/print', 'Fees', "Count a receipt print"],
  ['get', '/orgs/:orgId/institutes/:instId/fee-receipts', 'Fees', "List fee receipts"],
  ['get', '/orgs/:orgId/institutes/:instId/fee-receipts/:receiptId', 'Fees', "One fee receipt with details"],
  ['get', '/orgs/:orgId/institutes/:instId/fee-waivers', 'Fees', "List fee waivers"],
  ['get', '/orgs/:orgId/institutes/:instId/fee-waivers/:waiverId', 'Fees', "One fee waiver with details"],
  ['post', '/orgs/:orgId/institutes/:instId/fee-waivers', 'Fees', "Request a waiver", waiverRequestBody],
  ['post', '/orgs/:orgId/institutes/:instId/fee-waivers/:waiverId/approve', 'Fees', "Approve", decisionOptional],
  ['post', '/orgs/:orgId/institutes/:instId/fee-waivers/:waiverId/reject', 'Fees', "Reject with a reason", decisionRequired],
  ['post', '/orgs/:orgId/institutes/:instId/fee-waivers/:waiverId/cancel', 'Fees', "Cancel before completion", cancelBody],
  ['get', '/orgs/:orgId/institutes/:instId/fee-adjustments', 'Fees', "List fee adjustments"],
  ['get', '/orgs/:orgId/institutes/:instId/fee-adjustments/:adjustmentId', 'Fees', "One fee adjustment with details"],
  ['post', '/orgs/:orgId/institutes/:instId/fee-adjustments', 'Fees', "Request a charge adjustment", adjustmentRequestBody],
  ['post', '/orgs/:orgId/institutes/:instId/fee-adjustments/:adjustmentId/approve', 'Fees', "Approve", decisionOptional],
  ['post', '/orgs/:orgId/institutes/:instId/fee-adjustments/:adjustmentId/reject', 'Fees', "Reject with a reason", decisionRequired],
  ['get', '/orgs/:orgId/institutes/:instId/fee-refunds', 'Fees', "List fee refunds"],
  ['get', '/orgs/:orgId/institutes/:instId/fee-refunds/:refundId', 'Fees', "One fee refund with details"],
  ['post', '/orgs/:orgId/institutes/:instId/fee-refunds', 'Fees', "Request a refund of credit", refundRequestBody],
  ['post', '/orgs/:orgId/institutes/:instId/fee-refunds/:refundId/approve', 'Fees', "Approve", decisionOptional],
  ['post', '/orgs/:orgId/institutes/:instId/fee-refunds/:refundId/reject', 'Fees', "Reject with a reason", decisionRequired],
  ['post', '/orgs/:orgId/institutes/:instId/fee-refunds/:refundId/cancel', 'Fees', "Cancel before completion", cancelBody],
  ['post', '/orgs/:orgId/institutes/:instId/fee-refunds/:refundId/pay', 'Fees', "Mark an approved refund paid", refundPayBody],
  ['get', '/orgs/:orgId/institutes/:instId/fee-payment-reversals', 'Fees', "List fee payment reversals"],
  ['get', '/orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId', 'Fees', "One fee payment reversal with details"],
  ['post', '/orgs/:orgId/institutes/:instId/fee-payment-reversals', 'Fees', "Request a reversal, e.g. a bounced cheque", reversalRequestBody],
  ['post', '/orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId/approve', 'Fees', "Approve", decisionOptional],
  ['post', '/orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId/reject', 'Fees', "Reject with a reason", decisionRequired],
  ['post', '/orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId/cancel', 'Fees', "Cancel before completion", cancelBody],
  ['post', '/orgs/:orgId/institutes/:instId/fee-payment-reversals/:reversalId/execute', 'Fees', "Execute an approved reversal; voids the receipt"],
  ['get', '/orgs/:orgId/institutes/:instId/fee-reports/day-book', 'Fees', "Day book: collection by mode"],
  ['get', '/orgs/:orgId/fee-reports/head-wise-collection', 'Fees', "Collection by fee head"],
  ['get', '/orgs/:orgId/institutes/:instId/fee-reports/outstanding', 'Fees', "Outstanding by session and batch"],
  ['get', '/orgs/:orgId/institutes/:instId/fee-reports/defaulters', 'Fees', "Accounts past their due date"],
  ['get', '/orgs/:orgId/institutes/:instId/fee-reports/drawer-reconciliation', 'Fees', "Drawer reconciliation"],
  ['get', '/orgs/:orgId/fee-reports/waiver-refund-register', 'Fees', "Register of waivers and refunds"],
  ['get', '/platform/plans/manage', 'Platform', "All plans, including inactive"],
  ['post', '/platform/plans', 'Platform', "Create: plans", planBody],
  ['patch', '/platform/plans/:planId', 'Platform', "Change the plan", planUpdate],
  ['post', '/platform/intakes', 'Platform', "Create: intakes", intakeBody],
  ['get', '/platform/intakes/:intakeId/history', 'Platform', "Date changes of an intake with their source orders"],
  ['patch', '/platform/intakes/:intakeId', 'Platform', "Change the intake", intakeUpdate],
  ['get', '/platform/normative-fees', 'Platform', "List normative fees"],
  ['post', '/platform/normative-fees', 'Platform', "Create: normative fees", normativeCapBody],
  ['patch', '/platform/normative-fees/:capId', 'Platform', "Change the normative fee", normativeCapUpdate],
  ['get', '/platform/reservation-rules', 'Platform', 'Reservation percentages of a state and year (state_id, admission_year)'],
  ['put', '/platform/reservation-rules', 'Platform', 'Replace the percentages of a state and year', reservationRulesBody],
  ['get', '/masters/admission-policy', 'Masters', 'How a state admits (state_id); policy is null where no rule is known'],
  ['get', '/platform/states', 'Platform', 'Every state with what is known about it'],
  ['put', '/platform/states/:stateId/policy', 'Platform', 'Set the admission rules of a state', statePolicyBody],
  ['get', '/platform/states/:stateId/trade-exceptions', 'Platform', 'Trades for which a state asks for more than DGT'],
  ['put', '/platform/states/:stateId/trade-exceptions/:tradeId', 'Platform', 'Set the entry rule of a state for a trade', tradeExceptionBody],
  ['delete', '/platform/states/:stateId/trade-exceptions/:tradeId', 'Platform', 'Remove the entry rule of a state for a trade'],
  ['post', '/platform/reservation-categories', 'Platform', 'Add a seat category of a state', categoryBody],
  ['patch', '/platform/reservation-categories/:rowId', 'Platform', 'Change a seat category', categoryUpdate],
  ['post', '/platform/horizontal-quotas', 'Platform', 'Add a quota of a state', quotaBody],
  ['patch', '/platform/horizontal-quotas/:rowId', 'Platform', 'Change a quota', quotaUpdate],
  ['post', '/platform/districts', 'Platform', 'Add a district', districtBody],
  ['patch', '/platform/districts/:rowId', 'Platform', 'Rename a district or set its LGD code', districtUpdate],
  ['put', '/platform/normative-fees/:capId/yearly/:feeYear', 'Platform', "Set the confirmed fee of one year", normativeYearlyBody],
];
for (const [method, route, tag, summary, schema] of routes) {
  const params = [...route.matchAll(/:(\w+)/g)].map((m) => idParam(m[1]!));
  const path = route.replace(/:(\w+)/g, '{$1}');
  const item = (paths[path] ??= params.length ? { parameters: params } : {}) as Json;
  const file = route.startsWith('/files/');
  item[method] = {
    tags: [tag], summary, security: file ? [] : secured,
    ...(file ? { parameters: [{ name: 'expires', in: 'query', required: true, schema: { type: 'integer' } }, { name: 'signature', in: 'query', required: true, schema: { type: 'string' } }] } : {}),
    ...(schema ? { requestBody: { ...body(schema), required: !schema.safeParse({}).success } } : {}),
    responses: file
      ? { '200': { description: 'The file' }, '403': err(['INVALID_SIGNATURE']), '404': err(['NOT_FOUND']) }
      : { ...ok(summary), ...(method === 'get' ? authErrors : writeErrors), ...(params.length ? { '404': err(['NOT_FOUND']) } : {}) },
  };
}

const spec = {
  openapi: '3.1.0',
  info: {
    title: 'ITI SaaS ERP API',
    version: '0.1.0',
    description: 'Phase 1. Generated by backend/scripts/gen-openapi.ts from the validation schemas. See docs/API.md for rules and error meanings.',
  },
  servers: [{ url: '/api', description: 'Behind Nginx' }, { url: 'http://localhost:3000', description: 'Local development' }],
  security: secured,
  tags: ['System', 'Auth', 'Platform', 'Organization', 'Institutes', 'Staff', 'Institute setup', 'Masters', 'Admissions', 'Attendance', 'Assessment and exam', 'Fees'].map((name) => ({ name })),
  paths,
  components: {
    securitySchemes: { bearer: { type: 'http', scheme: 'bearer', description: 'Token from POST /auth/login' } },
    schemas: {
      Error: {
        type: 'object', required: ['error'],
        properties: { error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string' }, message: { type: 'string' }, details: {} } } },
      },
      LoginResponse: {
        type: 'object',
        properties: {
          token: { type: 'string' }, expiresInHours: { type: 'integer' },
          user: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, userType: { type: 'string', enum: ['STAFF', 'STUDENT', 'PLATFORM'] } } },
        },
      },
      Role: {
        type: 'object',
        properties: { id: { type: 'integer' }, code: { type: 'string' }, name: { type: 'string' }, scope: { type: 'string', enum: ['ORGANIZATION', 'INSTITUTE'] }, custom: { type: 'boolean' }, permissions: { type: 'array', items: { type: 'string' } } },
      },
      Me: {
        type: 'object',
        properties: {
          user: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, userType: { type: 'string' }, mfaEnabled: { type: 'boolean' } } },
          memberships: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                membershipId: { type: 'integer' },
                organization: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, status: { type: 'string' } } },
                institute: { type: ['object', 'null'], properties: { id: { type: 'integer' }, name: { type: 'string' } } },
                role: { type: 'object', properties: { code: { type: 'string' }, name: { type: 'string' } } },
                permissions: { type: 'array', items: { type: 'string' }, description: 'Effective permissions of this membership (role grants plus GRANT, minus DENY overrides)' },
              },
            },
          },
        },
      },
    },
  },
};

const out = join(import.meta.dirname, '..', '..', 'docs', 'openapi.json');
writeFileSync(out, JSON.stringify(spec, null, 2) + '\n');
console.log(`${Object.keys(paths).length} paths -> docs/openapi.json`);
