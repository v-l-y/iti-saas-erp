-- 0011: NSQF levels go in halves (DGT's trade list has 2.5, 3.5 and 4.5), so the level of a trade is a decimal.
-- Runs on MySQL 8 and MariaDB 10.4+.

ALTER TABLE cts_trades MODIFY nsqf_level DECIMAL(2,1) NULL;

INSERT INTO schema_migrations (name, applied_at) VALUES ('0011_nsqf_half_levels', UTC_TIMESTAMP());
