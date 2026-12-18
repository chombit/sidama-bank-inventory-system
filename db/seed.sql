-- Seed data for Sidama Bank IAMS (MySQL 8+)
-- Demo accounts share one local-only password. Set it in your environment as
-- IAMS_DEMO_PASSWORD; the value is never committed to this repository.
-- Run after db/schema.sql

SET NAMES utf8mb4;

INSERT INTO roles (id, name, description, permissions) VALUES
('system_admin', 'System Administrator', 'Configures the system, users and master data. Cannot approve requests or execute stock and asset transactions.',
  JSON_ARRAY('dashboard.view','branches.view','branches.manage','departments.view','departments.manage','locations.view','locations.manage','users.view','users.manage','users.unlock','items.view','items.manage','stock.view','roles.view','audit.view','requests.view','grv.view','giv.view','serials.view','assets.view','adjustments.view','returns.view','reports.view','notifications.view','delegations.manage','scope.all_branches')),
('asset_management_officer', 'Asset Management Officer', 'Maintains the catalogue, receives goods and manages the fixed asset register, custody, maintenance and disposal.',
  JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','locations.manage','items.view','items.manage','stock.view','requests.view','requests.fulfill','grv.view','grv.manage','giv.view','giv.manage','serials.view','serials.manage','assets.view','assets.manage','assets.assign','assets.transfer','assets.maintenance','assets.dispose','assets.verify','adjustments.view','adjustments.manage','returns.view','returns.manage','clearance.view','clearance.manage','reports.view','reports.export','notifications.view','scope.all_branches')),
('storekeeper', 'Store Officer', 'Custodian of assigned stores; issues approved consumables and records receiving, returns and adjustments in own custody.',
  JSON_ARRAY('dashboard.view','locations.view','items.view','stock.view','requests.view','requests.fulfill','grv.view','grv.manage','giv.view','giv.manage','serials.view','adjustments.view','adjustments.manage','returns.view','returns.manage','reports.view','notifications.view','scope.own_locations')),
('branch_manager', 'Branch Manager', 'Oversees departments, staff, stock and first-level approvals within own branch.',
  JSON_ARRAY('dashboard.view','departments.view','departments.manage','locations.view','users.view','items.view','stock.view','requests.view','requests.create','requests.approve','assets.view','clearance.view','adjustments.view','returns.view','reports.view','notifications.view')),
('department_head', 'Department Head', 'Views departmental staff and performs first-level review of requests.',
  JSON_ARRAY('dashboard.view','departments.view','users.view','items.view','stock.view','requests.view','requests.create','requests.approve','assets.view','clearance.view','returns.view','reports.view','notifications.view')),
('employee', 'Department Employee', 'Browses the item catalogue and raises item requests for their department.',
  JSON_ARRAY('dashboard.view','items.view','requests.view','requests.create','notifications.view')),
('approving_authority', 'Approving Authority', 'Provides final approval for fixed assets and high-value requests. Cannot approve a request they raised.',
  JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','items.view','stock.view','requests.view','requests.approve','grv.view','assets.view','adjustments.view','adjustments.approve','returns.view','reports.view','reports.export','notifications.view','scope.all_branches')),
('hr_officer', 'HR Officer', 'Confirms employee return of assets and stock, and processes department and exit clearance cases.',
  JSON_ARRAY('dashboard.view','departments.view','users.view','items.view','stock.view','requests.view','assets.view','clearance.view','clearance.manage','reports.view','reports.export','notifications.view','scope.all_branches')),
('internal_auditor', 'Internal Auditor', 'Read-only access to all records, transactions, reports and the audit trail.',
  JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','users.view','items.view','stock.view','roles.view','audit.view','requests.view','grv.view','giv.view','serials.view','assets.view','adjustments.view','returns.view','clearance.view','reports.view','reports.export','notifications.view','scope.all_branches')),
('it_security', 'IT Security', 'Monitors access, unlocks accounts and reviews the audit trail.',
  JSON_ARRAY('dashboard.view','branches.view','users.view','users.unlock','roles.view','audit.view','notifications.view','scope.all_branches')),
('facility_management_officer', 'Facility Management Officer (legacy)', 'Legacy role retained for existing accounts. New accounts should use Asset Management Officer or Approving Authority. Cannot approve requests.',
  JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','locations.manage','users.view','items.view','items.manage','stock.view','requests.view','requests.fulfill','grv.view','grv.manage','giv.view','giv.manage','serials.view','serials.manage','assets.view','assets.manage','adjustments.view','returns.view','reports.view','notifications.view','scope.all_branches')),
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

-- scrypt hash of the local demo password (the password itself is not committed)
INSERT INTO users (id, full_name, username, email, password_hash, role_id, branch_id, department_id, status) VALUES
('u_admin', 'Tadesse Bekele', 'admin', 'admin@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'system_admin', 'br_ho', 'dp_it', 'active'),
('u_fmo', 'Meron Hailu', 'fm.officer', 'fm.officer@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'facility_management_officer', 'br_ho', 'dp_fm', 'active'),
('u_asset', 'Rahel Tesfaye', 'asset.officer', 'asset.officer@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'asset_management_officer', 'br_ho', 'dp_fm', 'active'),
('u_auth', 'Abebe Bikila', 'approving.authority', 'approving.authority@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'approving_authority', 'br_ho', 'dp_fin', 'active'),
('u_hr', 'Meseret Kassa', 'hr.officer', 'hr.officer@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'hr_officer', 'br_ho', 'dp_hr', 'active'),
('u_store_ho', 'Dawit Alemu', 'store.ho', 'store.ho@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'storekeeper', 'br_ho', 'dp_fm', 'active'),
('u_store_hws', 'Selamawit Desta', 'store.hws', 'store.hws@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'storekeeper', 'br_hws', 'dp_hws_ops', 'active'),
('u_bm_hws', 'Getachew Tilahun', 'manager.hws', 'manager.hws@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'branch_manager', 'br_hws', 'dp_hws_ops', 'active'),
('u_dh_hws', 'Mekdes Tadesse', 'department.head', 'department.head@sidamabank.et', 'scrypt$aca2c1668d74293dfbd7040c52d59fe2$56a39748a81c0db7068c7651fd0e8e486b3ca260be605390431785f82bed0f685284980639ac427400afde5d8b722c54ac5f13f9777d600c6c81970a0caf6cbe', 'department_head', 'br_hws', 'dp_hws_cs', 'active'),
('u_bm_yrg', 'Almaz Tesfaye', 'manager.yrg', 'manager.yrg@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'branch_manager', 'br_yrg', 'dp_yrg_ops', 'active'),
('u_dh_fin', 'Yonas Girma', 'head.finance', 'head.finance@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'department_head', 'br_ho', 'dp_fin', 'active'),
('u_emp', 'Hanna Wolde', 'employee.hws', 'employee.hws@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'employee', 'br_hws', 'dp_hws_cs', 'active'),
('u_emp_ho', 'Lydia Markos', 'employee.ho', 'employee.ho@sidamabank.et', 'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1', 'employee', 'br_ho', 'dp_fin', 'active'),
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

INSERT INTO items (id, item_code, name, description, category, unit_of_measurement, item_type, unit_cost, minimum_stock_level, maximum_stock_level, reorder_point, status, has_serial_numbers) VALUES
('it_01', 'STN-0001', 'A4 Copy Paper 80gsm', '500 sheets per ream', 'Stationery', 'Ream', 'consumable', 350.00, 50, 500, 100, 'active', 0),
('it_02', 'STN-0002', 'Ballpoint Pen, Blue', '50 pens per box', 'Stationery', 'Box', 'consumable', 90.00, 20, 200, 40, 'active', 0),
('it_03', 'PRN-0001', 'Toner Cartridge HP 26A', '', 'Printer Supplies', 'Piece', 'consumable', 4200.00, 5, 40, 10, 'active', 0),
('it_04', 'BKE-0001', 'Cash Counting Machine', '', 'Banking Equipment', 'Unit', 'fixed_asset', 18500.00, 0, 10, 1, 'active', 1),
('it_05', 'ITE-0001', 'Desktop Computer Dell OptiPlex', '', 'IT Equipment', 'Unit', 'fixed_asset', 95000.00, 2, 30, 5, 'active', 1),
('it_06', 'ITE-0002', 'Laptop Lenovo ThinkPad', '', 'IT Equipment', 'Unit', 'fixed_asset', 145000.00, 2, 20, 4, 'active', 1),
('it_07', 'FUR-0001', 'Ergonomic Office Chair', '', 'Furniture', 'Piece', 'fixed_asset', 8500.00, 2, 40, 5, 'active', 0),
('it_08', 'FUR-0002', 'Filing Cabinet, 4-Drawer', '', 'Furniture', 'Piece', 'fixed_asset', 12500.00, 1, 15, 2, 'active', 0),
('it_09', 'BST-0001', 'Passbook Forms', '', 'Banking Stationery', 'Pad', 'consumable', 120.00, 30, 300, 60, 'active', 0),
('it_10', 'BST-0002', 'Cheque Book Stock', '', 'Banking Stationery', 'Booklet', 'consumable', 250.00, 100, 1000, 200, 'active', 0),
('it_11', 'ITE-0003', 'UPS 1500VA', '', 'IT Equipment', 'Unit', 'fixed_asset', 28000.00, 1, 15, 3, 'active', 1),
('it_12', 'JAN-0001', 'Cleaning Detergent 5L', '', 'Janitorial', 'Jerrycan', 'consumable', 650.00, 5, 50, 10, 'active', 0),
('it_13', 'CSH-0001', 'Tamper-evident Seal Bags', '', 'Cash Handling', 'Pack', 'consumable', 180.00, 10, 100, 20, 'active', 0),
('it_14', 'STN-0003', 'Fax Paper Roll', 'Discontinued', 'Stationery', 'Roll', 'consumable', 90.00, 0, 20, 2, 'inactive', 0);

INSERT INTO stock_balances (id, item_id, location_id, on_hand_quantity, reserved_quantity) VALUES
('sb_01', 'it_01', 'lc_ho_wh', 320, 40),
('sb_02', 'it_01', 'lc_hws_st', 85, 10),
('sb_03', 'it_01', 'lc_yrg_st', 22, 0),
('sb_04', 'it_02', 'lc_ho_st', 64, 4),
('sb_05', 'it_02', 'lc_hws_st', 18, 2),
('sb_06', 'it_03', 'lc_ho_st', 9, 3),
('sb_07', 'it_04', 'lc_ho_wh', 4, 1),
('sb_08', 'it_05', 'lc_ho_it', 11, 2),
('sb_09', 'it_06', 'lc_ho_it', 3, 0),
('sb_10', 'it_07', 'lc_ho_wh', 26, 0),
('sb_11', 'it_08', 'lc_hws_ar', 2, 0),
('sb_12', 'it_09', 'lc_hws_st', 140, 20),
('sb_13', 'it_10', 'lc_ho_wh', 640, 120),
('sb_14', 'it_10', 'lc_hws_st', 150, 30),
('sb_15', 'it_11', 'lc_ho_it', 5, 0),
('sb_16', 'it_12', 'lc_ho_wh', 6, 0),
('sb_17', 'it_13', 'lc_hws_st', 35, 5),
('sb_18', 'it_13', 'lc_alw_st', 12, 0),
('sb_19', 'it_03', 'lc_hws_st', 6, 0);

-- Demonstration requests covering one-level, two-level and completed workflows.
INSERT INTO item_requests (id, reference, requester_id, department_id, branch_id, urgency, justification, needed_by, delivery_location_id, status, required_approval_levels, total_estimated_cost, submitted_at, updated_at) VALUES
('rq_001', 'REQ-2026-0001', 'u_emp', 'dp_hws_cs', 'br_hws', 'normal', 'Stationery for the new customer service onboarding intake.', '2026-12-15', 'lc_hws_st', 'pending_first', 1, 7000.00, '2026-11-25 09:20:00', '2026-11-25 09:20:00'),
('rq_002', 'REQ-2026-0002', 'u_emp', 'dp_hws_cs', 'br_hws', 'urgent', 'Replacement laptops for relationship officers attending the December banking workshop.', '2026-12-05', 'lc_hws_st', 'pending_first', 2, 290000.00, '2026-11-26 11:05:00', '2026-11-26 11:05:00'),
('rq_003', 'REQ-2026-0003', 'u_emp', 'dp_hws_cs', 'br_hws', 'normal', 'Cash counting machines for the expanded evening counter.', '2026-12-20', 'lc_hws_st', 'pending_second', 2, 37000.00, '2026-11-27 08:40:00', '2026-11-28 14:10:00'),
('rq_004', 'REQ-2026-0004', 'u_emp', 'dp_hws_cs', 'br_hws', 'normal', 'Toner cartridges for branch printers.', '2026-12-10', 'lc_hws_st', 'issued', 1, 21000.00, '2026-11-20 10:15:00', '2026-11-22 08:15:00'),
('rq_005', 'REQ-2026-0005', 'u_emp', 'dp_hws_cs', 'br_hws', 'normal', 'Stationery restock for the customer service counter.', '2026-12-18', 'lc_hws_st', 'approved', 1, 3500.00, '2026-11-28 13:45:00', '2026-11-29 07:10:00');

INSERT INTO item_request_lines (id, request_id, line_number, item_id, item_name, unit_of_measurement, item_type, quantity, issued_quantity, unit_cost, estimated_cost, requires_stock) VALUES
('irl_rq_001_1', 'rq_001', 1, 'it_01', 'A4 Copy Paper 80gsm', 'Ream', 'consumable', 20, 0, 350.00, 7000.00, 1),
('irl_rq_002_1', 'rq_002', 1, 'it_06', 'Laptop Lenovo ThinkPad', 'Unit', 'fixed_asset', 2, 0, 145000.00, 290000.00, 1),
('irl_rq_003_1', 'rq_003', 1, 'it_04', 'Cash Counting Machine', 'Unit', 'fixed_asset', 2, 0, 18500.00, 37000.00, 1),
('irl_rq_004_1', 'rq_004', 1, 'it_03', 'Toner Cartridge HP 26A', 'Piece', 'consumable', 5, 5, 4200.00, 21000.00, 1),
('irl_rq_005_1', 'rq_005', 1, 'it_01', 'A4 Copy Paper 80gsm', 'Ream', 'consumable', 10, 0, 350.00, 3500.00, 1);

INSERT INTO request_approvals (request_id, level, approver_id, approver_role, decision, comments, decided_at) VALUES
('rq_003', 1, 'u_bm_hws', 'branch_manager', 'approved', 'Business need confirmed for the branch counter.', '2026-11-28 14:10:00'),
('rq_004', 1, 'u_bm_hws', 'branch_manager', 'approved', 'Approved from branch stationery budget.', '2026-11-21 07:30:00'),
('rq_005', 1, 'u_bm_hws', 'branch_manager', 'approved', 'Approved for routine counter restock.', '2026-11-29 07:10:00');

-- Goods issue vouchers: one acknowledged against a request, one direct issue.
INSERT INTO goods_issue_vouchers (id, giv_number, request_id, issue_date, location_id, department_id, issued_to_user, issued_by, purpose, acknowledgement_reference, created_at) VALUES
('giv_001', 'GIV-2026-0001', 'rq_004', '2026-11-22', 'lc_hws_st', 'dp_hws_cs', 'u_emp', 'u_store_hws', 'Issued against REQ-2026-0004 — Toner Cartridge HP 26A.', 'ACK-2026-0001', '2026-11-22 08:15:00'),
('giv_002', 'GIV-2026-0002', NULL, '2026-11-18', 'lc_ho_it', 'dp_fin', 'u_auth', 'u_store_ho', 'Workstation setup for the Approving Authority office.', NULL, '2026-11-18 13:20:00');

INSERT INTO giv_items (giv_id, item_id, quantity, serial_numbers) VALUES
('giv_001', 'it_03', 5, NULL),
('giv_002', 'it_05', 1, JSON_ARRAY('SN-DELL-1004'));

-- Demonstration fulfillment: rq_004 has been fully issued from the branch store.
INSERT INTO request_fulfillments (request_id, line_id, giv_id, reference, location_id, quantity_issued, issued_by, issued_at, note, acknowledgement_reference) VALUES
('rq_004', 'irl_rq_004_1', 'giv_001', 'FUL-2026-0001', 'lc_hws_st', 5, 'u_store_hws', '2026-11-22 08:15:00', 'Handed to requester at the branch store.', 'ACK-2026-0001');

INSERT INTO stock_transactions (reference, transaction_type, direction, item_id, location_id, quantity, balance_after, related_request_id, giv_id, performed_by, performed_at, note) VALUES
('STX-2026-0001', 'REQUEST_ISSUE', 'out', 'it_03', 'lc_hws_st', 5, 4, 'rq_004', 'giv_001', 'u_store_hws', '2026-11-22 08:15:00', 'Issued against REQ-2026-0004.');


-- Sample Suppliers
INSERT INTO suppliers (id, name, tin_number, contact_person, phone, email, address, status) VALUES
('sup_001', 'Riti Alemu Kebede', 'TIN001234567', 'Riti Alemu', '+251-91-123-4567', 'riti@email.com', 'Addis Ababa, Bole', 'active'),
('sup_002', 'Ethiopian Office Supplies PLC', 'TIN002345678', 'Abebe Tadesse', '+251-11-234-5678', 'info@ethoffice.com', 'Addis Ababa, Merkato', 'active'),
('sup_003', 'Tech Solutions Ethiopia', 'TIN003456789', 'Meron Haile', '+251-91-345-6789', 'sales@techsol.et', 'Hawassa, Piazza', 'active'),
('sup_004', 'General Trading Company', 'TIN004567890', 'Dawit Kebede', '+251-91-456-7890', 'contact@gtc.et', 'Dire Dawa, Industrial Zone', 'active'),
('sup_005', 'Sidama Furniture & Fixtures', 'TIN005678901', 'Almaz Tesfaye', '+251-46-220-1234', 'info@sidamafurniture.com', 'Hawassa, Haile Selassie Street', 'active');

-- ---------------------------------------------------------------------------
-- Consumables, receiving and issuing demonstration data (Planning 3.1–3.7)
-- ---------------------------------------------------------------------------

-- Purchase invoice and goods receipts for stationery and IT equipment.
INSERT INTO purchase_receipts (id, receipt_number, supplier_id, purchase_date, total_before_vat, vat_amount, total_with_vat, payment_status, notes, created_by, created_at, updated_at) VALUES
('pr_001', 'PR-2026-0001', 'sup_002', '2026-11-10', 35000.00, 5250.00, 40250.00, 'paid', 'Q4 stationery replenishment.', 'u_asset', '2026-11-10 08:00:00', '2026-11-10 08:00:00');

INSERT INTO purchase_receipt_items (receipt_id, item_id, quantity, unit_price, line_total_before_vat, vat_amount, line_total_with_vat, serial_numbers) VALUES
('pr_001', 'it_01', 100, 350.00, 35000.00, 5250.00, 40250.00, NULL);

INSERT INTO goods_receiving_vouchers (id, grv_number, receipt_id, received_date, location_id, received_by, inspected_by, inspection_notes, status, created_at, updated_at) VALUES
('grv_001', 'GRV-2026-0001', 'pr_001', '2026-11-12', 'lc_ho_wh', 'u_store_ho', 'u_asset', '100 reams received in sealed cartons and inspected.', 'accepted', '2026-11-12 09:30:00', '2026-11-12 10:00:00'),
('grv_002', 'GRV-2026-0002', NULL, '2026-11-30', 'lc_hws_st', 'u_store_hws', NULL, 'Six toner cartridges delivered against procurement reference PR-2026-0009; awaiting inspection.', 'pending', '2026-11-30 07:45:00', '2026-11-30 07:45:00'),
('grv_003', 'GRV-2026-0003', NULL, '2026-10-15', 'lc_ho_it', 'u_store_ho', 'u_asset', 'IT equipment checked against the asset register on delivery.', 'accepted', '2026-10-15 11:00:00', '2026-10-15 11:30:00');

INSERT INTO grv_items (grv_id, item_id, quantity, serial_numbers, condition_notes) VALUES
('grv_001', 'it_01', 100, NULL, 'Sealed cartons, no damage.'),
('grv_002', 'it_03', 6, NULL, 'Pending physical inspection.'),
('grv_003', 'it_05', 4, JSON_ARRAY('SN-DELL-1001','SN-DELL-1002','SN-DELL-1003','SN-DELL-1004'), 'Desktop computers with monitors and keyboards.'),
('grv_003', 'it_06', 2, JSON_ARRAY('SN-LEN-2001','SN-LEN-2002'), 'Laptops with chargers.');

INSERT INTO stock_transactions (reference, transaction_type, direction, item_id, location_id, quantity, balance_after, grv_id, performed_by, performed_at, note) VALUES
('STX-2026-0004', 'RECEIPT', 'in', 'it_01', 'lc_ho_wh', 100, 320, 'grv_001', 'u_store_ho', '2026-11-12 10:00:00', 'Received on GRV-2026-0001.'),
('STX-2026-0005', 'RECEIPT', 'in', 'it_05', 'lc_ho_it', 4, 12, 'grv_003', 'u_store_ho', '2026-10-15 11:30:00', 'Received on GRV-2026-0003.'),
('STX-2026-0006', 'RECEIPT', 'in', 'it_06', 'lc_ho_it', 2, 3, 'grv_003', 'u_store_ho', '2026-10-15 11:30:00', 'Received on GRV-2026-0003.');

-- Direct issue: the desktop on GIV-2026-0002 is written to the same ledger.
INSERT INTO stock_transactions (reference, transaction_type, direction, item_id, location_id, quantity, balance_after, giv_id, performed_by, performed_at, note) VALUES
('STX-2026-0007', 'REQUEST_ISSUE', 'out', 'it_05', 'lc_ho_it', 1, 11, 'giv_002', 'u_store_ho', '2026-11-18 13:20:00', 'Direct issue on GIV-2026-0002 to the Approving Authority office.');

-- Serial numbers received on GRV-2026-0003; one desktop has been issued.
INSERT INTO item_serial_numbers (serial_number, item_id, current_location_id, current_user_id, status, received_date, issue_date, grv_id, giv_id, notes) VALUES
('SN-DELL-1001', 'it_05', 'lc_ho_it', NULL, 'in_stock', '2026-10-15', NULL, 'grv_003', NULL, 'Desktop with monitor, keyboard and mouse.'),
('SN-DELL-1002', 'it_05', 'lc_ho_it', NULL, 'in_stock', '2026-10-15', NULL, 'grv_003', NULL, 'Desktop with monitor, keyboard and mouse.'),
('SN-DELL-1003', 'it_05', 'lc_ho_it', NULL, 'in_stock', '2026-10-15', NULL, 'grv_003', NULL, 'Desktop with monitor, keyboard and mouse.'),
('SN-DELL-1004', 'it_05', NULL, 'u_auth', 'issued', '2026-10-15', '2026-11-18', 'grv_003', 'giv_002', 'Assigned to the Approving Authority office.'),
('SN-LEN-2001', 'it_06', 'lc_ho_it', NULL, 'in_stock', '2026-10-15', NULL, 'grv_003', NULL, 'Laptop with charger.'),
('SN-LEN-2002', 'it_06', 'lc_ho_it', NULL, 'in_stock', '2026-10-15', NULL, 'grv_003', NULL, 'Laptop with charger.');

-- Stock adjustments and write-offs (3.6). ADJ-2026-0001 is already posted.
INSERT INTO stock_adjustments (id, reference, item_id, location_id, direction, reason, quantity, explanation, evidence_reference, status, requested_by, requested_at, decided_by, decided_at, decision_comments, transaction_reference, created_at, updated_at) VALUES
('adj_001', 'ADJ-2026-0001', 'it_12', 'lc_ho_wh', 'decrease', 'damage', 2, 'Two jerrycans leaked in the warehouse during handling and were written off.', 'INC-2026-014', 'approved', 'u_store_ho', '2026-11-26 09:10:00', 'u_auth', '2026-11-27 08:30:00', 'Incident report reviewed and approved.', 'STX-2026-0002', '2026-11-26 09:10:00', '2026-11-27 08:30:00'),
('adj_002', 'ADJ-2026-0002', 'it_13', 'lc_hws_st', 'decrease', 'counting_error', 1, 'Physical count found one pack fewer than the system balance on the shelf.', 'COUNT-2026-11', 'pending', 'u_store_hws', '2026-11-30 14:05:00', NULL, NULL, '', NULL, '2026-11-30 14:05:00', '2026-11-30 14:05:00');

INSERT INTO stock_transactions (reference, transaction_type, direction, item_id, location_id, quantity, balance_after, performed_by, performed_at, note) VALUES
('STX-2026-0002', 'ADJUSTMENT', 'out', 'it_12', 'lc_ho_wh', 2, 6, 'u_auth', '2026-11-27 08:30:00', 'Stock adjustment ADJ-2026-0001: damage — two leaking jerrycans.');

-- Item returns (3.7): serviceable stock restocked, damaged stock under inspection.
INSERT INTO item_returns (id, reference, request_id, item_id, location_id, quantity, reason, item_condition, outcome, status, returning_user_id, returning_name, received_by, evidence_reference, inspection_notes, returned_at, transaction_reference) VALUES
('ret_001', 'RET-2026-0001', 'rq_004', 'it_03', 'lc_hws_st', 2, 'unused', 'serviceable', 'restock', 'restocked', 'u_emp', 'Hanna Wolde', 'u_store_hws', 'RET-FORM-2026-018', NULL, '2026-11-30 10:20:00', 'STX-2026-0003'),
('ret_002', 'RET-2026-0002', NULL, 'it_02', 'lc_hws_st', 2, 'damaged', 'damaged', 'inspection', 'under_inspection', 'u_emp', 'Hanna Wolde', 'u_store_hws', 'RET-FORM-2026-019', 'Two boxes water-damaged; assess whether the pens can be salvaged.', '2026-11-29 15:40:00', NULL);

INSERT INTO stock_transactions (reference, transaction_type, direction, item_id, location_id, quantity, balance_after, performed_by, performed_at, note) VALUES
('STX-2026-0003', 'RETURN', 'in', 'it_03', 'lc_hws_st', 2, 6, 'u_store_hws', '2026-11-30 10:20:00', 'Return RET-2026-0001 received from Hanna Wolde.');

-- In-app notifications for low stock, outstanding balances and approvals.
INSERT INTO notifications (id, user_id, type, title, body, entity_type, entity_id, read_at, created_at) VALUES
('ntf_001', 'u_store_hws', 'low_stock', 'Toner Cartridge HP 26A is below minimum stock', '4 available at Hawassa Branch Store; the minimum is 5. Raise a purchase through the procurement unit.', 'stock', 'it_03:lc_hws_st', NULL, '2026-11-22 08:16:00'),
('ntf_002', 'u_emp', 'outstanding_balance', 'Outstanding balance can be supplied on REQ-2026-0005', '10 Ream(s) of A4 Copy Paper 80gsm are now available at Head Office Central Warehouse. Arrange the next delivery.', 'request', 'rq_005', NULL, '2026-11-28 12:00:00'),
('ntf_003', 'u_store_hws', 'adjustment_decision', 'ADJ-2026-0002 submitted for approval', 'A count correction of 1 Pack of Tamper-evident Seal Bags is awaiting Approving Authority review.', 'stock_adjustment', 'adj_002', '2026-11-30 15:00:00', '2026-11-30 14:06:00');

-- ---------------------------------------------------------------------------
-- Fixed asset lifecycle demonstration data (Planning 3.8–3.15)
-- ---------------------------------------------------------------------------

-- Assets received from GRV-2026-0003 (IT equipment) and other registers.
INSERT INTO fixed_assets (id, asset_code, item_id, grv_id, name, description, category, make_model, serial_number, acquisition_date, acquisition_cost, condition_status, status, branch_id, department_id, location_id, custodian_user_id, custodian_name, notes, created_by, created_at, updated_at) VALUES
('ast_001', 'AST-2026-00001', 'it_05', 'grv_003', 'Desktop Computer Dell OptiPlex', 'OptiPlex 7090 with monitor, keyboard and mouse.', 'IT Equipment', 'Dell OptiPlex 7090', 'SN-DELL-1001', '2026-10-15', 95000.00, 'good', 'transfer_pending', 'br_ho', 'dp_fin', 'lc_ho_it', 'u_dh_fin', 'Yonas Girma', 'Assigned to the Finance Department Head; transfer to the Approving Authority initiated.', 'u_asset', '2026-10-15 11:35:00', '2026-12-01 09:15:00'),
('ast_002', 'AST-2026-00002', 'it_05', 'grv_003', 'Desktop Computer Dell OptiPlex', 'OptiPlex 7090 with monitor, keyboard and mouse.', 'IT Equipment', 'Dell OptiPlex 7090', 'SN-DELL-1002', '2026-10-15', 95000.00, 'good', 'assigned', 'br_ho', 'dp_fin', 'lc_ho_it', 'u_appr', 'Bereket Lemma', 'Assigned to the credit review desk.', 'u_asset', '2026-10-15 11:36:00', '2026-10-16 08:30:00'),
('ast_003', 'AST-2026-00003', 'it_06', 'grv_003', 'Laptop Lenovo ThinkPad', 'ThinkPad T14 with charger.', 'IT Equipment', 'Lenovo ThinkPad T14', 'SN-LEN-2001', '2026-10-15', 145000.00, 'good', 'assigned', 'br_ho', 'dp_fin', 'lc_ho_it', 'u_auth', 'Abebe Bikila', 'Issued to the Approving Authority for field reviews.', 'u_asset', '2026-10-15 11:37:00', '2026-10-17 10:00:00'),
('ast_004', 'AST-2026-00004', 'it_06', 'grv_003', 'Laptop Lenovo ThinkPad', 'ThinkPad T14 with charger.', 'IT Equipment', 'Lenovo ThinkPad T14', 'SN-LEN-2002', '2026-10-15', 145000.00, 'new', 'in_stock', 'br_ho', 'dp_fm', 'lc_ho_it', NULL, NULL, 'Spare laptop held in the IT equipment store.', 'u_asset', '2026-10-15 11:38:00', '2026-10-15 11:38:00'),
('ast_005', 'AST-2026-00005', 'it_07', NULL, 'Ergonomic Office Chair', 'Mesh-back ergonomic chair.', 'Furniture', 'Sidama Ergo 200', NULL, '2026-08-02', 8500.00, 'good', 'assigned', 'br_hws', 'dp_hws_cs', 'lc_hws_st', 'u_emp', 'Hanna Wolde', 'Custody of the customer service workstation.', 'u_asset', '2026-08-02 09:00:00', '2026-12-02 08:00:00'),
('ast_006', 'AST-2026-00006', 'it_08', NULL, 'Filing Cabinet, 4-Drawer', 'Fire-resistant four-drawer cabinet.', 'Furniture', 'Sidama Secure 4D', NULL, '2026-07-11', 12500.00, 'good', 'transfer_pending', 'br_hws', 'dp_hws_ops', 'lc_hws_st', NULL, NULL, 'Held in the branch store; custody transfer requested by the Branch Manager.', 'u_asset', '2026-07-11 10:30:00', '2026-12-03 14:20:00'),
('ast_007', 'AST-2026-00007', 'it_04', NULL, 'Cash Counting Machine', 'Heavy-duty note counter.', 'Banking Equipment', 'Glory GFS-120', 'CCM-2021-034', '2026-06-18', 18500.00, 'poor', 'under_maintenance', 'br_hws', 'dp_hws_ops', 'lc_hws_st', 'u_store_hws', 'Selamawit Desta', 'Note feeder jamming repeatedly; with the external vendor for repair.', 'u_asset', '2026-06-18 08:45:00', '2026-12-04 09:10:00'),
('ast_008', 'AST-2026-00008', 'it_11', NULL, 'UPS 1500VA', 'Rack-mounted uninterruptible power supply.', 'IT Equipment', 'APC Smart-UPS 1500', 'UPS-2021-077', '2026-05-09', 28000.00, 'good', 'reported_missing', 'br_ho', 'dp_it', 'lc_ho_it', 'u_sec', 'Samuel Mekonnen', 'Reported missing after the server room relocation; security investigation open.', 'u_asset', '2026-05-09 14:00:00', '2026-12-05 16:40:00'),
('ast_009', 'AST-2026-00009', 'it_05', NULL, 'Desktop Computer Dell OptiPlex', 'OptiPlex 3070, out of warranty.', 'IT Equipment', 'Dell OptiPlex 3070', 'SN-DELL-0770', '2020-03-12', 72000.00, 'damaged', 'in_stock', 'br_alw', 'dp_alw_ops', 'lc_alw_st', NULL, NULL, 'Motherboard failure; disposal request pending approval.', 'u_asset', '2020-03-12 10:00:00', '2026-12-05 11:25:00'),
('ast_010', 'AST-2026-00010', 'it_06', NULL, 'Laptop Lenovo ThinkPad', 'ThinkPad E14 with charger.', 'IT Equipment', 'Lenovo ThinkPad E14', 'SN-LEN-3010', '2024-02-20', 132000.00, 'fair', 'assigned', 'br_yrg', 'dp_yrg_ops', 'lc_yrg_st', 'u_emp_yrg', 'Kebede Sorsa', 'Custody of the departing Yirgalem operations officer.', 'u_asset', '2024-02-20 09:30:00', '2026-12-06 08:15:00'),
('ast_011', 'AST-2026-00011', 'it_08', NULL, 'Filing Cabinet, 4-Drawer', 'Cabinet damaged beyond economical repair.', 'Furniture', 'Sidama Secure 4D', NULL, '2019-11-04', 11000.00, 'damaged', 'disposed', 'br_alw', 'dp_alw_ops', NULL, NULL, NULL, 'Disposed as scrap under authority approval DSP-2026-0002.', 'u_asset', '2019-11-04 09:00:00', '2026-11-28 15:00:00');

-- Custody and lifecycle history. asset_events is append-only.
INSERT INTO asset_events (asset_id, event_type, from_user_id, from_name, to_user_id, to_name, to_employee_number, department_id, location_id, condition_status, acknowledgement_reference, reference_type, reference_id, details, performed_by, performed_at) VALUES
('ast_001', 'registered', NULL, NULL, 'u_dh_fin', 'Yonas Girma', 'EMP-2019-004', 'dp_fin', 'lc_ho_it', 'good', 'GRV-2026-0003', NULL, NULL, 'Asset registered from GRV-2026-0003.', 'u_asset', '2026-10-15 11:35:00'),
('ast_001', 'transfer_requested', 'u_dh_fin', 'Yonas Girma', 'u_auth', 'Abebe Bikila', 'EMP-2018-001', 'dp_fin', 'lc_ho_it', 'good', NULL, 'asset_transfer', 'trf_002', 'Transfer requested so the Approving Authority can use the desktop for final approvals.', 'u_asset', '2026-12-01 09:15:00'),
('ast_002', 'registered', NULL, NULL, 'u_appr', 'Bereket Lemma', 'EMP-2019-013', 'dp_fin', 'lc_ho_it', 'good', 'GRV-2026-0003', NULL, NULL, 'Asset registered from GRV-2026-0003.', 'u_asset', '2026-10-15 11:36:00'),
('ast_003', 'registered', NULL, NULL, 'u_auth', 'Abebe Bikila', 'EMP-2018-001', 'dp_fin', 'lc_ho_it', 'good', 'GRV-2026-0003', NULL, NULL, 'Asset registered from GRV-2026-0003.', 'u_asset', '2026-10-15 11:37:00'),
('ast_004', 'registered', NULL, NULL, NULL, NULL, NULL, 'dp_fm', 'lc_ho_it', 'new', 'GRV-2026-0003', NULL, NULL, 'Asset registered and retained in the IT store.', 'u_asset', '2026-10-15 11:38:00'),
('ast_005', 'registered', NULL, NULL, 'u_emp', 'Hanna Wolde', 'EMP-2023-031', 'dp_hws_cs', 'lc_hws_st', 'good', 'AST-FORM-2026-018', NULL, NULL, 'Asset assigned to the customer service workstation.', 'u_asset', '2026-08-02 09:00:00'),
('ast_006', 'registered', NULL, NULL, NULL, NULL, NULL, 'dp_hws_ops', 'lc_hws_st', 'good', 'REG-2026-044', NULL, NULL, 'Asset registered into the Hawassa branch register.', 'u_asset', '2026-07-11 10:30:00'),
('ast_006', 'transfer_requested', NULL, NULL, 'u_bm_hws', 'Getachew Tilahun', 'EMP-2017-002', 'dp_hws_ops', 'lc_hws_st', 'good', NULL, 'asset_transfer', 'trf_001', 'Transfer requested for the Branch Manager office.', 'u_asset', '2026-12-03 14:20:00'),
('ast_007', 'registered', NULL, NULL, 'u_store_hws', 'Selamawit Desta', 'EMP-2020-009', 'dp_hws_ops', 'lc_hws_st', 'poor', 'REG-2026-039', NULL, NULL, 'Asset registered into the Hawassa branch register.', 'u_asset', '2026-06-18 08:45:00'),
('ast_007', 'maintenance_requested', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'asset_maintenance', 'mnt_001', 'Fault reported: the note feeder jams and miscounts notes.', 'u_store_hws', '2026-12-04 09:10:00'),
('ast_007', 'maintenance_reviewed', NULL, NULL, NULL, NULL, NULL, 'dp_hws_ops', NULL, NULL, NULL, 'asset_maintenance', 'mnt_001', 'External repair route selected; estimated cost ETB 18,500 requires Approving Authority approval.', 'u_asset', '2026-12-04 10:30:00'),
('ast_008', 'registered', NULL, NULL, 'u_sec', 'Samuel Mekonnen', 'EMP-2020-022', 'dp_it', 'lc_ho_it', 'good', 'REG-2026-021', NULL, NULL, 'Asset registered to the IT security office.', 'u_asset', '2026-05-09 14:00:00'),
('ast_008', 'loss_reported', 'u_sec', 'Samuel Mekonnen', NULL, NULL, NULL, 'dp_it', 'lc_ho_it', NULL, NULL, 'asset_loss', 'los_001', 'Loss reported: UPS not found after the server room relocation.', 'u_sec', '2026-12-05 16:40:00'),
('ast_009', 'registered', NULL, NULL, NULL, NULL, NULL, 'dp_alw_ops', 'lc_alw_st', 'damaged', 'REG-2020-014', NULL, NULL, 'Asset registered at the Aleta Wondo branch.', 'u_asset', '2020-03-12 10:00:00'),
('ast_009', 'disposal_requested', NULL, NULL, NULL, NULL, NULL, 'dp_alw_ops', 'lc_alw_st', NULL, NULL, 'asset_disposal', 'dsp_001', 'Disposal requested after motherboard failure; proposed method scrap.', 'u_asset', '2026-12-05 11:25:00'),
('ast_010', 'registered', NULL, NULL, 'u_emp_yrg', 'Kebede Sorsa', 'EMP-2024-041', 'dp_yrg_ops', 'lc_yrg_st', 'fair', 'AST-FORM-2024-006', NULL, NULL, 'Asset assigned to the Yirgalem operations officer.', 'u_asset', '2024-02-20 09:30:00'),
('ast_011', 'registered', NULL, NULL, NULL, NULL, NULL, 'dp_alw_ops', NULL, 'damaged', 'REG-2019-031', NULL, NULL, 'Asset registered at the Aleta Wondo branch.', 'u_asset', '2019-11-04 09:00:00'),
('ast_011', 'disposal_requested', NULL, NULL, NULL, NULL, NULL, 'dp_alw_ops', NULL, NULL, NULL, 'asset_disposal', 'dsp_002', 'Disposal requested after irreparable water damage.', 'u_asset', '2026-11-20 09:00:00'),
('ast_011', 'disposal_completed', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'DSP-2026-0002', 'asset_disposal', 'dsp_002', 'Asset disposed as scrap; Asset ID retired and never reused.', 'u_asset', '2026-11-28 15:00:00');

-- Custody transfers: one awaiting receiving approval, one approved and awaiting receipt.
INSERT INTO asset_transfers (id, reference, asset_id, from_user_id, from_name, from_department_id, to_user_id, to_name, to_employee_number, to_department_id, to_location_id, reason, condition_before, status, initiated_by, initiated_at, receiving_approved_by, receiving_approved_at, decision_comments, notes, created_at, updated_at) VALUES
('trf_001', 'TRF-2026-0001', 'ast_006', NULL, NULL, 'dp_hws_ops', 'u_bm_hws', 'Getachew Tilahun', 'EMP-2017-002', 'dp_hws_ops', 'lc_hws_st', 'Cabinet needed in the Branch Manager office for confidential records.', 'good', 'pending_receiving_approval', 'u_asset', '2026-12-03 14:20:00', NULL, NULL, '', 'Moved from the branch store to the Branch Manager office.', '2026-12-03 14:20:00', '2026-12-03 14:20:00'),
('trf_002', 'TRF-2026-0002', 'ast_001', 'u_dh_fin', 'Yonas Girma', 'dp_fin', 'u_auth', 'Abebe Bikila', 'EMP-2018-001', 'dp_fin', 'lc_ho_it', 'The Approving Authority needs a dedicated workstation for final approvals.', 'good', 'approved', 'u_asset', '2026-12-01 09:15:00', 'u_auth', '2026-12-01 15:40:00', 'Approved; arrange receipt and record the condition on handover.', 'Receipt pending.', '2026-12-01 09:15:00', '2026-12-01 15:40:00');

-- Maintenance: an above-threshold external repair awaiting Approving Authority approval.
INSERT INTO asset_maintenance (id, reference, asset_id, reported_by, reported_at, fault_description, diagnosis, route, vendor, estimated_cost, repair_cost, approved_by, approved_at, status, final_condition, scheduled_for, completed_by, completed_at, acknowledgement_reference, notes, created_at, updated_at) VALUES
('mnt_001', 'MNT-2026-0001', 'ast_007', 'u_store_hws', '2026-12-04 09:10:00', 'Note feeder jams and counts notes incorrectly during the evening counter.', 'Feeder roller worn and sensor misaligned; vendor can replace both.', 'external', 'Hawassa Office Equipment Services', 18500.00, 0.00, NULL, NULL, 'pending_authority', NULL, '2026-12-09', NULL, NULL, NULL, 'Repair exceeds the ETB 10,000 threshold, so Approving Authority clearance is required.', '2026-12-04 09:10:00', '2026-12-04 10:30:00');

-- Loss case: missing UPS under investigation.
INSERT INTO asset_losses (id, reference, asset_id, loss_type, reported_by, reported_at, circumstances, evidence_reference, status, investigation_findings, responsible_party, previous_status, recovered_at, decided_by, decided_at, decision_reference, created_at, updated_at) VALUES
('los_001', 'LOS-2026-0001', 'ast_008', 'missing', 'u_sec', '2026-12-05 16:40:00', 'The UPS was not found when the server room was reopened after relocation. Last seen on 2026-11-28.', 'SEC-INC-2026-011', 'investigating', 'Access logs show the server room was unlocked overnight on 2026-11-29; security is interviewing the relocation crew.', 'Relocation contractor (under review)', 'assigned', NULL, NULL, NULL, NULL, '2026-12-05 16:40:00', '2026-12-06 09:20:00');

-- Disposals: one awaiting approval, one completed as scrap.
INSERT INTO asset_disposals (id, reference, asset_id, reason, condition_notes, inspection_results, proposed_method, method, status, requested_by, requested_at, decided_by, decided_at, decision_comments, disposed_by, disposed_at, evidence_reference, created_at, updated_at) VALUES
('dsp_001', 'DSP-2026-0001', 'ast_009', 'Motherboard failure; repair is uneconomic and the unit is out of warranty.', 'Does not power on; case and peripherals are damaged.', 'Technician confirmed the motherboard and power supply have failed.', 'scrap', NULL, 'pending', 'u_asset', '2026-12-05 11:25:00', NULL, NULL, '', NULL, NULL, NULL, '2026-12-05 11:25:00', '2026-12-05 11:25:00'),
('dsp_002', 'DSP-2026-0002', 'ast_011', 'Cabinet water-damaged beyond economical repair.', 'Rails rusted, drawers seized and panels warped.', 'Facilities assessment recommended scrap.', 'scrap', 'scrap', 'completed', 'u_asset', '2026-11-20 09:00:00', 'u_auth', '2026-11-22 10:15:00', 'Approved for scrap; dispose through the approved contractor.', 'u_asset', '2026-11-28 15:00:00', 'DSP-FORM-2026-002', '2026-11-20 09:00:00', '2026-11-28 15:00:00');

-- Physical verification: one round still counting, one reconciled and locked.
INSERT INTO verification_rounds (id, reference, scope_type, scope_id, scope_label, period_start, period_end, status, created_by, created_at, reconciled_by, reconciled_at, approved_by, approved_at, notes, updated_at) VALUES
('ver_001', 'VER-2026-0001', 'category', NULL, 'IT Equipment', '2026-11-01', '2026-11-30', 'counting', 'u_asset', '2026-12-01 08:00:00', NULL, NULL, NULL, NULL, 'Quarterly count of IT equipment at Head Office.', '2026-12-01 08:00:00'),
('ver_002', 'VER-2026-0002', 'location', 'lc_hws_st', 'Hawassa Branch Store', '2026-10-01', '2026-10-31', 'locked', 'u_asset', '2026-11-02 08:00:00', 'u_asset', '2026-11-08 14:00:00', 'u_auth', '2026-11-10 09:30:00', 'Annual branch store count; no unresolved variances.', '2026-11-10 09:30:00');

INSERT INTO verification_lines (id, round_id, asset_id, item_id, location_id, expected_quantity, counted_quantity, result, notes, counted_by, counted_at, adjustment_id) VALUES
('vln_001', 'ver_001', 'ast_001', NULL, 'lc_ho_it', 1, 1, 'matched', 'Found on the Finance Department Head desk.', 'u_asset', '2026-12-02 09:10:00', NULL),
('vln_002', 'ver_001', 'ast_003', NULL, 'lc_ho_it', 1, 1, 'matched', 'With the Approving Authority.', 'u_asset', '2026-12-02 09:15:00', NULL),
('vln_003', 'ver_001', 'ast_004', NULL, 'lc_ho_it', 1, NULL, 'pending', 'Spare laptop not yet counted.', NULL, NULL, NULL),
('vln_004', 'ver_002', 'ast_005', NULL, 'lc_hws_st', 1, 1, 'matched', 'Chair at the customer service workstation.', 'u_asset', '2026-11-05 10:00:00', NULL),
('vln_005', 'ver_002', 'ast_006', NULL, 'lc_hws_st', 1, 1, 'matched', 'Cabinet in the branch store.', 'u_asset', '2026-11-05 10:05:00', NULL);

-- Employee clearance: an exit case with an outstanding laptop and a department transfer
-- retaining a chair that needs new department head approval.
INSERT INTO clearances (id, reference, kind, employee_user_id, employee_name, employee_number, department_id, new_department_id, status, initiated_by, initiated_at, completed_by, completed_at, new_department_approved_by, new_department_approved_at, evidence_reference, notes, created_at, updated_at) VALUES
('clr_001', 'CLR-2026-0001', 'exit', 'u_emp_yrg', 'Kebede Sorsa', 'EMP-2024-041', 'dp_yrg_ops', NULL, 'items_outstanding', 'u_hr', '2026-12-06 08:15:00', NULL, NULL, NULL, NULL, NULL, 'Exit clearance opened on the employee resignation letter.', '2026-12-06 08:15:00', '2026-12-06 08:15:00'),
('clr_002', 'CLR-2026-0002', 'department_transfer', 'u_emp', 'Hanna Wolde', 'EMP-2023-031', 'dp_hws_cs', 'dp_hws_ops', 'items_outstanding', 'u_hr', '2026-12-02 08:00:00', NULL, NULL, NULL, NULL, NULL, 'Internal transfer to Branch Operations; chair retained by the employee.', '2026-12-02 08:00:00', '2026-12-03 09:00:00');

INSERT INTO clearance_items (id, clearance_id, asset_id, item_id, expected_quantity, returned_quantity, decision, status, return_id, notes, updated_at) VALUES
('cli_001', 'clr_001', 'ast_010', NULL, 1, 0, 'pending', 'outstanding', NULL, 'Laptop must be returned before the exit clearance closes.', '2026-12-06 08:15:00'),
('cli_002', 'clr_002', 'ast_005', NULL, 1, 0, 'retained', 'retained', NULL, 'Retained for use in the new department; awaiting new Department Head approval.', '2026-12-03 09:00:00');

-- Approval delegations. Only the System Administrator sets these up on written instruction.
INSERT INTO delegations (id, delegator_user_id, delegate_user_id, starts_on, ends_on, reason, status, created_by, created_at, revoked_by, revoked_at) VALUES
('dlg_001', 'u_auth', 'u_dh_fin', '2026-12-01', '2026-12-20', 'Approving Authority on annual leave; written instruction dated 2026-11-28 authorises the Finance Department Head to approve during the period.', 'active', 'u_admin', '2026-11-28 14:00:00', NULL, NULL),
('dlg_002', 'u_bm_hws', 'u_store_hws', '2026-11-01', '2026-11-10', 'Branch Manager on official duty; delegation revoked early when the manager returned.', 'revoked', 'u_admin', '2026-10-30 09:00:00', 'u_admin', '2026-11-04 11:30:00');

INSERT INTO notifications (id, user_id, type, title, body, entity_type, entity_id, read_at, created_at) VALUES
('ntf_004', 'u_auth', 'asset_maintenance', 'MNT-2026-0001 needs authority approval', 'Cash Counting Machine AST-2026-00007: external repair estimated at ETB 18,500.', 'asset_maintenance', 'mnt_001', NULL, '2026-12-04 10:31:00'),
('ntf_005', 'u_bm_hws', 'asset_transfer', 'TRF-2026-0001 awaiting your approval', 'Filing Cabinet AST-2026-00006 is being transferred to your office.', 'asset_transfer', 'trf_001', NULL, '2026-12-03 14:21:00'),
('ntf_006', 'u_hr', 'clearance', 'CLR-2026-0001 has outstanding items', 'Kebede Sorsa has one asset outstanding. Record the return before closing the exit clearance.', 'clearance', 'clr_001', NULL, '2026-12-06 08:16:00');
