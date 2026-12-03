-- Add procurement permissions to roles
-- Run this after migration-add-ethiopian-fields.sql

-- Update System Administrator role to include all procurement permissions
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
  'requests.view', 'requests.create', 'requests.approve', 'requests.fulfill',
  'suppliers.view', 'suppliers.manage',
  'purchases.view', 'purchases.manage',
  'grv.view', 'grv.manage',
  'giv.view', 'giv.manage',
  'serials.view', 'serials.manage',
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
  'requests.view', 'requests.approve', 'requests.fulfill',
  'suppliers.view', 'suppliers.manage',
  'purchases.view', 'purchases.manage',
  'grv.view', 'grv.manage',
  'giv.view', 'giv.manage',
  'serials.view', 'serials.manage',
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
