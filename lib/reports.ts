export type ReportSlug =
  | 'stock-balance'
  | 'stock-by-branch'
  | 'receipts'
  | 'issues'
  | 'request-status'
  | 'request-aging'
  | 'transfers'
  | 'low-stock'
  | 'verification'
  | 'custody'
  | 'maintenance'
  | 'asset-incidents'
  | 'consumption'
  | 'audit-activity'
  | 'department-inventory'
  | 'asset-lifecycle'
  | 'movement-history'
  | 'clearance-outstanding'
  | 'my-tasks'

export type ReportFilterKey =
  | 'branch'
  | 'department'
  | 'location'
  | 'category'
  | 'from'
  | 'to'
  | 'status'
  | 'user'
  | 'method'
  | 'vendor'
  | 'asset'
  | 'item'
  | 'round'
  | 'age'

export type ReportColumnType = 'text' | 'number' | 'currency' | 'date' | 'datetime'

export interface ReportColumn {
  key: string
  label: string
  type?: ReportColumnType
  align?: 'left' | 'right'
}

export interface ReportDefinition {
  slug: ReportSlug
  code: string
  title: string
  description: string
  mainUsers: string
  filters: ReportFilterKey[]
}

export const REPORTS: ReportDefinition[] = [
  {
    slug: 'stock-balance',
    code: 'FR-RPT-001',
    title: 'Current stock balance by item and location',
    description: 'On-hand, reserved and available quantities for every consumable and fixed-asset catalogue item.',
    mainUsers: 'Store Officer, Department Head, Internal Auditor',
    filters: ['branch', 'location', 'category', 'status'],
  },
  {
    slug: 'stock-by-branch',
    code: 'FR-RPT-002',
    title: 'Stock balance by branch',
    description: 'Stock quantities rolled up from every store and warehouse to branch level.',
    mainUsers: 'Store Officer, Approving Authority',
    filters: ['branch', 'category'],
  },
  {
    slug: 'receipts',
    code: 'FR-RPT-003',
    title: 'Stock receipt report',
    description: 'Goods received from suppliers or other sources, with the linked GRV and receiving officer.',
    mainUsers: 'Store Officer, Internal Auditor',
    filters: ['branch', 'location', 'category', 'from', 'to'],
  },
  {
    slug: 'issues',
    code: 'FR-RPT-004',
    title: 'Stock issue report',
    description: 'Issued quantities and the requests they fulfilled, including outstanding request balances.',
    mainUsers: 'Store Officer, Department Head',
    filters: ['branch', 'department', 'location', 'category', 'status', 'from', 'to'],
  },
  {
    slug: 'request-status',
    code: 'FR-RPT-005',
    title: 'Inventory request status report',
    description: 'Every request with its approval stage, urgency, value and required date.',
    mainUsers: 'Department Employee, Department Head',
    filters: ['branch', 'department', 'status', 'from', 'to'],
  },
  {
    slug: 'request-aging',
    code: 'FR-RPT-006',
    title: 'Pending approval and request aging',
    description: 'Requests still waiting for a decision, ordered by the age of the pending approval.',
    mainUsers: 'Department Head, Approving Authority',
    filters: ['branch', 'department', 'status', 'age'],
  },
  {
    slug: 'transfers',
    code: 'FR-RPT-007',
    title: 'Asset transfer status report',
    description: 'Custody transfers by source, destination, approval and receipt status.',
    mainUsers: 'Store Officer, Asset Management Officer',
    filters: ['branch', 'department', 'status', 'from', 'to'],
  },
  {
    slug: 'low-stock',
    code: 'FR-RPT-008',
    title: 'Low-stock and out-of-stock report',
    description: 'Items at or below reorder point, separated into low and out-of-stock lines.',
    mainUsers: 'Store Officer',
    filters: ['branch', 'location', 'category'],
  },
  {
    slug: 'verification',
    code: 'FR-RPT-009',
    title: 'Stock count and verification discrepancies',
    description: 'Counted assets and stock, expected quantities and every variance from a verification round.',
    mainUsers: 'Store Officer, Asset Management Officer, Approving Authority, Internal Auditor',
    filters: ['branch', 'location', 'category', 'round', 'status'],
  },
  {
    slug: 'custody',
    code: 'FR-RPT-010',
    title: 'Asset custody report',
    description: 'Fixed assets currently assigned to employees, with department and location.',
    mainUsers: 'Asset Management Officer, HR Officer, Department Head',
    filters: ['branch', 'department', 'location', 'category', 'user'],
  },
  {
    slug: 'maintenance',
    code: 'FR-RPT-011',
    title: 'Asset maintenance history and repair costs',
    description: 'Reported faults, repair routes, vendors, estimated and actual costs.',
    mainUsers: 'Asset Management Officer',
    filters: ['branch', 'status', 'vendor', 'from', 'to'],
  },
  {
    slug: 'asset-incidents',
    code: 'FR-RPT-012',
    title: 'Damaged, missing, lost and disposed assets',
    description: 'Assets with damaged conditions, loss cases and completed disposals with the disposal method.',
    mainUsers: 'Asset Management Officer, Approving Authority, Internal Auditor',
    filters: ['branch', 'location', 'status', 'method', 'from', 'to'],
  },
  {
    slug: 'consumption',
    code: 'FR-RPT-013',
    title: 'Inventory consumption report',
    description: 'Issued consumable quantities and value by department, item and period.',
    mainUsers: 'Department Head, Store Officer',
    filters: ['branch', 'department', 'category', 'from', 'to'],
  },
  {
    slug: 'audit-activity',
    code: 'FR-RPT-014',
    title: 'Audit activity report',
    description: 'Audit trail entries by user, action, record type and period.',
    mainUsers: 'Internal Auditor, System Administrator',
    filters: ['user', 'status', 'from', 'to'],
  },
  {
    slug: 'department-inventory',
    code: 'FR-RPT-015',
    title: 'Department and branch inventory',
    description: 'Fixed asset counts and acquisition value held by each department and branch.',
    mainUsers: 'Department Head, Internal Auditor',
    filters: ['branch', 'department'],
  },
  {
    slug: 'asset-lifecycle',
    code: 'FR-RPT-016',
    title: 'Asset assignments, transfers and returns',
    description: 'Custody events recorded against assets, including transfers, returns and clearances.',
    mainUsers: 'Asset Management Officer, Internal Auditor',
    filters: ['branch', 'department', 'status', 'from', 'to'],
  },
  {
    slug: 'movement-history',
    code: 'FR-RPT-017',
    title: 'Complete movement history of an asset or item',
    description: 'Select an asset code or item code to see every custody event or stock movement in order.',
    mainUsers: 'Internal Auditor, Asset Management Officer, Store Officer',
    filters: ['asset', 'item', 'from', 'to'],
  },
  {
    slug: 'clearance-outstanding',
    code: 'FR-RPT-018',
    title: 'Outstanding clearance items',
    description: 'Assets and stock still outstanding on exit and department-transfer clearance cases.',
    mainUsers: 'HR Officer, Asset Management Officer',
    filters: ['branch', 'department', 'user', 'age'],
  },
  {
    slug: 'my-tasks',
    code: 'FR-RPT-019',
    title: 'Pending actions dashboard (“my tasks”)',
    description: 'Everything waiting on you: approvals, issues, transfers, repairs, decisions, counts and clearances.',
    mainUsers: 'Every user',
    filters: ['status'],
  },
]

export const REPORT_FILTER_LABELS: Record<ReportFilterKey, string> = {
  branch: 'Branch',
  department: 'Department',
  location: 'Location',
  category: 'Category',
  from: 'From',
  to: 'To',
  status: 'Status',
  user: 'User',
  method: 'Disposal method',
  vendor: 'Vendor',
  asset: 'Asset code or ID',
  item: 'Item code or ID',
  round: 'Verification round',
  age: 'Minimum age (days)',
}

/** Status values shared by the operational reports. Keys match database ENUM values. */
export const REPORT_STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: 'pending_first', label: 'Awaiting level 1 approval' },
  { value: 'pending_second', label: 'Awaiting level 2 approval' },
  { value: 'approved', label: 'Approved' },
  { value: 'partially_issued', label: 'Partially issued' },
  { value: 'issued', label: 'Issued' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'pending', label: 'Pending' },
  { value: 'pending_authority', label: 'Awaiting authority' },
  { value: 'pending_receiving_approval', label: 'Awaiting receiving approval' },
  { value: 'completed', label: 'Completed' },
  { value: 'requested', label: 'Requested' },
  { value: 'in_repair', label: 'In repair' },
  { value: 'repaired', label: 'Repaired' },
  { value: 'returned', label: 'Returned' },
  { value: 'unrepairable', label: 'Unrepairable' },
  { value: 'reported', label: 'Reported' },
  { value: 'investigating', label: 'Investigating' },
  { value: 'recovered', label: 'Recovered' },
  { value: 'written_off', label: 'Written off' },
  { value: 'counting', label: 'Counting' },
  { value: 'reconciled', label: 'Reconciled' },
  { value: 'locked', label: 'Locked' },
  { value: 'open', label: 'Open' },
  { value: 'items_outstanding', label: 'Items outstanding' },
  { value: 'cleared', label: 'Cleared' },
  { value: 'not_cleared', label: 'Not cleared' },
  { value: 'matched', label: 'Matched' },
  { value: 'variance', label: 'Variance' },
  { value: 'not_found', label: 'Not found' },
  { value: 'wrong_location', label: 'Wrong location' },
  { value: 'disposed', label: 'Disposed' },
  { value: 'reported_missing', label: 'Reported missing' },
  { value: 'written_off_lost', label: 'Written off (lost)' },
  { value: 'assigned', label: 'Assigned' },
  { value: 'in_stock', label: 'In stock' },
  { value: 'under_maintenance', label: 'Under maintenance' },
  { value: 'transfer_pending', label: 'Transfer pending' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
  { value: 'scrap', label: 'Scrap' },
  { value: 'sale', label: 'Sale' },
  { value: 'donation', label: 'Donation' },
  { value: 'transfer_out', label: 'Transfer out' },
]

export const REPORT_BY_SLUG = new Map(REPORTS.map((report) => [report.slug, report]))

export function isReportSlug(value: string): value is ReportSlug {
  return REPORT_BY_SLUG.has(value as ReportSlug)
}
