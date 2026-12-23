-- Built-in permissions and system roles. Safe to re-run (upserts).
-- Organization-scoped roles are granted with memberships.institute_id NULL (all ITIs of the organization);
-- institute-scoped roles with a specific institute_id.

INSERT INTO permissions (code, module, description) VALUES
  ('org.view',          'organization', 'View organization profile and subscription'),
  ('org.manage',        'organization', 'Edit organization profile and settings'),
  ('institute.view',    'institute',    'View institutes'),
  ('institute.manage',  'institute',    'Create and edit institutes'),
  ('members.view',      'access',       'View staff logins and roles'),
  ('members.manage',    'access',       'Invite staff, change and revoke roles'),
  ('setup.view',        'setup',        'View shifts, trade units, seat matrix'),
  ('setup.manage',      'setup',        'Manage shifts, trade units, seat matrix'),
  ('admission.view',    'admission',    'View admissions and trainees'),
  ('admission.manage',  'admission',    'Create and edit admissions and trainees'),
  ('admission.approve', 'admission',    'Approve or reject admissions'),
  ('fees.view',         'fees',         'View fee accounts, receipts and requests'),
  ('fees.collect',      'fees',         'Collect payments, issue receipts, run a cash drawer'),
  ('fees.manage',       'fees',         'Manage fee heads and structures; request waivers, refunds, reversals'),
  ('fees.approve',      'fees',         'Approve waivers, refunds, reversals, adjustments'),
  ('training.view',     'training',     'View attendance and assessment'),
  ('training.manage',   'training',     'Mark attendance, enter assessment marks'),
  ('exam.view',         'exam',         'View eligibility, results, certificates'),
  ('exam.manage',       'exam',         'Manage eligibility, results, certificates'),
  ('compliance.view',   'compliance',   'View instructors, DST, affiliation and compliance records'),
  ('compliance.manage', 'compliance',   'Manage instructors, DST, affiliation and compliance records'),
  ('reports.view',      'reports',      'View fee reports'),
  ('audit.view',        'audit',        'View the audit trail')
ON DUPLICATE KEY UPDATE module = VALUES(module), description = VALUES(description);

INSERT INTO roles (organization_id, code, name, scope, is_system) VALUES
  (NULL, 'ORG_ADMIN',  'Organization administrator', 'ORGANIZATION', TRUE),
  (NULL, 'ORG_VIEWER', 'Organization viewer',        'ORGANIZATION', TRUE),
  (NULL, 'PRINCIPAL',  'Principal',                  'INSTITUTE',    TRUE),
  (NULL, 'ACCOUNTANT', 'Accountant',                 'INSTITUTE',    TRUE),
  (NULL, 'CLERK',      'Office clerk',               'INSTITUTE',    TRUE),
  (NULL, 'INSTRUCTOR', 'Instructor',                 'INSTITUTE',    TRUE)
ON DUPLICATE KEY UPDATE name = VALUES(name), scope = VALUES(scope), is_system = TRUE;

-- Role -> permission grants
DELETE rp FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.is_system = TRUE AND r.organization_id IS NULL;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p
WHERE r.organization_id IS NULL AND (
     (r.code = 'ORG_ADMIN')
  OR (r.code = 'ORG_VIEWER' AND p.code LIKE '%.view')
  OR (r.code = 'PRINCIPAL'  AND p.code NOT IN ('org.manage', 'institute.manage'))
  OR (r.code = 'ACCOUNTANT' AND p.code IN ('institute.view', 'setup.view', 'admission.view',
                                           'fees.view', 'fees.collect', 'fees.manage', 'reports.view'))
  OR (r.code = 'CLERK'      AND p.code IN ('institute.view', 'setup.view', 'admission.view', 'admission.manage',
                                           'fees.view', 'training.view', 'exam.view'))
  OR (r.code = 'INSTRUCTOR' AND p.code IN ('institute.view', 'setup.view', 'admission.view',
                                           'training.view', 'training.manage', 'exam.view'))
);
