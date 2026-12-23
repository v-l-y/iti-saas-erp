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
| A receipt prints with the logo and head of the ITI, the fee heads and the amount in words; every print is counted, and from the second one it says Duplicate. A void receipt cannot be printed | API + web app |
| Due date: per account, or one for everyone in a batch who still has dues. Defaulters are accounts with dues past this date; without a date nobody is listed | API |
| Receipt void records who and why; original snapshot kept | DB `chk_rcpt_void` |
| Waiver/adjustment/refund/reversal need Principal approval; rejection needs a reason | DB + API |
| One open and one executed reversal per payment | DB generated unique keys |
| Ledger entry is one-sided | DB `chk_led_side` |
| Cash drawer closing: expected = opening + in − out ± adjustments; difference needs a note | DB `chk_cds_close` + API |
| Private ITI total per course year ≤ normative fee of that year (₹26,000 or ₹21,200 plus 5% of it for each year from 2024: ₹29,900 and ₹24,380 in 2026), including charges added by hand and debit adjustments, not late fines (organization templates: checked when an account opens) | API |
| The person who made a request cannot approve it; a settlement is paid out by someone else | API |
| A cash payment is reversed only while its money is still held; after a partial refund, refund the rest | API |
| Confirming a course year charges only trainees who are in that year | API |
| Money paid in advance is allocated to charges posted later; the collection page asks to confirm a payment above the dues | API + web app |
| Fee dues do not block exams or NTC: the hall ticket depends on attendance, marks, exam fees and the PRN only (DGT exam guidelines); an ITI collects dues in other ways | Project decision (23.12.2026) |

## Refund when a trainee leaves or completes

Project decision (2026-12-22, kept on 2026-12-23 at the project owner's request to decide). No Bihar DET rule for this
was found; if DET names one, it wins. A State can be stricter: government ITIs of Delhi return caution money only after successful
completion ([fee page](https://itijaffarpur.delhi.gov.in/itijaffarpur/fee-structure)). This is `caution_money_rule` in Platform masters > States.

| When the enrollment ended | What goes back |
|---|---|
| Before the Year 1 training start date (Indian date) | Everything paid |
| On or after that date, on transfer or PRN deactivation, or when the training period is over | Fee heads marked refundable (caution money), less unpaid dues |
| Before completion, in a government ITI of a State with `AFTER_COMPLETION` | Only money above the dues |

- Waived amounts are never refunded. Money paid above the dues always goes back.
- **Settle and refund** on the fee account shows the amounts first. A person with `fees.approve`
  confirms; this cancels the refundable charges with credit adjustments and creates an approved refund.
- The accountant then pays that refund under Fee approvals, as for any other refund.
- If the dues are larger than the caution money, nothing is paid and the rest stays due.
- After the account closes, the trainee can still pay the remaining dues at Fee collection, but not more.
- The training period is over when the end date of the batch's last course year has passed. A 2-year
  batch has none until its Year 2 is confirmed.
- If a deactivated trainee is settled and later activated, charge the caution money again.

## Tables

`fee_heads`, `fee_structures`, `fee_structure_items`, `student_fee_accounts`, `student_fee_charges`,
`student_fee_charge_adjustments`, `fee_payments`, `fee_payment_allocations`, `fee_receipts`,
`fee_due_updates`, `fee_waivers`, `fee_waiver_allocations`, `fee_refunds`, `fee_refund_allocations`,
`fee_payment_reversals`, `cash_drawer_sessions`, `cash_drawer_movements`,
`student_fee_ledger_entries`, `document_sequences`, `normative_fee_caps`, `normative_fee_yearly`,
view `v_fee_account_balances`.

## Reports

Day book (collection by mode), head-wise collection across ITIs, outstanding by session/batch,
defaulters with next due date, drawer reconciliation, waivers/refunds register. Each can be saved as CSV.
They need `reports.view`; someone with an institute role sees only that institute, also in the totals.
