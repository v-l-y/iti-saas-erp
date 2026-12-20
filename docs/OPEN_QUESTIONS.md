# Open questions

Items no public document answers. None needs a schema change: each is a value or a setting.

| # | Question | Who can answer | Where the answer goes |
|---|---|---|---|
| 1 | Is the 5% annual escalation of the normative fee simple or compound? Does Bihar have its own norm? | Bihar DET | `normative_fee_yearly`, or a Bihar row in `normative_fee_caps` |
| 2 | What do SIDH shifts 6, 7 and 8 (6-month session II) stand for? Is shift 8 a third shift (DST only)? | DGT / SIDH helpdesk | API setting for the third-shift rule |
| 3 | Bihar: deadline to report at the allotted ITI after each counselling round, and what happens on non-reporting | BCECEB allotment notices | Admission workflow settings |
| 4 | The 1.5-year AITT registration limit is stated by a State (Goa DSDE) citing DGT; the DGT order itself was not found | DGT TT Cell | `enrollments.aitt_registration_expires_on` rule |
| 5 | Normative fee for 6-month trades (the 2022 order gives only an annual figure) | Bihar DET / DGT | Fee cap check in the API |
| 6 | The normative fee order was due for review in 2027 | DGT | New rows in `normative_fee_caps` |
| 7 | Bihar RCG (3%): exact definition, and how it is reported on SIDH (seeded provisionally as OBC) | BCECEB / Bihar DET | `reservation_categories` row `RCG` |
| 8 | Percentages of the disabled (DQ) and land-donor (LDQ) quotas | BCECEB prospectus | `state_reservation_rules` |

Resolved items are moved to `REGULATORY_COMPLIANCE.md` with their source.
