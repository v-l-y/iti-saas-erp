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
import { shiftBody, unitBody, unitUpdate } from '../src/routes/setup.js';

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
      responses: { ...ok('Invitation created; token returned only outside production', { type: 'object', properties: { invitationId: { type: 'integer' }, token: { type: 'string' } } }, '201'), ...writeErrors, '422': err(['VALIDATION', 'UNKNOWN_ROLE', 'ROLE_SCOPE']) },
    },
  },
  '/orgs/{orgId}/members/{membershipId}/revoke': {
    parameters: [org, idParam('membershipId')],
    post: { tags: ['Staff'], summary: 'Revoke a membership (not your own, not the last ORG_ADMIN)', description: 'Permission: members.manage at the membership scope. Expires pending invitations for the same person, role and scope.', security: secured, responses: { ...ok('Revoked'), ...authErrors, '404': err(['NOT_FOUND']), '409': err(['LAST_ADMIN']) } },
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
  '/orgs/{orgId}/institutes/{instId}/trade-units/{unitId}': {
    parameters: [org, inst, idParam('unitId')],
    patch: { tags: ['Institute setup'], summary: 'Edit a trade unit (same rules as create)', description: 'Permission: setup.manage', security: secured, requestBody: body(unitUpdate), responses: { ...ok('Updated'), ...writeErrors, '404': err(['NOT_FOUND']), '422': err(['VALIDATION', 'RULE_VIOLATION', 'SHIFT_NOT_ALLOWED', 'THIRD_SHIFT_DST_ONLY', 'UNIT_DE_AFFILIATED']) } },
  },
};

const masters: [string, string, Json[]][] = [
  ['/masters/states', 'states', []],
  ['/masters/districts', 'districts', [intQuery('state_id', 'Only this state')]],
  ['/masters/trades', 'trades', []],
  ['/masters/academic-sessions', 'sessions', []],
  ['/masters/intakes', 'intakes', [intQuery('session_id', 'Only this session')]],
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
