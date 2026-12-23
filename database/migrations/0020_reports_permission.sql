-- 0020: the fee reports ask for reports.view, no longer for fees.view, as the role matrix always said.
-- Roles a customer made keep what they could see. Runs on MySQL 8 and MariaDB 10.4+.

UPDATE permissions SET description = 'View fee accounts, receipts and requests' WHERE code = 'fees.view';
UPDATE permissions SET description = 'View fee reports' WHERE code = 'reports.view';

INSERT IGNORE INTO role_permissions (role_id, permission_id)
SELECT rp.role_id, reports.id
FROM role_permissions rp
JOIN permissions fees ON fees.id = rp.permission_id AND fees.code = 'fees.view'
JOIN roles r ON r.id = rp.role_id AND r.organization_id IS NOT NULL
JOIN permissions reports ON reports.code = 'reports.view';

INSERT INTO schema_migrations (name, applied_at) VALUES ('0020_reports_permission', UTC_TIMESTAMP());
