import 'server-only'
import type { Branch, Department, Item, Location, StockBalance, User } from '@/lib/types'

// scrypt hash of the local demo password (same value as db/seed.sql).
// The password itself comes from IAMS_DEMO_PASSWORD and is never committed.
export const SEED_PASSWORD_HASH =
  'scrypt$5b1d4a0f7c3e9a2b6d8f1e4c7a9b2d3e$23ab57e9ff2fac0d76ab672947100f86f2c5ca5fde6bc11552a402ca206a97aa744e26c9a5b6127a9d9cc646a40a9b6d5aa8be96837c012ba32abc2bf4c8cbf1'

const T = '2026-01-05T08:00:00.000Z'

const branch = (id: string, name: string, code: string, status: Branch['status'] = 'active'): Branch => ({
  id,
  name,
  code,
  status,
  createdAt: T,
  updatedAt: T,
})

export const seedBranches: Branch[] = [
  branch('br_ho', 'Head Office', 'HO-000'),
  branch('br_hws', 'Hawassa Main Branch', 'HWS-001'),
  branch('br_yrg', 'Yirgalem Branch', 'YRG-002'),
  branch('br_alw', 'Aleta Wondo Branch', 'ALW-003'),
  branch('br_dla', 'Dilla Branch', 'DLA-004'),
  branch('br_bns', 'Bensa Branch', 'BNS-005', 'inactive'),
]

const dept = (id: string, name: string, branchId: string): Department => ({
  id,
  name,
  branchId,
  status: 'active',
  createdAt: T,
  updatedAt: T,
})

export const seedDepartments: Department[] = [
  dept('dp_fm', 'Facility Management', 'br_ho'),
  dept('dp_it', 'Information Technology', 'br_ho'),
  dept('dp_audit', 'Internal Audit', 'br_ho'),
  dept('dp_fin', 'Finance', 'br_ho'),
  dept('dp_hr', 'Human Resources', 'br_ho'),
  dept('dp_hws_ops', 'Branch Operations', 'br_hws'),
  dept('dp_hws_cs', 'Customer Service', 'br_hws'),
  dept('dp_yrg_ops', 'Branch Operations', 'br_yrg'),
  dept('dp_alw_ops', 'Branch Operations', 'br_alw'),
  dept('dp_dla_ops', 'Branch Operations', 'br_dla'),
]

const user = (
  id: string,
  fullName: string,
  username: string,
  roleId: User['roleId'],
  branchId: string,
  departmentId: string | null,
  status: User['status'] = 'active',
): User => ({
  id,
  fullName,
  username,
  email: `${username}@sidamabank.et`,
  passwordHash: SEED_PASSWORD_HASH,
  roleId,
  branchId,
  departmentId,
  status,
  failedLoginAttempts: 0,
  lockedUntil: null,
  lastLoginAt: null,
  createdAt: T,
  updatedAt: T,
})

export const seedUsers: User[] = [
  user('u_admin', 'Tadesse Bekele', 'admin', 'system_admin', 'br_ho', 'dp_it'),
  user('u_fmo', 'Meron Hailu', 'fm.officer', 'facility_management_officer', 'br_ho', 'dp_fm'),
  user('u_asset', 'Rahel Tesfaye', 'asset.officer', 'asset_management_officer', 'br_ho', 'dp_fm'),
  user('u_auth', 'Abebe Bikila', 'approving.authority', 'approving_authority', 'br_ho', 'dp_fin'),
  user('u_hr', 'Meseret Kassa', 'hr.officer', 'hr_officer', 'br_ho', 'dp_hr'),
  user('u_store_ho', 'Dawit Alemu', 'store.ho', 'storekeeper', 'br_ho', 'dp_fm'),
  user('u_store_hws', 'Selamawit Desta', 'store.hws', 'storekeeper', 'br_hws', 'dp_hws_ops'),
  user('u_bm_hws', 'Getachew Tilahun', 'manager.hws', 'branch_manager', 'br_hws', 'dp_hws_ops'),
  user('u_dh_hws', 'Mekdes Tadesse', 'department.head', 'department_head', 'br_hws', 'dp_hws_cs'),
  user('u_bm_yrg', 'Almaz Tesfaye', 'manager.yrg', 'branch_manager', 'br_yrg', 'dp_yrg_ops'),
  user('u_dh_fin', 'Yonas Girma', 'head.finance', 'department_head', 'br_ho', 'dp_fin'),
  user('u_emp', 'Hanna Wolde', 'employee.hws', 'employee', 'br_hws', 'dp_hws_cs'),
  user('u_emp_ho', 'Lydia Markos', 'employee.ho', 'employee', 'br_ho', 'dp_fin'),
  user('u_appr', 'Bereket Lemma', 'approver', 'approver', 'br_ho', 'dp_fin'),
  user('u_aud', 'Tigist Abera', 'auditor', 'internal_auditor', 'br_ho', 'dp_audit'),
  user('u_sec', 'Samuel Mekonnen', 'itsecurity', 'it_security', 'br_ho', 'dp_it'),
  user('u_emp_yrg', 'Kebede Sorsa', 'employee.yrg', 'employee', 'br_yrg', 'dp_yrg_ops', 'inactive'),
]

const loc = (
  id: string,
  name: string,
  type: Location['type'],
  branchId: string,
  custodianUserId: string | null,
): Location => ({ id, name, type, branchId, custodianUserId, status: 'active', createdAt: T, updatedAt: T })

export const seedLocations: Location[] = [
  loc('lc_ho_wh', 'Head Office Central Warehouse', 'warehouse', 'br_ho', 'u_store_ho'),
  loc('lc_ho_st', 'Head Office Stationery Store', 'store', 'br_ho', 'u_store_ho'),
  loc('lc_ho_it', 'IT Equipment Storage Room', 'storage_location', 'br_ho', 'u_store_ho'),
  loc('lc_hws_st', 'Hawassa Branch Store', 'store', 'br_hws', 'u_store_hws'),
  loc('lc_hws_ar', 'Hawassa Archive Storage', 'storage_location', 'br_hws', 'u_store_hws'),
  loc('lc_yrg_st', 'Yirgalem Branch Store', 'store', 'br_yrg', null),
  loc('lc_alw_st', 'Aleta Wondo Branch Store', 'store', 'br_alw', null),
]

const item = (
  id: string,
  itemCode: string,
  name: string,
  category: string,
  unitOfMeasurement: string,
  itemType: Item['itemType'],
  unitCost: number,
  min: number,
  max: number,
  reorder: number,
  description = '',
  status: Item['status'] = 'active',
): Item => ({
  id,
  itemCode,
  name,
  description,
  category,
  unitOfMeasurement,
  itemType,
  unitCost,
  minimumStockLevel: min,
  maximumStockLevel: max,
  reorderPoint: reorder,
  status,
  createdAt: T,
  updatedAt: T,
})

export const seedItems: Item[] = [
  item('it_01', 'STN-0001', 'A4 Copy Paper 80gsm', 'Stationery', 'Ream', 'consumable', 350, 50, 500, 100, '500 sheets per ream'),
  item('it_02', 'STN-0002', 'Ballpoint Pen, Blue', 'Stationery', 'Box', 'consumable', 90, 20, 200, 40, '50 pens per box'),
  item('it_03', 'PRN-0001', 'Toner Cartridge HP 26A', 'Printer Supplies', 'Piece', 'consumable', 4200, 5, 40, 10),
  item('it_04', 'BKE-0001', 'Cash Counting Machine', 'Banking Equipment', 'Unit', 'fixed_asset', 18500, 0, 10, 1),
  item('it_05', 'ITE-0001', 'Desktop Computer Dell OptiPlex', 'IT Equipment', 'Unit', 'fixed_asset', 95000, 2, 30, 5),
  item('it_06', 'ITE-0002', 'Laptop Lenovo ThinkPad', 'IT Equipment', 'Unit', 'fixed_asset', 145000, 2, 20, 4),
  item('it_07', 'FUR-0001', 'Ergonomic Office Chair', 'Furniture', 'Piece', 'fixed_asset', 8500, 2, 40, 5),
  item('it_08', 'FUR-0002', 'Filing Cabinet, 4-Drawer', 'Furniture', 'Piece', 'fixed_asset', 12500, 1, 15, 2),
  item('it_09', 'BST-0001', 'Passbook Forms', 'Banking Stationery', 'Pad', 'consumable', 120, 30, 300, 60),
  item('it_10', 'BST-0002', 'Cheque Book Stock', 'Banking Stationery', 'Booklet', 'consumable', 250, 100, 1000, 200),
  item('it_11', 'ITE-0003', 'UPS 1500VA', 'IT Equipment', 'Unit', 'fixed_asset', 28000, 1, 15, 3),
  item('it_12', 'JAN-0001', 'Cleaning Detergent 5L', 'Janitorial', 'Jerrycan', 'consumable', 650, 5, 50, 10),
  item('it_13', 'CSH-0001', 'Tamper-evident Seal Bags', 'Cash Handling', 'Pack', 'consumable', 180, 10, 100, 20),
  item('it_14', 'STN-0003', 'Fax Paper Roll', 'Stationery', 'Roll', 'consumable', 90, 0, 20, 2, 'Discontinued', 'inactive'),
]

const stock = (id: string, itemId: string, locationId: string, onHand: number, reserved = 0): StockBalance => ({
  id,
  itemId,
  locationId,
  onHandQuantity: onHand,
  reservedQuantity: reserved,
  updatedAt: T,
})

export const seedStock: StockBalance[] = [
  stock('sb_01', 'it_01', 'lc_ho_wh', 320, 40),
  stock('sb_02', 'it_01', 'lc_hws_st', 85, 10),
  stock('sb_03', 'it_01', 'lc_yrg_st', 22),
  stock('sb_04', 'it_02', 'lc_ho_st', 64, 4),
  stock('sb_05', 'it_02', 'lc_hws_st', 18, 2),
  stock('sb_06', 'it_03', 'lc_ho_st', 9, 3),
  stock('sb_07', 'it_04', 'lc_ho_wh', 4, 1),
  stock('sb_08', 'it_05', 'lc_ho_it', 12, 2),
  stock('sb_09', 'it_06', 'lc_ho_it', 3),
  stock('sb_10', 'it_07', 'lc_ho_wh', 26),
  stock('sb_11', 'it_08', 'lc_hws_ar', 2),
  stock('sb_12', 'it_09', 'lc_hws_st', 140, 20),
  stock('sb_13', 'it_10', 'lc_ho_wh', 640, 120),
  stock('sb_14', 'it_10', 'lc_hws_st', 150, 30),
  stock('sb_15', 'it_11', 'lc_ho_it', 5),
  stock('sb_16', 'it_12', 'lc_ho_wh', 8),
  stock('sb_17', 'it_13', 'lc_hws_st', 35, 5),
  stock('sb_18', 'it_13', 'lc_alw_st', 12),
  stock('sb_19', 'it_03', 'lc_hws_st', 4),
]
