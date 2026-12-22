# Module: Fee management

Status: API and screens built; covered by `backend/test/admission-fees.test.ts`.

## Concepts

- **Fee heads** — defined once per organization (tuition, caution money, exam ...), so head-wise
  reports work across all its ITIs. `is_refundable` marks caution money.
- **Fee structure** — versioned rate card per institute + CTS trade, optionally per reservation
  category (Bihar Govt ITI fees differ by category). `institute_id NULL` = organization template.
  Items carry `course_year`, so Year 2 fees are charged when Year 2 starts.
- **Normative cap** — a private ITI's annual total per course year must not exceed the applicable
  DGT/State normative fee (`normative_fee_caps`, confirmed yearly amounts in `normative_fee_yearly`).
  Charging more is a de-affiliation ground.
- **Ledger** — `student_fee_ledger_entries` is the only source of balances (debit − credit).

## Flow

```mermaid
flowchart TD
  S[Structure in force on admission date] --> A[Fee account opened with enrollment<br/>batch + session stored for reports]
  A --> C1[Year 1 charges + ledger debits]
  A -. Year 2 confirmed .-> C2[Year 2 charges - bulk operation]
  C1 --> P[Payment: cash needs open drawer;<br/>non-cash needs reference]
  P --> AL[Allocations to charges]
  AL --> R[Receipt with snapshot]
  P --> L[Ledger credit]
  A --> W[Waiver request] -->|Principal approves| WA[Split over unpaid charges + ledger credit]
  A --> ADJ[Adjustment request] -->|approved| ADJL[Ledger debit/credit]
  P --> RV[Reversal request, e.g. cheque bounce] -->|approved + executed once| RVL[Ledger debit, receipt VOID]
  A --> RF[Refund of verified credit] -->|approved, paid| RFL[Ledger debit, cash out]
```

## Rules

| Rule | Where |
|---|---|
| Structure chosen by institute, trade, category, admission date; version pinned to the account | API |
| A structure item is charged to an account once | DB `uq_charge_structure_item` |
| Cash payment needs the collector's open drawer; non-cash needs a reference | DB `chk_pay_drawer`, `chk_pay_ref` |
| Same idempotency key cannot post twice | DB `uq_payment_idempotency` |
| Allocations ≤ payment and ≤ charge outstanding | API (transaction, row locks) |
| Gap-free payment/receipt/waiver/refund numbers per institute and period | API + `document_sequences` |
| Receipt void records who and why; original snapshot kept | DB `chk_rcpt_void` |
| Waiver/adjustment/refund/reversal need Principal approval; rejection needs a reason | DB + API |
| One open and one executed reversal per payment | DB generated unique keys |
| Ledger entry is one-sided | DB `chk_led_side` |
| Cash drawer closing: expected = opening + in − out ± adjustments; difference needs a note | DB `chk_cds_close` + API |
| Private ITI total per course year ≤ normative fee (organization templates: checked when an account opens) | API |
| Money paid in advance is allocated to charges posted later | API |
| Fee dues do not block exams or NTC | Project decision (carried over from the earlier ERP; confirm before go-live) |

## Tables

`fee_heads`, `fee_structures`, `fee_structure_items`, `student_fee_accounts`, `student_fee_charges`,
`student_fee_charge_adjustments`, `fee_payments`, `fee_payment_allocations`, `fee_receipts`,
`fee_due_updates`, `fee_waivers`, `fee_waiver_allocations`, `fee_refunds`, `fee_refund_allocations`,
`fee_payment_reversals`, `cash_drawer_sessions`, `cash_drawer_movements`,
`student_fee_ledger_entries`, `document_sequences`, `normative_fee_caps`, `normative_fee_yearly`,
view `v_fee_account_balances`.

## Reports

Day book (collection by mode), head-wise collection across ITIs, outstanding by session/batch,
defaulters with next due date, drawer reconciliation, waivers/refunds register.
