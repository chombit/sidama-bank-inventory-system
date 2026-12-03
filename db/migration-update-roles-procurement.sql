-- Add procurement permissions to roles
-- Run this after migration-add-ethiopian-fields.sql
--
-- NOTE: db/migration-role-model.sql supersedes this file and must be applied last.
-- This file no longer grants approval or execution permissions to the System
-- Administrator, so separation of duties is preserved even if it is re-run.

-- Update System Administrator role to include procurement view permissions
UPDATE roles 
SET permissions = JSON_ARRAY(
  'dashboard.view',
  'branches.view', 'branches.manage',
  'departments.view', 'departments.manage',
  'locations.view', 'locations.manage',
  'users.view', 'users.manage', 'users.unlock',
  'items.view', 'items.manage',
  'stock.view',
  'roles.view',
  'audit.view',
  'requests.view',
  'suppliers.view', 'suppliers.manage',
  'purchases.view',
  'grv.view',
  'giv.view',
  'serials.view',
  'assets.view',
  'adjustments.view',
  'returns.view',
  'reports.view',
  'notifications.view',
  'scope.all_branches'
)
WHERE id = 'system_admin';

-- Update Facility Management Officer role to include procurement view permissions
UPDATE roles 
SET permissions = JSON_ARRAY(
  'dashboard.view',
  'branches.view',
  'departments.view',
  'locations.view', 'locations.manage',
  'users.view',
  'items.view', 'items.manage',
  'stock.view',
  'requests.view', 'requests.fulfill',
  'suppliers.view', 'suppliers.manage',
  'purchases.view', 'purchases.manage',
  'grv.view', 'grv.manage',
  'giv.view', 'giv.manage',
  'serials.view', 'serials.manage',
  'assets.view', 'assets.manage',
  'adjustments.view',
  'returns.view',
  'reports.view',
  'notifications.view',
  'scope.all_branches'
)
WHERE id = 'facility_management_officer';

-- Update Storekeeper role to include GRV and GIV permissions
UPDATE roles 
SET permissions = JSON_ARRAY(
  'dashboard.view',
  'locations.view',
  'items.view',
  'stock.view',
  'requests.view', 'requests.fulfill',
  'suppliers.view',
  'purchases.view',
  'grv.view', 'grv.manage',
  'giv.view', 'giv.manage',
  'serials.view', 'serials.manage',
  'scope.own_locations'
)
WHERE id = 'storekeeper';

-- Update Internal Auditor role to include read-only procurement permissions
UPDATE roles 
SET permissions = JSON_ARRAY(
  'dashboard.view',
  'branches.view',
  'departments.view',
  'locations.view',
  'users.view',
  'items.view',
  'stock.view',
  'roles.view',
  'audit.view',
  'requests.view',
  'suppliers.view',
  'purchases.view',
  'grv.view',
  'giv.view',
  'serials.view',
  'scope.all_branches'
)
WHERE id = 'internal_auditor';
