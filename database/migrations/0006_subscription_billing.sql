-- 0006: what a GST invoice has to keep as it was on its day (both parties, state codes, rate), the plan it is for,
-- and the user limit of a subscription. Runs on MySQL 8 and MariaDB 10.4+. The billing tables were not used before.

ALTER TABLE subscriptions
  ADD COLUMN max_users INT UNSIGNED NULL AFTER max_students;

UPDATE subscriptions s JOIN plans p ON p.id = s.plan_id SET s.max_users = p.max_users;

ALTER TABLE subscription_invoices
  ADD COLUMN plan_id BIGINT UNSIGNED NULL AFTER subscription_id,
  ADD COLUMN gst_rate_pct DECIMAL(5,2) NOT NULL DEFAULT 0 AFTER subtotal,
  ADD COLUMN supplier_name VARCHAR(200) NULL AFTER total,
  ADD COLUMN supplier_address VARCHAR(500) NULL AFTER supplier_name,
  ADD COLUMN supplier_gstin CHAR(15) NULL AFTER supplier_address,
  ADD COLUMN sac_code VARCHAR(8) NULL AFTER supplier_gstin,
  ADD COLUMN billed_name VARCHAR(200) NULL AFTER sac_code,
  ADD COLUMN billed_address VARCHAR(500) NULL AFTER billed_name,
  ADD COLUMN supply_state_code CHAR(2) NULL AFTER billed_gstin,
  ADD COLUMN void_reason VARCHAR(255) NULL AFTER paid_at,
  ADD CONSTRAINT fk_inv_plan FOREIGN KEY (plan_id) REFERENCES plans(id),
  ADD CONSTRAINT chk_inv_tax CHECK ((igst = 0 OR (cgst = 0 AND sgst = 0)) AND cgst = sgst),
  ADD CONSTRAINT chk_inv_void CHECK (status <> 'VOID' OR void_reason IS NOT NULL);

ALTER TABLE subscription_payments
  ADD COLUMN cancel_reason VARCHAR(255) NULL AFTER paid_at,
  ADD COLUMN recorded_by BIGINT UNSIGNED NULL AFTER cancel_reason,
  ADD CONSTRAINT fk_subpay_by FOREIGN KEY (recorded_by) REFERENCES users(id);

INSERT INTO schema_migrations (name, applied_at) VALUES ('0006_subscription_billing', UTC_TIMESTAMP());
