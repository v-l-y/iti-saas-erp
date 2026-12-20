# Security and data protection

The ERP holds personal data of trainees (including minors), staff and payment records. This
document lists the controls in place and the ones still to build. It is not legal advice; have the
data-protection obligations that apply to you (for example India's Digital Personal Data
Protection Act, 2023 and its rules) reviewed by a qualified professional.

## In place (Phase 1A)

| Area | Control |
|---|---|
| Passwords | Argon2id (19 MiB, t=2); minimum 10 characters with a letter and a digit |
| Sessions | 32-byte random bearer token; only SHA-256 stored; 12-hour expiry; revoked on logout |
| Brute force | 5 failed logins per identifier in 15 minutes → locked for the window; every attempt logged |
| Tenant isolation | Composite foreign keys in the schema + `authorize()` on every organization route + tests |
| Least privilege | Role-based permissions; institute roles limited to their institute; DENY overrides |
| Invitations | Single-use, hashed token, 72-hour expiry, claimed atomically |
| Audit | Every change in `audit_logs` (who, what, before/after, IP, user agent, request id) in the same transaction |
| Input | Every body and parameter validated with Zod; SQL built with Kysely (parameterised) |
| Logs | Authorization header and passwords redacted |
| Money | DECIMAL only; posted rows immutable; idempotency keys on payments |

## Aadhaar and identity numbers

- Raw Aadhaar is never stored in ERP tables: only `aadhaar_vault_ref` and the last 4 digits.
- The vault (to build) keeps Aadhaar encrypted with a key outside the database, with access
  logged; it is used only for SIDH verification.
- Aadhaar must never appear in logs, `audit_logs`, `sidh_sync_log` payloads, exports or URLs.
- Consent before Aadhaar e-KYC is recorded (`trainee_verifications.consent_collected_at`); refusing
  Aadhaar/APAAR must not block verification (Non-Aadhaar path).

## To build (before going live)

- Aadhaar vault service and key management.
- Message worker that clears the invitation token from `notification_outbox.payload` once sent
  (until then the plain token sits in that row; restrict database access accordingly).
- Optional TOTP two-factor for ORG_ADMIN, PRINCIPAL and platform admins (`users.mfa_secret_enc` exists).
- Step-up re-authentication for sensitive actions (approvals, refunds) — `auth_sessions.step_up_until` exists.
- Rate limiting per IP at Nginx and in the API.
- Signed, short-lived URLs for files; virus scanning of uploads.
- Data export and deletion workflows for data-principal requests; retention rules per record type.
- Encrypted off-site backups and a tested restore procedure ([DEPLOYMENT.md](DEPLOYMENT.md)).
- Security headers (HSTS, CSP) at Nginx; dependency vulnerability scanning in CI.
- Incident response contact and breach-notification procedure.

## Reporting a vulnerability

Do not open a public issue. Email the maintainers (address to be added) with steps to reproduce.
