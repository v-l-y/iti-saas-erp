# API reference (Phase 1)

Machine-readable spec: [openapi.json](openapi.json) (OpenAPI 3.1, generated from the request validation
schemas by `npm run docs:openapi`).

Base URL: `https://<host>/api` in production (Nginx forwards `/api` to the API), `http://localhost:3000` locally.
All bodies are JSON. Authenticated calls send `Authorization: Bearer <token>`.

## Errors

Every error has the same shape:

```json
{ "error": { "code": "RULE_VIOLATION", "message": "The data breaks a business rule", "details": { "constraint": "chk_tu_third_shift_dst" } } }
```

| HTTP | Code | Meaning |
|---|---|---|
| 401 | `UNAUTHORIZED` | No or expired session |
| 401 | `INVALID_LOGIN` | Wrong login or password (also when accepting an invite with a wrong existing password) |
| 403 | `FORBIDDEN` | Signed in, but no permission or no role in that organization/institute |
| 403 | `ORGANIZATION_READ_ONLY` | Organization suspended or cancelled; only reads allowed |
| 403 | `NO_SUBSCRIPTION` | No live, unexpired subscription; organization writes only (reads still work) |
| 403 | `PLAN_LIMIT` | Plan limit reached (e.g. number of institutes) |
| 403 | `CANNOT_GRANT` | Tried to give (by role, custom role or override) a permission you do not hold yourself |
| 403 | `USER_NOT_ACTIVE` | The invited person's account is disabled or is not a staff account |
| 404 | `NOT_FOUND` | Record not found in this organization |
| 404 | `INVITATION_INVALID` | Invitation unknown or already used |
| 409 | `DUPLICATE` | Unique key clash; `details.key` names it |
| 409 | `IN_USE` | Record referenced elsewhere |
| 409 | `LAST_ADMIN` | Revoking this membership would leave the organization without an active ORG_ADMIN |
| 409 | `ROLE_IN_USE` | A custom role is assigned to staff or has pending invitations, so it cannot be deleted |
| 409 | `INVITATION_SUPERSEDED` | The access was revoked after this invitation was sent |
| 410 | `INVITATION_EXPIRED` | Invitation past its expiry |
| 422 | `VALIDATION` | Input failed validation (including unknown fields on PATCH and impossible dates); `details` lists fields |
| 422 | `RULE_VIOLATION` | Database CHECK refused it; `details.constraint` names the rule |
| 422 | `INVALID_REFERENCE` | Referenced record missing in this organization |
| 422 | `TOO_LONG` | A value exceeds its column length |
| 422 | `INVALID_VALUE` | A value is not valid for its column (e.g. out of range) |
| 422 | `THIRD_SHIFT_DST_ONLY` | Third-shift unit (SIDH shift 3, and 8 by default) outside DST mode |
| 422 | `UNIT_DE_AFFILIATED` | A de-affiliated trade unit cannot be reactivated |
| 422 | `DUPLICATE_UNIT` | Seat matrix has more than one row for the same trade unit |
| 422 | `UNKNOWN_TRADE_UNIT` | Seat-matrix unit does not exist in this institute |
| 422 | `MATRIX_ABOVE_SANCTIONED` | Seat-matrix seats exceed the unit's sanctioned seats |
| 422 | `MATRIX_NO_INSTRUCTOR` | Seat-matrix seats need at least one mapped instructor |
| 422 | `UNKNOWN_SESSION` | Seat-matrix academic session does not exist |
| 422 | `UNKNOWN_PERMISSION` | A permission code that does not exist |
| 422 | `DUPLICATE_OVERRIDE` | The same permission listed twice in one override request |
| 422 | `ADMIN_OVERRIDE` | Overrides cannot be set on an ORG_ADMIN membership; give another role instead |
| 422 | `ROLE_SCOPE` | Organization role given an institute, or institute role without one |
| 422 | `UNKNOWN_PLAN` / `UNKNOWN_ROLE` / `UNKNOWN_TRADE` | Unknown code or id |
| 422 | `SHIFT_NOT_ALLOWED` | SIDH shift 6/7/8 on a trade that is not 6-month |
| 422 | `INVALID_TIME` | Shift ends before it starts |
| 422 | `WEAK_PASSWORD` | Under 10 characters, or no letter or digit |
| 422 | `NOTHING_TO_UPDATE` | PATCH with no fields |
| 429 | `TOO_MANY_ATTEMPTS` | 5 failed sign-ins from one address, or 20 from any addresses, for one login within 15 minutes (login and invitation acceptance) |

The `constraint` names map to rules in [REGULATORY_COMPLIANCE.md](REGULATORY_COMPLIANCE.md) and the schema.

Organization writes (anything other than `*.view`) need a live subscription that has not expired:
`TRIALING` while `trial_ends_at` is in the future, or `ACTIVE`/`PAST_DUE` while `current_period_end`
is today or later. Otherwise they return `403 NO_SUBSCRIPTION`. Reads stay available, and
platform-administrator routes are not tied to an organization subscription.

## Authentication

### POST /auth/login
```json
{ "login": "admin@example.in", "password": "..." }
```
`login` is an email or a 10-digit mobile. Response:
```json
{ "token": "…", "expiresInHours": 12, "user": { "id": 7, "name": "Org Admin", "userType": "STAFF" } }
```

### POST /auth/logout
Ends the current session. `204`.

### GET /auth/me
```json
{
  "user": { "id": 7, "name": "Org Admin", "userType": "STAFF" },
  "memberships": [
    { "membershipId": 3, "organization": { "id": 2, "name": "Shiksha Society", "status": "ACTIVE" },
      "institute": null, "role": { "code": "ORG_ADMIN", "name": "Organization administrator" },
      "permissions": ["audit.view", "fees.approve", "..."] }
  ]
}
```
`permissions` is the effective list for that membership: the role's permissions plus `GRANT`
overrides, minus `DENY` overrides. The web app shows or hides actions from it; the API still checks.

### POST /auth/invitations/accept
```json
{ "token": "<from the invitation message>", "name": "Ravi Kumar", "password": "…" }
```
Creates the user (or reuses one with the same email/mobile, whose current password must then be
given; wrong passwords count towards the sign-in lock) and activates the membership. Refused for a
suspended or cancelled organization, a disabled account, or when the access was revoked after the
invitation was sent. Response `{ "userId": 9, "organizationId": 2 }`.

## Platform (platform administrators only)

### POST /platform/organizations
```json
{
  "code": "shiksha-society",
  "legal_name": "Shiksha Seva Society", "display_name": "Shiksha Society", "org_type": "SOCIETY",
  "pan": "ABCDE1234F", "state_id": 4, "contact_mobile": "9876543210",
  "plan_code": "TRIAL",
  "admin": { "email": "admin@shiksha.in" }
}
```
Creates the organization, its subscription (trial when the plan has trial days) and an ORG_ADMIN
invitation. Response `201 { "organizationId": 2, "invitation": { "invitationId": 5, "token": "…" } }`
(the token is returned only outside production; in production it is sent by the outbox worker).

### GET /platform/organizations
All organizations with plan and subscription status.

### GET /platform/plans
Active plans with billing cycle, price, limits and trial days. The onboarding form reads this list.

## Organization

| Method | Path | Permission | Body / notes |
|---|---|---|---|
| GET | `/orgs/:orgId` | `org.view` | Organization + live subscription |
| PATCH | `/orgs/:orgId` | `org.manage` | Any of the profile fields |
| GET | `/orgs/:orgId/members?institute_id=` | `members.view` | Org-wide admins see all; others see their institutes |
| POST | `/orgs/:orgId/invitations` | `members.manage` at the role's scope | `{ email?, mobile?, role_code, institute_id? }` |
| POST | `/orgs/:orgId/members/:membershipId/revoke` | `members.manage` | Not yourself, not the last active ORG_ADMIN; expires that person's pending invitations for the same role |
| GET | `/orgs/:orgId/roles?institute_id=` | `members.view` | `{ roles: [{ id, code, name, scope, custom, permissions }], permissions: [{ code, module, description }] }` |
| POST | `/orgs/:orgId/roles` | `members.manage` org-wide | `{ code, name, scope: ORGANIZATION\|INSTITUTE, permissions[], base_role_code? }`; built-in codes reserved |
| PATCH | `/orgs/:orgId/roles/:roleId` | `members.manage` org-wide | `{ name?, permissions? }`; custom roles only (built-in → 404) |
| DELETE | `/orgs/:orgId/roles/:roleId` | `members.manage` org-wide | `204`; refused while assigned or invited (`ROLE_IN_USE`) |
| GET | `/orgs/:orgId/members/:membershipId/permissions` | `members.view` | `{ overrides: [{ permission_code, effect }] }` |
| PUT | `/orgs/:orgId/members/:membershipId/permissions` | `members.manage` org-wide | `{ overrides: [{ permission_code, effect: GRANT\|DENY }] }` replaces all; not on yourself or an ORG_ADMIN |

The invite form, custom roles and `GRANT` overrides all follow one rule: **you can only give
permissions you hold yourself** (`403 CANNOT_GRANT`). Removing a permission is always allowed.

## Institutes

| Method | Path | Permission |
|---|---|---|
| GET | `/orgs/:orgId/institutes` | `institute.view` (org-wide) or any role in the institute |
| POST | `/orgs/:orgId/institutes` | `institute.manage`, within the plan limit |
| GET | `/orgs/:orgId/institutes/:instId` | `institute.view` |
| PATCH | `/orgs/:orgId/institutes/:instId` | `institute.manage` |

Create body (`state_id` and `district_id` come from `/masters/states` and `/masters/districts`; the
district must belong to that state, otherwise `422 INVALID_REFERENCE` with constraint `fk_inst_district`):
```json
{
  "official_name": "Govt ITI Patna", "mis_code": "GR10000032", "ownership": "GOVT",
  "address_line": "Main Road", "village_city": "Patna", "district_id": 26, "state_id": 4, "pin_code": "800001",
  "affiliation_granted_on": "2022-08-01", "affiliation_valid_until": "2028-07-31"
}
```

## Institute setup

| Method | Path | Permission |
|---|---|---|
| GET / POST | `/orgs/:orgId/institutes/:instId/shifts` | `setup.view` / `setup.manage` |
| GET / POST | `/orgs/:orgId/institutes/:instId/trade-units` | `setup.view` / `setup.manage` |
| PATCH | `/orgs/:orgId/institutes/:instId/trade-units/:unitId` | `setup.manage` |
| GET / PUT | `/orgs/:orgId/institutes/:instId/seat-matrix` | `setup.view` / `setup.manage` |

Shift: `{ "code": "S1", "name": "Shift 1", "start_time": "08:00", "end_time": "13:00" }`

Trade unit (ITSU):
```json
{
  "cts_trade_id": 1, "shift_id": 1, "sidh_shift_no": 1, "unit_no": 1,
  "affiliation_body": "NCVT", "training_mode": "REGULAR", "sanctioned_seats": 20,
  "affiliation_order_ref": "DGT order ...", "affiliated_from": "2022-08-01"
}
```
The same rules apply on create and PATCH. Refused by the API: shift 6/7/8 on a non-6-month trade
(`SHIFT_NOT_ALLOWED`), third shift outside DST (`THIRD_SHIFT_DST_ONLY`; codes from
`THIRD_SHIFT_SIDH_CODES`, default 3 and 8), reviving a de-affiliated unit (`UNIT_DE_AFFILIATED`). Refused by the
database as a backstop: shift 3 outside DST (`chk_tu_third_shift_dst`), unit outside 1–40, seats outside 1–60.
`mis_code` and `cts_trade_id` cannot be changed; unknown fields are refused.

Seat matrix (SIDH seats and approved instructors per trade unit, one academic session):
```json
{
  "academic_session_id": 1,
  "rows": [{ "trade_unit_id": 1, "seats_in_matrix": 20, "mapped_instructors": 2 }]
}
```
PUT replaces the matrix of that session (rows left out are removed). Refused: a unit of another
institute (`UNKNOWN_TRADE_UNIT`), two rows for one unit (`DUPLICATE_UNIT`), seats above the
sanctioned seats (`MATRIX_ABOVE_SANCTIONED`), seats without an approved instructor
(`MATRIX_NO_INSTRUCTOR`), an unknown session (`UNKNOWN_SESSION`). Each save is audited
(`SEAT_MATRIX_SAVED`).

## Masters (any signed-in user)

| Path | Query |
|---|---|
| `/masters/states` | — |
| `/masters/districts` | `state_id` |
| `/masters/trades` | — |
| `/masters/trade-subjects` | `trade_id` |
| `/masters/academic-sessions` | — |
| `/masters/intakes` | `session_id` |
| `/masters/exam-cycles` | — |
| `/masters/reservation-categories` | `state_id` (includes central ones) |
| `/masters/normative-fees` | `state_id` (includes the DGT norm) |

## Platform masters (platform administrators)

Only a platform administrator can change the global lists. Every change is written to the audit log.

| Method | Path | Body |
|---|---|---|
| POST | `/platform/trades` | trade fields, see below |
| PATCH | `/platform/trades/:tradeId` | any field except the id; unknown fields are refused |
| POST | `/platform/trade-subjects` | subject fields, see below |
| PATCH | `/platform/trade-subjects/:subjectId` | any field except `cts_trade_id` |
| POST | `/platform/academic-sessions` | `{ "session_year": 2027, "session_code": "S27", "label": "2027-28" }` |
| PATCH | `/platform/academic-sessions/:sessionId` | any of `session_year`, `session_code`, `label` |
| POST | `/platform/exam-cycles` | cycle fields, see below |
| PATCH | `/platform/exam-cycles/:cycleId` | any field except the id |

Trade:
```json
{
  "dgt_trade_code": "ELEC", "name": "Electrician", "trade_type": "ENGINEERING",
  "duration_months": 24, "min_qualification": "10TH", "seats_per_unit": 20, "min_age_years": 14
}
```
`duration_months` is 6, 12 or 24; `min_age_years` defaults to 14 and `status` to `ACTIVE`. A trade
that still has units on SIDH shift 6, 7 or 8 cannot be changed away from a 6-month duration
(`422 SHIFT_NOT_ALLOWED`).

Trade subject:
```json
{
  "cts_trade_id": 1, "course_year": 1, "subject_code": "TT1", "name": "Trade Theory 1",
  "assessment_type": "TRADE_THEORY", "max_marks": 100, "pass_marks": 33
}
```
Refused: an unknown trade (`UNKNOWN_TRADE`), pass marks above maximum marks (`RULE_VIOLATION`,
constraint `chk_subject_marks`), the same subject code twice in one trade and year (`DUPLICATE`).

Exam cycle:
```json
{
  "code": "AITT-2027-07-MAINS", "name": "AITT Mains 2027", "cycle_type": "MAINS",
  "eligibility_entry_start": "2027-04-01", "eligibility_entry_end": "2027-04-30",
  "min_attendance_pct": 80, "min_fa_pct": 60, "cbt_fee_per_trainee": 213,
  "source_order_reference": "DGT-15013/2027"
}
```
Refused (`RULE_VIOLATION`): an entry window that ends before it starts (`chk_ec_entry`), an exam window in
the wrong order (`chk_ec_exam`), a makeup limit above the minimum attendance (`chk_ec_pct`).

## Health

`GET /health` → `{ "status": "ok" }` when the database answers.
