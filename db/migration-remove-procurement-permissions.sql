-- Remove the retired procurement UI permissions from runtime roles.
--
-- The supplier, purchase receipt and GRV data structures remain because manual
-- GRV entry still records supplier and purchase-receipt references. Only the
-- permissions for the removed Suppliers and Purchase Receipts interfaces are
-- removed. Historical role-change and audit records are left untouched.
--
-- Take a database backup before running. Forward-only and repeatable.

UPDATE roles
SET permissions = JSON_REMOVE(permissions, JSON_UNQUOTE(JSON_SEARCH(permissions, 'one', 'suppliers.view')))
WHERE JSON_SEARCH(permissions, 'one', 'suppliers.view') IS NOT NULL;

UPDATE roles
SET permissions = JSON_REMOVE(permissions, JSON_UNQUOTE(JSON_SEARCH(permissions, 'one', 'suppliers.manage')))
WHERE JSON_SEARCH(permissions, 'one', 'suppliers.manage') IS NOT NULL;

UPDATE roles
SET permissions = JSON_REMOVE(permissions, JSON_UNQUOTE(JSON_SEARCH(permissions, 'one', 'purchases.view')))
WHERE JSON_SEARCH(permissions, 'one', 'purchases.view') IS NOT NULL;

UPDATE roles
SET permissions = JSON_REMOVE(permissions, JSON_UNQUOTE(JSON_SEARCH(permissions, 'one', 'purchases.manage')))
WHERE JSON_SEARCH(permissions, 'one', 'purchases.manage') IS NOT NULL;
