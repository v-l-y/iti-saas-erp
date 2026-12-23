# Security and data protection

The ERP holds personal data of trainees (including minors), staff and payment records. This
document lists the controls in place and what is still open. It is not legal advice; have the
data-protection obligations that apply to you (for example India's Digital Personal Data
Protection Act, 2023 and its rules) reviewed by a qualified professional.

## In place

| Area | Control |
|---|---|
| Passwords | Argon2id (19 MiB, t=2); minimum 10 characters with a letter and a digit |
| Password reset | Single-use hashed token by email/SMS, 60 minutes, 3 an hour; the same answer for unknown logins; ends all sessions |
| Two people for money | Whoever requests a waiver, adjustment, refund or reversal cannot approve it; whoever does both (settlement) cannot pay it out |
| Sessions | 32-byte random bearer token; only SHA-256 stored; 12-hour expiry; revoked on logout |
| Brute force | Locked for 15 minutes after 5 failures from one address or 20 from any addresses for one login; a correct sign-in from an address starts its count again; applies to sign-in and to invitation acceptance; every attempt logged (pruned by the worker) |
| Tenant isolation | Composite foreign keys in the schema + `authorize()` on every organization route + tests |
| Least privilege | Role-based permissions; institute roles limited to their institute; DENY overrides |
| Invitations | Single-use, hashed token, 72-hour expiry, claimed atomically; refused for suspended organizations and disabled accounts; cannot undo a later revocation (pending invitations expire on revoke) |
| Administrators | The last active ORG_ADMIN of an organization cannot be revoked |
| Client IP | `X-Forwarded-For` trusted only from `TRUST_PROXY` (default loopback = Nginx on the same server), so IPs in audit and lock records cannot be forged |
| Audit | Every change in `audit_logs` (who, what, before/after, IP, user agent, request id) in the same transaction; refused permissions logged as `PERMISSION_DENIED` |
| Input | Every body and parameter validated with Zod; SQL built with Kysely (parameterised) |
| Logs | Authorization header and passwords redacted |
| Money | DECIMAL only; posted rows immutable; idempotency keys on payments |
| Two-step sign-in | Optional for everyone (**My account**): 6-digit code of an authenticator app, each works once, wrong ones count towards the lock. Keys encrypted with `MFA_SECRET_KEY` (AES-256-GCM) |
| Password again | Approving and paying out money, reversals, settlement, roles and permissions, status of a customer, export and erasure of a person: needed when the password is older than 15 minutes |
| Request limits | Nginx: 20 a second per address; API: 1200 a minute, 60 for sign-in and reset |
| Uploads | Only PDF and images, checked by content; signed links that expire; scan with ClamAV when `CLAMAV_ADDRESS` is set |
| Browser | HSTS, Content-Security-Policy, no framing (`deploy/nginx.conf`) |
| Backups | Second copy encrypted by the rclone "crypt" remote ([DEPLOYMENT.md](DEPLOYMENT.md) section 6); restore checked every week |
| Dependencies | `npm audit` for both parts in CI, failing on high and critical |

## Aadhaar and identity numbers

- Raw Aadhaar is never stored: the ERP asks only for the last 4 digits. So no Aadhaar vault is needed. If SIDH ever
  needs the full number from the ERP, build the vault first (encrypted, key outside the database, access logged);
  `students.aadhaar_vault_ref` is reserved for it.
- An uploaded Aadhaar card is a document like others. Ask for a masked copy (first 8 digits hidden).
- Aadhaar must never appear in logs, `audit_logs`, `sidh_sync_log` payloads or URLs.
- Consent before Aadhaar e-KYC is recorded (`trainee_verifications.consent_collected_at`); refusing
  Aadhaar/APAAR must not block verification (Non-Aadhaar path).

## Requests of a person about their data

Students screen, organization administrator only:

- **Download all data**: one JSON file with every record of the person. The file of each document can be opened there too.
- **Erase data**: for a person who was never enrolled and has no open application. Name, contact, documents and
  qualifications go; the application number stays without a person. Database backups made before go after `BACKUP_KEEP_DAYS`, the second
  copy as the storage provider's rule says. Copied documents are never removed by the backup, so delete the folder
  `BACKUP_DIR/uploads/<organization id>/<student id>` by hand, here and in the second copy.
- For a trainee, erasure is refused: admission, training, exam and fee records must be kept.
- Corrections: edit the student.

| Record | Kept |
|---|---|
| Admission, training, exam, certificate, fee and audit records | Not deleted by the system. The period needs a decision with DET and a legal adviser |
| Sign-in attempts, ended sessions, sent messages | `LOG_RETENTION_DAYS` (400), then deleted by the worker |
| Backups | `BACKUP_KEEP_DAYS` (30) |

## Rules to know (checked on 23.12.2026; take legal advice)

- DPDP Rules, 2025: notified on 14.11.2025 with 18 months for most duties; inform affected persons of a breach without
  delay; answer requests of persons within 90 days; consent of a parent for children, with exemptions for education
  ([PIB](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf)).
- CERT-In directions of 28.04.2022: report cyber incidents within 6 hours
  ([summary](https://www.mondaq.com/india/it-and-internet/1270332/6-hours-to-report-cyber-incidents-to-cert-in)).

The steps for an incident are in [RUNBOOK.md](RUNBOOK.md) section 10.

## Still open (needs people, not code)

- Name and phone of the person who answers for incidents and data requests; put them in the runbook and the notice to trainees.
- Legal review of retention, the notice to trainees and parents, and the contract between you and each ITI.
- An outside security test before real data of many ITIs.
- Everyone who approves money or manages roles turns on two-step sign-in.

## Reporting a vulnerability

Do not open a public issue. Email the maintainers (address to be added) with steps to reproduce.
