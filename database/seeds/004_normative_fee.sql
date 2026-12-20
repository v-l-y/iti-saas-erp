-- DGT normative training fee for private ITIs (verified from the letter itself).
-- Safe to re-run.
INSERT IGNORE INTO normative_fee_caps
  (state_id, trade_type, base_annual_fee, escalation_pct, escalation_start_year, escalation_method,
   effective_from, review_due_year, source_order_reference)
VALUES
  (NULL, 'ENGINEERING',     26000.00, 5.00, 2024, 'NOT_SPECIFIED', '2022-04-06', 2027,
   'DGT DGE&T-19/19/2012-CD (Pt) dated 06.04.2022'),
  (NULL, 'NON_ENGINEERING', 21200.00, 5.00, 2024, 'NOT_SPECIFIED', '2022-04-06', 2027,
   'DGT DGE&T-19/19/2012-CD (Pt) dated 06.04.2022');
