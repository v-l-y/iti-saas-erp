# Module: SaaS platform and billing

Status: implemented. Online payment is not built: it needs an account with a payment gateway.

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
**Issue invoice** in the same form is the usual way (see Invoicing). **Renew** gives the paid period at once, without an
invoice, for example after a promise or for a free plan.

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

- The limits are copied from the plan to the subscription and enforced: `max_institutes`, `max_students` (trainees under
  training, checked at enrollment) and `max_users` (staff logins and open invitations; a second role for the same
  person needs no further login).
- `plan_features` switch whole modules: `FEES`, `TRAINING`, `EXAM`, `COMPLIANCE`. A module is on unless its row is
  switched off. A module that is off stays readable, but takes no changes (`FEATURE_NOT_IN_PLAN`).
- The worker records one usage figure per organization and Indian calendar day in `organization_usage_snapshots`. The
  organization sees its usage and limits on its own page.

## Invoicing (implemented)

1. Set the seller once on the server: `PLATFORM_LEGAL_NAME`, `PLATFORM_ADDRESS`, and with GST registration also
   `PLATFORM_GSTIN` and `PLATFORM_SAC_CODE`. **Have an accountant confirm the SAC code, the rate and the invoice
   text before the first real invoice.** Without a GSTIN no GST is added and the paper says "Invoice", not "Tax invoice".
2. The platform team issues the invoice for the next period: numbers run without gaps per financial year, such as
   `INV/26-27/00001` (16 characters, the most GST allows). The plan price is without GST. CGST and SGST inside the
   state of the seller, IGST for another state; the state of the customer comes from its GSTIN, else from its address.
   The customer gets a message and sees and prints the invoice on its Organization page.
3. Record the money as it arrives; part payments are possible. The payment that completes the invoice starts the paid
   period with the price and limits of the plan.
4. A bounced cheque or a wrong entry is cancelled with a reason. The invoice is then open again; the paid period
   stays, so suspend the organization if needed. An unpaid invoice can be cancelled with a reason; its number stays used.

One organization has at most one unpaid invoice. With `BILLING_AUTO_INVOICE=true` the worker issues the renewal
invoice itself, `RENEWAL_REMINDER_DAYS` before the paid period ends. It is off by default.

## Suspend, reactivate, close (implemented)

**Status** in the customer list. Suspending and closing need a reason, which the organization sees. Both keep the data
readable. Closing also ends the subscription.
