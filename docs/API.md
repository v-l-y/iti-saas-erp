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
| 403 | `NO_SUBSCRIPTION` | No live subscription |
| 403 | `PLAN_LIMIT` | Plan limit reached (e.g. number of institutes) |
| 404 | `NOT_FOUND` | Record not found in this organization |
| 404 | `INVITATION_INVALID` | Invitation unknown or already used |
| 409 | `DUPLICATE` | Unique key clash; `details.key` names it |
| 409 | `IN_USE` | Record referenced elsewhere |
| 410 | `INVITATION_EXPIRED` | Invitation past its expiry |
| 422 | `VALIDATION` | Input failed validation; `details` lists fields |
| 422 | `RULE_VIOLATION` | Database CHECK refused it; `details.constraint` names the rule |
| 422 | `INVALID_REFERENCE` | Referenced record missing in this organization |
| 422 | `TOO_LONG` | A value exceeds its column length |
| 422 | `ROLE_SCOPE` | Organization role given an institute, or institute role without one |
| 422 | `UNKNOWN_PLAN` / `UNKNOWN_ROLE` / `UNKNOWN_TRADE` | Unknown code or id |
| 422 | `SHIFT_NOT_ALLOWED` | SIDH shift 6/7/8 on a trade that is not 6-month |
| 422 | `INVALID_TIME` | Shift ends before it starts |
| 422 | `WEAK_PASSWORD` | Under 10 characters, or no letter or digit |
| 422 | `NOTHING_TO_UPDATE` | PATCH with no fields |
| 429 | `TOO_MANY_ATTEMPTS` | 5 failed logins in 15 minutes |

The `constraint` names map to rules in [REGULATORY_COMPLIANCE.md](REGULATORY_COMPLIANCE.md) and the schema.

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
      "institute": null, "role": { "code": "ORG_ADMIN", "name": "Organization administrator" } }
  ]
}
```

### POST /auth/invitations/accept
```json
{ "token": "<from the invitation message>", "name": "Ravi Kumar", "password": "…" }
```
Creates the user (or reuses one with the same email/mobile, whose current password must then be
given) and activates the membership. Response `{ "userId": 9, "organizationId": 2 }`.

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

## Organization

| Method | Path | Permission | Body / notes |
|---|---|---|---|
| GET | `/orgs/:orgId` | `org.view` | Organization + live subscription |
| PATCH | `/orgs/:orgId` | `org.manage` | Any of the profile fields |
| GET | `/orgs/:orgId/members?institute_id=` | `members.view` | Org-wide admins see all; others see their institutes |
| POST | `/orgs/:orgId/invitations` | `members.manage` at the role's scope | `{ email?, mobile?, role_code, institute_id? }` |
| POST | `/orgs/:orgId/members/:membershipId/revoke` | `members.manage` | Cannot revoke yourself |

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

Shift: `{ "code": "S1", "name": "Shift 1", "start_time": "08:00", "end_time": "13:00" }`

Trade unit (ITSU):
```json
{
  "cts_trade_id": 1, "shift_id": 1, "sidh_shift_no": 1, "unit_no": 1,
  "affiliation_body": "NCVT", "training_mode": "REGULAR", "sanctioned_seats": 20,
  "affiliation_order_ref": "DGT order ...", "affiliated_from": "2022-08-01"
}
```
Refused by the database: third shift outside DST (`chk_tu_third_shift_dst`), unit outside 1–40,
SIDH shift other than 1/2/3/6/7/8; by the API: shift 6/7/8 on a non-6-month trade.

## Masters (any signed-in user)

| Path | Query |
|---|---|
| `/masters/states` | — |
| `/masters/districts` | `state_id` |
| `/masters/trades` | — |
| `/masters/academic-sessions` | — |
| `/masters/intakes` | `session_id` |
| `/masters/reservation-categories` | `state_id` (includes central ones) |
| `/masters/normative-fees` | `state_id` (includes the DGT norm) |

## Health

`GET /health` → `{ "status": "ok" }` when the database answers.
