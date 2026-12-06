-- Role model alignment with Planning & Design v2.3
-- Run after migration-add-ethiopian-fields.sql and before the application is restarted.
--
-- This migration is idempotent: it inserts the new document roles and synchronises
-- the permissions of every existing role. It deliberately leaves user rows alone;
-- existing accounts keep their current role until an administrator reassigns them.
--
-- Separation of duties: the System Administrator has no requests.approve,
-- requests.fulfill, grv.manage, giv.manage, purchases.manage or serials.manage
-- permission and therefore cannot approve or execute business transactions.

INSERT INTO roles (id, name, description, permissions) VALUES
('system_admin', 'System Administrator', 'Configures the system, users and master data. Cannot approve requests or execute stock and asset transactions.',
  JSON_ARRAY('dashboard.view','branches.view','branches.manage','departments.view','departments.manage','locations.view','locations.manage','users.view','users.manage','users.unlock','items.view','items.manage','stock.view','roles.view','audit.view','requests.view','suppliers.view','suppliers.manage','purchases.view','grv.view','giv.view','serials.view','assets.view','adjustments.view','returns.view','reports.view','notifications.view','scope.all_branches')),
('asset_management_officer', 'Asset Management Officer', 'Maintains the catalogue, receives goods and manages the fixed asset register, custody, maintenance and disposal.',
  JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','locations.manage','items.view','items.manage','stock.view','requests.view','requests.fulfill','suppliers.view','suppliers.manage','purchases.view','purchases.manage','grv.view','grv.manage','giv.view','giv.manage','serials.view','serials.manage','assets.view','assets.manage','assets.assign','assets.transfer','assets.maintenance','assets.dispose','adjustments.view','adjustments.manage','returns.view','returns.manage','reports.view','reports.export','notifications.view','scope.all_branches')),
('storekeeper', 'Store Officer', 'Custodian of assigned stores; issues approved consumables and records receiving, returns and adjustments in own custody.',
  JSON_ARRAY('dashboard.view','locations.view','items.view','stock.view','requests.view','requests.fulfill','suppliers.view','purchases.view','grv.view','grv.manage','giv.view','giv.manage','serials.view','adjustments.view','adjustments.manage','returns.view','returns.manage','reports.view','notifications.view','scope.own_locations')),
('branch_manager', 'Branch Manager', 'Oversees departments, staff, stock and first-level approvals within own branch.',
  JSON_ARRAY('dashboard.view','departments.view','departments.manage','locations.view','users.view','items.view','stock.view','requests.view','requests.create','requests.approve','assets.view','clearance.view','adjustments.view','returns.view','reports.view','notifications.view')),
('department_head', 'Department Head', 'Views departmental staff and performs first-level review of requests.',
  JSON_ARRAY('dashboard.view','departments.view','users.view','items.view','stock.view','requests.view','requests.create','requests.approve','assets.view','clearance.view','returns.view','reports.view','notifications.view')),
('employee', 'Department Employee', 'Browses the item catalogue and raises item requests for their department.',
  JSON_ARRAY('dashboard.view','items.view','requests.view','requests.create','notifications.view')),
('approving_authority', 'Approving Authority', 'Provides final approval for fixed assets and high-value requests. Cannot approve a request they raised.',
  JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','items.view','stock.view','requests.view','requests.approve','purchases.view','grv.view','assets.view','adjustments.view','adjustments.approve','returns.view','reports.view','reports.export','notifications.view','delegations.manage','scope.all_branches')),
('hr_officer', 'HR Officer', 'Confirms employee return of assets and stock, and processes department and exit clearance cases.',
  JSON_ARRAY('dashboard.view','departments.view','users.view','items.view','stock.view','requests.view','assets.view','clearance.view','clearance.manage','reports.view','reports.export','notifications.view','scope.all_branches')),
('internal_auditor', 'Internal Auditor', 'Read-only access to all records, transactions, reports and the audit trail.',
  JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','users.view','items.view','stock.view','roles.view','audit.view','requests.view','suppliers.view','purchases.view','grv.view','giv.view','serials.view','assets.view','adjustments.view','returns.view','clearance.view','reports.view','reports.export','notifications.view','scope.all_branches')),
('it_security', 'IT Security', 'Monitors access, unlocks accounts and reviews the audit trail.',
  JSON_ARRAY('dashboard.view','branches.view','users.view','users.unlock','roles.view','audit.view','notifications.view','scope.all_branches')),
('facility_management_officer', 'Facility Management Officer (legacy)', 'Legacy role retained for existing accounts. New accounts should use Asset Management Officer or Approving Authority. Cannot approve requests.',
  JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','locations.manage','users.view','items.view','items.manage','stock.view','requests.view','requests.fulfill','suppliers.view','suppliers.manage','purchases.view','purchases.manage','grv.view','grv.manage','giv.view','giv.manage','serials.view','serials.manage','assets.view','assets.manage','adjustments.view','returns.view','reports.view','notifications.view','scope.all_branches')),
('approver', 'Approver (legacy)', 'Legacy first-level approver retained for existing accounts. New accounts should use Department Head, Branch Manager or Approving Authority.',
  JSON_ARRAY('dashboard.view','items.view','stock.view','requests.view','requests.approve','notifications.view'))
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  description = VALUES(description),
  permissions = VALUES(permissions);
