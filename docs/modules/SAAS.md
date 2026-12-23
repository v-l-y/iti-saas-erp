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
  TRIALING --> ACTIVE: renewed or invoice paid
  TRIALING --> EXPIRED: trial over
  ACTIVE --> PAST_DUE: paid period over
  PAST_DUE --> ACTIVE: renewed or invoice paid
  PAST_DUE --> EXPIRED: grace days over
  EXPIRED --> ACTIVE: renewed or invoice paid (new row)
  TRIALING --> CANCELLED: organization closed
  ACTIVE --> CANCELLED: organization closed
  PAST_DUE --> CANCELLED: organization closed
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

## Messages to people (implemented)

The worker sends what is queued in `notification_outbox`: email through `SMTP_URL`, SMS and WhatsApp through the gateway at
`SMS_WEBHOOK_URL`. The gateway receives `{ to, message, channel, templateCode, variables }`. **Indian SMS needs a sender
ID and templates registered on DLT**; the provider maps `templateCode` and `variables` to the registered template.

Each institute switches its automatic messages on under **Messages** (`setup.manage`). Everything is off at first, and
a channel can be chosen only when the server is set up for it (`CHANNEL_NOT_CONFIGURED`).

| Rule | To whom | When |
|---|---|---|
| `FEE_DUE` | Trainees in training, or finished, who owe fees; not before a later due date agreed at the last payment | 15 days apart |
| `COMPLIANCE_DIGEST` | Members of the institute with `compliance.manage`; if there are none, those of the organization | 7 days apart |

The days (7–90), the channel and the language (Hindi or English) can be changed. The worker looks once a day,
between 9 and 19 o'clock in India. The screen shows the last 100 messages with masked numbers, and a failed one can be sent again.

## Dashboard (implemented)

One page for all institutes a person can see: trainees and sanctioned seats, trainees without PRN, applications to decide,
attendance of today, fees collected and outstanding, and compliance items. A figure stays empty where the person lacks the
permission for it, and the totals leave it out as well. Below the figures stand the dates of DGT and the State for the
next four months: exam cycles, intakes, PRN cut-offs, and what the platform team enters under Masters > Calendar.

## Audit log (implemented)

**Audit log** in the menu (`audit.view`): who changed what and when, with the values before and after, refused attempts
included. Filters by person, action, date and outcome; one click shows everything about the same record. Someone with an
institute role sees only that institute. There is no way to change or delete an entry.
