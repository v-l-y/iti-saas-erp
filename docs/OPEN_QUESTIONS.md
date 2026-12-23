# Open questions

Items no public document answers. None needs a schema change: each is a value or a setting.

| # | Question | Who can answer | Where the answer goes |
|---|---|---|---|
| 1 | Is the 5% annual escalation of the normative fee simple or compound? Does Bihar have its own norm? | Bihar DET | `normative_fee_yearly`, or a Bihar row in `normative_fee_caps` |
| 2 | What do SIDH shifts 6, 7 and 8 (6-month session II) stand for? Is shift 8 a third shift (DST only)? The API assumes yes (`THIRD_SHIFT_SIDH_CODES=3,8`); the database enforces shift 3 only | DGT / SIDH helpdesk | `THIRD_SHIFT_SIDH_CODES`; if confirmed, add 8 to `chk_tu_third_shift_dst` by migration |
| 3 | Bihar: deadline to report at the allotted ITI after each counselling round, and what happens on non-reporting | BCECEB allotment notices | Admission workflow settings |
| 4 | The 1.5-year AITT registration limit is stated by a State (Goa DSDE); the DGT order itself was not found | DGT TT Cell | Setting `AITT_REGISTRATION_MONTHS` (off until confirmed) |
| 9 | Contents of the CTS Leftover/Supplementary Examination 2026 schedule (02.12.2026) and its Revision 2.0 — scanned PDF, not machine-readable | Read the PDF by hand | `exam_cycles` rows; REGULATORY_COMPLIANCE examination section |
| 5 | Normative fee for 6-month trades (the 2022 order gives only an annual figure) | Bihar DET / DGT | Fee cap check in the API |
| 6 | The normative fee order was due for review in 2027 | DGT | New rows in `normative_fee_caps` |
| 7 | Bihar RCG (3%): exact definition, and how it is reported on SIDH (seeded provisionally as OBC) | BCECEB / Bihar DET | `reservation_categories` row `RCG` |
| 8 | Percentages of the disabled (DQ) and land-donor (LDQ) quotas | BCECEB prospectus | `state_reservation_rules` |
| 10 | For a trainee admitted late or by transfer, do working days count from the start of training or from the joining date? The API counts from the start of training | Bihar DET / SIDH helpdesk | Attendance percentage in the API |
| 11 | New last date of trainee verification for session 2026-27 (DET notice, scanned) | Read https://det.bihar.gov.in/assets/letter/letter6.pdf by hand | `prn_cutoff_date` of the intake |
| 12 | Is the 25th-week limit on transfers, with dues cleared, still in force? The API applies it, unless the number of an order is given | Bihar DET | `TRANSFER_LAST_WEEK` (0 = no limit) |
| 13 | Exact text of the DGT re-admission order of 24.09.2025 (withdrawal, same trade, dropouts; scanned) | Read the order by hand | The API refuses only the same trade after an NTC; the dropout rules are not checked |
| 14 | After a transfer, may the old seat be filled again if the trainee had a PRN? The API frees it. Does SIDH keep the PRN of a transferred trainee? The API keeps it | Bihar DET | `transfer` in the admission API |
| 15 | Does SIDH accept a file for attendance and formative marks, and in what format? Until then the list is downloaded as plain CSV and typed in | SIDH helpdesk | Eligibility download |
| 16 | Amount of the practical exam fee, and whether it is per trainee or per batch (the Mains 2026 guidelines require it but give no amount). The API accepts any amount per trainee | Bihar DET | Exam fee entry |

Resolved items are moved to `REGULATORY_COMPLIANCE.md` with their source.
