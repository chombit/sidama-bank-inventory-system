-- Seed data for Sidama Bank IAMS (MySQL 8+)
-- Demo password for every account: Sidama@2026
-- Run after db/schema.sql

SET NAMES utf8mb4;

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
  JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','items.view','stock.view','requests.view','requests.approve','purchases.view','grv.view','assets.view','reports.view','reports.export','notifications.view','delegations.manage','scope.all_branches')),
('hr_officer', 'HR Officer', 'Confirms employee return of assets and stock, and processes department and exit clearance cases.',
  JSON_ARRAY('dashboard.view','departments.view','users.view','items.view','stock.view','requests.view','assets.view','clearance.view','clearance.manage','reports.view','reports.export','notifications.view','scope.all_branches')),
('internal_auditor', 'Internal Auditor', 'Read-only access to all records, transactions, reports and the audit trail.',
  JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','users.view','items.view','stock.view','roles.view','audit.view','requests.view','suppliers.view','purchases.view','grv.view','giv.view','serials.view','assets.view','adjustments.view','returns.view','clearance.view','reports.view','reports.export','notifications.view','scope.all_branches')),
('it_security', 'IT Security', 'Monitors access, unlocks accounts and reviews the audit trail.',
  JSON_ARRAY('dashboard.view','branches.view','users.view','users.unlock','roles.view','audit.view','notifications.view','scope.all_branches')),
('facility_management_officer', 'Facility Management Officer (legacy)', 'Legacy role retained for existing accounts. New accounts should use Asset Management Officer or Approving Authority. Cannot approve requests.',
  JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','locations.manage','users.view','items.view','items.manage','stock.view','requests.view','requests.fulfill','suppliers.view','suppliers.manage','purchases.view','purchases.manage','grv.view','grv.manage','giv.view','giv.manage','serials.view','serials.manage','assets.view','assets.manage','adjustments.view','returns.view','reports.view','notifications.view','scope.all_branches')),
('approver', 'Approver (legacy)', 'Legacy first-level approver retained for existing accounts. New accounts should use Department Head, Branch Manager or Approving Authority.',
  JSON_ARRAY('dashboard.view','items.view','stock.view','requests.view','requests.approve','notifications.view'));

INSERT INTO branches (id, name, code, status) VALUES
('br_ho', 'Head Office', 'HO-000', 'active'),
('br_hws', 'Hawassa Main Branch', 'HWS-001', 'active'),
('br_yrg', 'Yirgalem Branch', 'YRG-002', 'active'),
('br_alw', 'Aleta Wondo Branch', 'ALW-003', 'active'),
('br_dla', 'Dilla Branch', 'DLA-004', 'active'),
('br_bns', 'Bensa Branch', 'BNS-005', 'inactive');

INSERT INTO departments (id, name, branch_id) VALUES
('dp_fm', 'Facility Management', 'br_ho'),
('dp_it', 'Information Technology', 'br_ho'),
('dp_audit', 'Internal Audit', 'br_ho'),
('dp_fin', 'Finance', 'br_ho'),
('dp_hr', 'Human Resources', 'br_ho'),
('dp_hws_ops', 'Branch Operations', 'br_hws'),
('dp_hws_cs', 'Customer Service', 'br_hws'),
('dp_yrg_ops', 'Branch Operations', 'br_yrg'),
('dp_alw_ops', 'Branch Operations', 'br_alw'),
('dp_dla_ops', 'Branch Operations', 'br_dla');

-- scrypt hash of "Sidama@2026" (identical for every demo account)
INSERT INTO users (id, full_name, username, email, password_hash, role_id, branch_id, department_id, status) VALUES
('u_admin', 'Tadesse Bekele', 'admin', 'admin@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'system_admin', 'br_ho', 'dp_it', 'active'),
('u_fmo', 'Meron Hailu', 'fm.officer', 'fm.officer@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'facility_management_officer', 'br_ho', 'dp_fm', 'active'),
('u_asset', 'Rahel Tesfaye', 'asset.officer', 'asset.officer@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'asset_management_officer', 'br_ho', 'dp_fm', 'active'),
('u_auth', 'Abebe Bikila', 'approving.authority', 'approving.authority@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'approving_authority', 'br_ho', 'dp_fin', 'active'),
('u_hr', 'Meseret Kassa', 'hr.officer', 'hr.officer@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'hr_officer', 'br_ho', 'dp_hr', 'active'),
('u_store_ho', 'Dawit Alemu', 'store.ho', 'store.ho@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'storekeeper', 'br_ho', 'dp_fm', 'active'),
('u_store_hws', 'Selamawit Desta', 'store.hws', 'store.hws@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'storekeeper', 'br_hws', 'dp_hws_ops', 'active'),
('u_bm_hws', 'Getachew Tilahun', 'manager.hws', 'manager.hws@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'branch_manager', 'br_hws', 'dp_hws_ops', 'active'),
('u_bm_yrg', 'Almaz Tesfaye', 'manager.yrg', 'manager.yrg@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'branch_manager', 'br_yrg', 'dp_yrg_ops', 'active'),
('u_dh_fin', 'Yonas Girma', 'head.finance', 'head.finance@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'department_head', 'br_ho', 'dp_fin', 'active'),
('u_emp', 'Hanna Wolde', 'employee.hws', 'employee.hws@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'employee', 'br_hws', 'dp_hws_cs', 'active'),
('u_appr', 'Bereket Lemma', 'approver', 'approver@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'approver', 'br_ho', 'dp_fin', 'active'),
('u_aud', 'Tigist Abera', 'auditor', 'auditor@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'internal_auditor', 'br_ho', 'dp_audit', 'active'),
('u_sec', 'Samuel Mekonnen', 'itsecurity', 'itsecurity@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'it_security', 'br_ho', 'dp_it', 'active'),
('u_emp_yrg', 'Kebede Sorsa', 'employee.yrg', 'employee.yrg@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'employee', 'br_yrg', 'dp_yrg_ops', 'inactive');

INSERT INTO locations (id, name, type, branch_id, custodian_user_id) VALUES
('lc_ho_wh', 'Head Office Central Warehouse', 'warehouse', 'br_ho', 'u_store_ho'),
('lc_ho_st', 'Head Office Stationery Store', 'store', 'br_ho', 'u_store_ho'),
('lc_ho_it', 'IT Equipment Storage Room', 'storage_location', 'br_ho', 'u_store_ho'),
('lc_hws_st', 'Hawassa Branch Store', 'store', 'br_hws', 'u_store_hws'),
('lc_hws_ar', 'Hawassa Archive Storage', 'storage_location', 'br_hws', 'u_store_hws'),
('lc_yrg_st', 'Yirgalem Branch Store', 'store', 'br_yrg', NULL),
('lc_alw_st', 'Aleta Wondo Branch Store', 'store', 'br_alw', NULL);

INSERT INTO items (id, item_code, name, description, category, unit_of_measurement, item_type, unit_cost, minimum_stock_level, maximum_stock_level, reorder_point, status) VALUES
('it_01', 'STN-0001', 'A4 Copy Paper 80gsm', '500 sheets per ream', 'Stationery', 'Ream', 'consumable', 350.00, 50, 500, 100, 'active'),
('it_02', 'STN-0002', 'Ballpoint Pen, Blue', '50 pens per box', 'Stationery', 'Box', 'consumable', 90.00, 20, 200, 40, 'active'),
('it_03', 'PRN-0001', 'Toner Cartridge HP 26A', '', 'Printer Supplies', 'Piece', 'consumable', 4200.00, 5, 40, 10, 'active'),
('it_04', 'BKE-0001', 'Cash Counting Machine', '', 'Banking Equipment', 'Unit', 'fixed_asset', 18500.00, 0, 10, 1, 'active'),
('it_05', 'ITE-0001', 'Desktop Computer Dell OptiPlex', '', 'IT Equipment', 'Unit', 'fixed_asset', 95000.00, 2, 30, 5, 'active'),
('it_06', 'ITE-0002', 'Laptop Lenovo ThinkPad', '', 'IT Equipment', 'Unit', 'fixed_asset', 145000.00, 2, 20, 4, 'active'),
('it_07', 'FUR-0001', 'Ergonomic Office Chair', '', 'Furniture', 'Piece', 'fixed_asset', 8500.00, 2, 40, 5, 'active'),
('it_08', 'FUR-0002', 'Filing Cabinet, 4-Drawer', '', 'Furniture', 'Piece', 'fixed_asset', 12500.00, 1, 15, 2, 'active'),
('it_09', 'BST-0001', 'Passbook Forms', '', 'Banking Stationery', 'Pad', 'consumable', 120.00, 30, 300, 60, 'active'),
('it_10', 'BST-0002', 'Cheque Book Stock', '', 'Banking Stationery', 'Booklet', 'consumable', 250.00, 100, 1000, 200, 'active'),
('it_11', 'ITE-0003', 'UPS 1500VA', '', 'IT Equipment', 'Unit', 'fixed_asset', 28000.00, 1, 15, 3, 'active'),
('it_12', 'JAN-0001', 'Cleaning Detergent 5L', '', 'Janitorial', 'Jerrycan', 'consumable', 650.00, 5, 50, 10, 'active'),
('it_13', 'CSH-0001', 'Tamper-evident Seal Bags', '', 'Cash Handling', 'Pack', 'consumable', 180.00, 10, 100, 20, 'active'),
('it_14', 'STN-0003', 'Fax Paper Roll', 'Discontinued', 'Stationery', 'Roll', 'consumable', 90.00, 0, 20, 2, 'inactive');

INSERT INTO stock_balances (id, item_id, location_id, on_hand_quantity, reserved_quantity) VALUES
('sb_01', 'it_01', 'lc_ho_wh', 320, 40),
('sb_02', 'it_01', 'lc_hws_st', 85, 10),
('sb_03', 'it_01', 'lc_yrg_st', 22, 0),
('sb_04', 'it_02', 'lc_ho_st', 64, 4),
('sb_05', 'it_02', 'lc_hws_st', 18, 2),
('sb_06', 'it_03', 'lc_ho_st', 9, 3),
('sb_07', 'it_04', 'lc_ho_wh', 4, 1),
('sb_08', 'it_05', 'lc_ho_it', 12, 2),
('sb_09', 'it_06', 'lc_ho_it', 3, 0),
('sb_10', 'it_07', 'lc_ho_wh', 26, 0),
('sb_11', 'it_08', 'lc_hws_ar', 2, 0),
('sb_12', 'it_09', 'lc_hws_st', 140, 20),
('sb_13', 'it_10', 'lc_ho_wh', 640, 120),
('sb_14', 'it_10', 'lc_hws_st', 150, 30),
('sb_15', 'it_11', 'lc_ho_it', 5, 0),
('sb_16', 'it_12', 'lc_ho_wh', 8, 0),
('sb_17', 'it_13', 'lc_hws_st', 35, 5),
('sb_18', 'it_13', 'lc_alw_st', 12, 0),
('sb_19', 'it_03', 'lc_hws_st', 4, 0);

-- Demonstration requests covering one-level, two-level and completed workflows.
INSERT INTO item_requests (id, reference, requester_id, department_id, branch_id, urgency, justification, needed_by, delivery_location_id, status, required_approval_levels, total_estimated_cost, submitted_at, updated_at) VALUES
('rq_001', 'REQ-2026-0001', 'u_emp', 'dp_hws_cs', 'br_hws', 'normal', 'Stationery for the new customer service onboarding intake.', '2026-12-15', 'lc_hws_st', 'pending_first', 1, 7000.00, '2026-11-25T09:20:00Z', '2026-11-25T09:20:00Z'),
('rq_002', 'REQ-2026-0002', 'u_emp', 'dp_hws_cs', 'br_hws', 'urgent', 'Replacement laptops for relationship officers attending the December banking workshop.', '2026-12-05', 'lc_hws_st', 'pending_first', 2, 290000.00, '2026-11-26T11:05:00Z', '2026-11-26T11:05:00Z'),
('rq_003', 'REQ-2026-0003', 'u_emp', 'dp_hws_cs', 'br_hws', 'normal', 'Cash counting machines for the expanded evening counter.', '2026-12-20', 'lc_hws_st', 'pending_second', 2, 37000.00, '2026-11-27T08:40:00Z', '2026-11-28T14:10:00Z'),
('rq_004', 'REQ-2026-0004', 'u_emp', 'dp_hws_cs', 'br_hws', 'normal', 'Toner cartridges for branch printers.', '2026-12-10', 'lc_hws_st', 'issued', 1, 21000.00, '2026-11-20T10:15:00Z', '2026-11-22T08:15:00Z'),
('rq_005', 'REQ-2026-0005', 'u_emp', 'dp_hws_cs', 'br_hws', 'normal', 'Stationery restock for the customer service counter.', '2026-12-18', 'lc_hws_st', 'approved', 1, 3500.00, '2026-11-28T13:45:00Z', '2026-11-29T07:10:00Z');

INSERT INTO item_request_lines (id, request_id, line_number, item_id, item_name, unit_of_measurement, item_type, quantity, issued_quantity, unit_cost, estimated_cost, requires_stock) VALUES
('irl_rq_001_1', 'rq_001', 1, 'it_01', 'A4 Copy Paper 80gsm', 'Ream', 'consumable', 20, 0, 350.00, 7000.00, 1),
('irl_rq_002_1', 'rq_002', 1, 'it_06', 'Laptop Lenovo ThinkPad', 'Unit', 'fixed_asset', 2, 0, 145000.00, 290000.00, 1),
('irl_rq_003_1', 'rq_003', 1, 'it_04', 'Cash Counting Machine', 'Unit', 'fixed_asset', 2, 0, 18500.00, 37000.00, 1),
('irl_rq_004_1', 'rq_004', 1, 'it_03', 'Toner Cartridge HP 26A', 'Piece', 'consumable', 5, 5, 4200.00, 21000.00, 1),
('irl_rq_005_1', 'rq_005', 1, 'it_01', 'A4 Copy Paper 80gsm', 'Ream', 'consumable', 10, 0, 350.00, 3500.00, 1);

INSERT INTO request_approvals (request_id, level, approver_id, approver_role, decision, comments, decided_at) VALUES
('rq_003', 1, 'u_bm_hws', 'branch_manager', 'approved', 'Business need confirmed for the branch counter.', '2026-11-28T14:10:00Z'),
('rq_004', 1, 'u_bm_hws', 'branch_manager', 'approved', 'Approved from branch stationery budget.', '2026-11-21T07:30:00Z'),
('rq_005', 1, 'u_bm_hws', 'branch_manager', 'approved', 'Approved for routine counter restock.', '2026-11-29T07:10:00Z');

-- Demonstration fulfillment: rq_004 has been fully issued from the branch store.
INSERT INTO request_fulfillments (request_id, line_id, reference, location_id, quantity_issued, issued_by, issued_at, note) VALUES
('rq_004', 'irl_rq_004_1', 'FUL-2026-0001', 'lc_hws_st', 5, 'u_store_hws', '2026-11-22T08:15:00Z', 'Handed to requester at the branch store.');

INSERT INTO stock_transactions (reference, transaction_type, direction, item_id, location_id, quantity, balance_after, related_request_id, performed_by, performed_at, note) VALUES
('STX-2026-0001', 'REQUEST_ISSUE', 'out', 'it_03', 'lc_hws_st', 5, 4, 'rq_004', 'u_store_hws', '2026-11-22T08:15:00Z', 'Issued against REQ-2026-0004.');


-- Sample Suppliers
INSERT INTO suppliers (id, name, tin_number, contact_person, phone, email, address, status) VALUES
('sup_001', 'Riti Alemu Kebede', 'TIN001234567', 'Riti Alemu', '+251-91-123-4567', 'riti@email.com', 'Addis Ababa, Bole', 'active'),
('sup_002', 'Ethiopian Office Supplies PLC', 'TIN002345678', 'Abebe Tadesse', '+251-11-234-5678', 'info@ethoffice.com', 'Addis Ababa, Merkato', 'active'),
('sup_003', 'Tech Solutions Ethiopia', 'TIN003456789', 'Meron Haile', '+251-91-345-6789', 'sales@techsol.et', 'Hawassa, Piazza', 'active'),
('sup_004', 'General Trading Company', 'TIN004567890', 'Dawit Kebede', '+251-91-456-7890', 'contact@gtc.et', 'Dire Dawa, Industrial Zone', 'active'),
('sup_005', 'Sidama Furniture & Fixtures', 'TIN005678901', 'Almaz Tesfaye', '+251-46-220-1234', 'info@sidamafurniture.com', 'Hawassa, Haile Selassie Street', 'active');
