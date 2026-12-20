/**
 * Generate docs/openapi.json from the request schemas the API actually validates with.
 *   npm run docs:openapi
 * Request bodies come from the exported Zod schemas, so the spec cannot drift from validation.
 * Responses are described here; keep them in step when a route's output changes.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { acceptBody, loginBody } from '../src/auth/routes.js';
import { createInstitute, updateInstitute } from '../src/routes/institutes.js';
import { inviteBody } from '../src/routes/members.js';
import { createOrg, updateOrg } from '../src/routes/organizations.js';
import { cycleBody, cycleUpdate, sessionBody, sessionUpdate, subjectBody, subjectUpdate, tradeBody, tradeUpdate } from '../src/routes/platform-masters.js';
import { overrideBody, roleBody, roleUpdateBody } from '../src/routes/roles.js';
import { seatMatrixBody, shiftBody, unitBody, unitUpdate } from '../src/routes/setup.js';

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
      responses: { ...ok('Session created', { $ref: '#/components/schemas/LoginResponse' }), '401': err(['INVALID_LOGIN']), '429': err(['TOO_MANY_ATTEMPTS']), '422': err(['VALIDATION']) },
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
  ['/masters/normative-fees', 'normativeFees', [intQuery('state_id', 'This state plus the DGT norm')]],
];
for (const [path, key, params] of masters) {
  paths[path] = { get: { tags: ['Masters'], summary: `List ${key}`, security: secured, parameters: params, responses: { ...ok(key, listOf(key)), '401': err(['UNAUTHORIZED']) } } };
}

const spec = {
  openapi: '3.1.0',
  info: {
    title: 'ITI SaaS ERP API',
    version: '0.1.0',
    description: 'Phase 1A. Generated by backend/scripts/gen-openapi.ts from the validation schemas. See docs/API.md for rules and error meanings.',
  },
  servers: [{ url: '/api', description: 'Behind Nginx' }, { url: 'http://localhost:3000', description: 'Local development' }],
  security: secured,
  tags: ['System', 'Auth', 'Platform', 'Organization', 'Institutes', 'Staff', 'Institute setup', 'Masters'].map((name) => ({ name })),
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
          user: { type: 'object', properties: { id: { type: 'integer' }, name: { type: 'string' }, userType: { type: 'string' } } },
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
