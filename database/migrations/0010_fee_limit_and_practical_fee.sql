-- 0010: the 5% a year on the normative fee of DGT's letter of 06.04.2022 is added on the base amount (project decision
-- of 23.12.2026: the lower of the two readings), and a practical exam fee of 0 can be recorded where the State takes none.
-- Runs on MySQL 8 and MariaDB 10.4+.

UPDATE normative_fee_caps SET escalation_method = 'SIMPLE'
WHERE state_id IS NULL AND escalation_method = 'NOT_SPECIFIED' AND source_order_reference = 'DGT DGE&T-19/19/2012-CD (Pt) dated 06.04.2022';

ALTER TABLE exam_fee_payments DROP CONSTRAINT chk_efp_amount;
ALTER TABLE exam_fee_payments ADD CONSTRAINT chk_efp_amount CHECK (total_amount > 0 OR (fee_type = 'PRACTICAL' AND total_amount = 0));
ALTER TABLE exam_fee_payment_items DROP CONSTRAINT chk_efpi_amount;
ALTER TABLE exam_fee_payment_items ADD CONSTRAINT chk_efpi_amount CHECK (amount >= 0);

INSERT INTO schema_migrations (name, applied_at) VALUES ('0010_fee_limit_and_practical_fee', UTC_TIMESTAMP());
