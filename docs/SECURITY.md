# Security and data protection

The ERP holds personal data of trainees (including minors), staff and payment records. This
document lists the controls in place and the ones still to build. It is not legal advice; have the
data-protection obligations that apply to you (for example India's Digital Personal Data
Protection Act, 2023 and its rules) reviewed by a qualified professional.

## In place (Phase 1A)

| Area | Control |
|---|---|
| Passwords | Argon2id (19 MiB, t=2); minimum 10 characters with a letter and a digit |
| Password reset | Single-use hashed token by email/SMS, 60 minutes, 3 an hour; the same answer for unknown logins; ends all sessions |
| Two people for money | Whoever requests a waiver, adjustment, refund or reversal cannot approve it; whoever does both (settlement) cannot pay it out |
| Sessions | 32-byte random bearer token; only SHA-256 stored; 12-hour expiry; revoked on logout |
| Brute force | Locked for 15 minutes after 5 failures from one address or 20 from any addresses for one login; applies to sign-in and to invitation acceptance; every attempt logged (prune with the runbook) |
| Tenant isolation | Composite foreign keys in the schema + `authorize()` on every organization route + tests |
| Least privilege | Role-based permissions; institute roles limited to their institute; DENY overrides |
| Invitations | Single-use, hashed token, 72-hour expiry, claimed atomically; refused for suspended organizations and disabled accounts; cannot undo a later revocation (pending invitations expire on revoke) |
| Administrators | The last active ORG_ADMIN of an organization cannot be revoked |
| Client IP | `X-Forwarded-For` trusted only from `TRUST_PROXY` (default loopback = Nginx on the same server), so IPs in audit and lock records cannot be forged |
| Audit | Every change in `audit_logs` (who, what, before/after, IP, user agent, request id) in the same transaction; refused permissions logged as `PERMISSION_DENIED` |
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
- Optional TOTP two-factor for ORG_ADMIN, PRINCIPAL and platform admins (`users.mfa_secret_enc` exists).
- Step-up re-authentication for sensitive actions (approvals, refunds) — `auth_sessions.step_up_until` exists.
- General request rate limiting at Nginx and in the API (only sign-in attempts are limited today).
- Integrity of `audit_logs.institute_id` (no foreign key yet; only the API writes it).
- Virus scanning of uploads. (Built: signed, short-lived file links; only PDF and image files, checked by content.)
- Data export and deletion workflows for data-principal requests; retention rules per record type.
- Encryption of the off-site copy of the backups; the backup and restore check are scripted ([DEPLOYMENT.md](DEPLOYMENT.md)).
- Security headers (HSTS, CSP) at Nginx; dependency vulnerability scanning in CI.
- Incident response contact and breach-notification procedure.

## Reporting a vulnerability

Do not open a public issue. Email the maintainers (address to be added) with steps to reproduce.
