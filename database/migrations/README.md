# Migrations

Forward-only SQL scripts for databases created from an earlier `schema.sql`, named
`NNNN_description.sql` and applied in order (written for MySQL 8). A database created from the
current `schema.sql` already includes every migration and records them in `schema_migrations`, so
`SELECT name FROM schema_migrations` always shows what is applied: run only the files missing from it.
See ../../CONTRIBUTING.md.

| File | Change |
|---|---|
| `0001_district_belongs_to_state.sql` | A district must belong to the state on the same row (organizations, institutes, students, DST MoUs) |
| `0002_review_fixes.sql` | Session FK on `trade_subjects`, 1–60 seats per trade unit, one reservation % per state/year/category |
| `0003_reuse_cancelled_admission_numbers.sql` | A rejected or cancelled admission frees its ITICAT roll and state registration numbers |
| `0004_admission_eligibility.sql` | Class 10 subjects of students and the subject rule of trades. **Apply before starting the new API** |
| `0005_reuse_cancelled_certificate_numbers.sql` | A cancelled certificate frees its number for the duplicate copy |
| `0006_subscription_billing.sql` | GST invoice details, reasons for cancelled invoices and payments, user limit. **Apply before starting the new API** |
| `0007_notification_rules.sql` | Automatic messages per institute (off until turned on). **Apply before starting the new API** |
| `0008_transfer_rules.sql` | First day of an extended admission period, after which no change of ITI is allowed; the PRN moves on with a transfer. **Apply before starting the new API** |
| `0009_two_step_sign_in.sql` | Two-step sign-in; audit rows can only name an institute of the same organization. **Apply before starting the new API** |
| `0010_fee_limit_and_practical_fee.sql` | The normative fee grows by 5% of the base amount a year from 2024; a practical exam fee of 0 can be recorded. **Apply before starting the new API** |
| `0011_nsqf_half_levels.sql` | NSQF levels in halves (2.5, 3.5, 4.5), as in DGT's trade list |
| `0012_all_india.sql` | Admission rules per State, LGD codes of districts, seats and counselling rounds of other States. **Apply before starting the new API**, then run `npm run db:masters` |
| `0020_reports_permission.sql` | Fee reports ask for `reports.view`; roles a customer made keep them |

`npm run db:migrate` in `backend/` applies the missing files, except those whose header asks for a check first.
