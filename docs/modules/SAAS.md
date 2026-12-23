# Module: SaaS platform and billing

Status: onboarding implemented (Phase 1A); billing screens and invoices planned for Phase 3.

## Onboarding (implemented)

1. Platform admin calls `POST /platform/organizations` with the plan (seed `003` adds a TRIAL
   plan; add the real plans under Masters).
2. The organization is created as TRIAL (plan with trial days) or ACTIVE, with a subscription that
   snapshots price, cycle and limits.
3. An ORG_ADMIN invitation is queued in `notification_outbox` and sent by the message worker.
4. The administrator accepts it, signs in, creates institutes (within `max_institutes`) and invites staff.

## Renewal (implemented)

A platform admin presses **Renew** in the customer list and chooses the plan. An organization that is not
renewed becomes read-only when its trial ends, or `SUBSCRIPTION_GRACE_DAYS` (7) after its paid period ends.
Invoices and online payment are not built yet; enter the payment reference by hand.

## Subscription states

```mermaid
stateDiagram-v2
  [*] --> TRIALING
  [*] --> ACTIVE
  TRIALING --> ACTIVE: payment
  TRIALING --> EXPIRED: trial ends unpaid
  ACTIVE --> PAST_DUE: invoice overdue
  PAST_DUE --> ACTIVE: paid
  PAST_DUE --> CANCELLED
  ACTIVE --> CANCELLED
```

Only one live subscription (TRIALING/ACTIVE/PAST_DUE) per organization (database-enforced). When an
organization is SUSPENDED or CANCELLED, the API allows reads only.

## Limits and features

- `plans.max_institutes` and `max_students` (snapshotted on the subscription) are enforced; `max_students`
  counts trainees under training and is checked at enrollment. `max_users` is not enforced yet.
- `plan_features` switch modules (e.g. EXAM, CERTIFICATE, SMS) and hold numeric limits.
- `organization_usage_snapshots` records daily counts for limit checks and usage reports.

## Invoicing (planned)

`subscription_invoices` with GST split (CGST/SGST for intra-state, IGST for inter-state, based on
the platform's and customer's GST state codes), platform-wide invoice series, and
`subscription_payments` from a payment gateway or bank transfer. The database checks that
total = subtotal + taxes.
