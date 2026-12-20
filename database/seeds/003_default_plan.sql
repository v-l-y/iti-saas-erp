-- A starter plan so the first organization can be onboarded. Prices and limits are a business
-- decision: change or add plans before selling (no plans API yet; edit with SQL).
INSERT INTO plans (code, name, billing_cycle, price, max_institutes, max_students, max_users, trial_days, is_public)
VALUES ('TRIAL', '30-day trial', 'MONTHLY', 0.00, 3, 500, 30, 30, TRUE)
ON DUPLICATE KEY UPDATE name = VALUES(name);
