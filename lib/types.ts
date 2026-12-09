export type RecordStatus = 'active' | 'inactive'
export type UserStatus = 'active' | 'inactive' | 'locked'
export type LocationType = 'warehouse' | 'store' | 'storage_location'
export type ItemType = 'consumable' | 'fixed_asset'
export type RequestStatus =
  | 'pending_first'
  | 'pending_second'
  | 'approved'
  | 'partially_issued'
  | 'issued'
  | 'rejected'
  | 'cancelled'
export type RequestUrgency = 'normal' | 'urgent'

export type RoleId =
  | 'system_admin'
  | 'asset_management_officer'
  | 'storekeeper'
  | 'branch_manager'
  | 'department_head'
  | 'employee'
  | 'approving_authority'
  | 'hr_officer'
  | 'internal_auditor'
  | 'it_security'
  // Legacy roles retained so existing accounts keep working until they are migrated.
  | 'facility_management_officer'
  | 'approver'

export interface Role {
  id: RoleId
  name: string
  description: string
  permissions: string[]
}

export interface Branch {
  id: string
  name: string
  code: string
  status: RecordStatus
  createdAt: string
  updatedAt: string
}

export interface Department {
  id: string
  name: string
  branchId: string
  status: RecordStatus
  createdAt: string
  updatedAt: string
}

export interface User {
  id: string
  fullName: string
  username: string
  email: string
  passwordHash: string
  roleId: RoleId
  branchId: string
  departmentId: string | null
  status: UserStatus
  failedLoginAttempts: number
  lockedUntil: string | null
  lastLoginAt: string | null
  createdAt: string
  updatedAt: string
}

export type PublicUser = Omit<User, 'passwordHash'>

export interface Location {
  id: string
  name: string
  type: LocationType
  branchId: string
  custodianUserId: string | null
  status: RecordStatus
  createdAt: string
  updatedAt: string
}

export interface Item {
  id: string
  itemCode: string
  name: string
  description: string
  category: string
  unitOfMeasurement: string
  itemType: ItemType
  unitCost: number
  minimumStockLevel: number
  maximumStockLevel: number
  reorderPoint: number
  status: RecordStatus
  createdAt: string
  updatedAt: string
}

export interface StockBalance {
  id: string
  itemId: string
  locationId: string
  onHandQuantity: number
  reservedQuantity: number
  updatedAt: string
}

export interface RequestLine {
  id: string
  requestId: string
  lineNumber: number
  itemId: string | null
  itemCode: string | null
  itemName: string
  description: string
  unitOfMeasurement: string
  itemType: ItemType | null
  quantity: number
  issuedQuantity: number
  cancelledQuantity: number
  remainingQuantity: number
  unitCost: number
  estimatedCost: number
  requiresStock: boolean
  alreadyOrderedReference: string | null
  cancellationReason: string | null
}

export interface ItemRequest {
  id: string
  reference: string
  requesterId: string
  requesterName: string
  departmentId: string | null
  departmentName: string | null
  branchId: string
  branchName: string
  urgency: RequestUrgency
  justification: string
  neededBy: string
  deliveryLocationId: string | null
  deliveryLocationName: string | null
  status: RequestStatus
  requiredApprovalLevels: 1 | 2
  totalEstimatedCost: number
  totalQuantity: number
  totalIssuedQuantity: number
  submittedAt: string
  updatedAt: string
  lines: RequestLine[]
}

export interface RequestApproval {
  id: string
  requestId: string
  level: 1 | 2
  approverId: string
  approverName: string
  approverRole: RoleId
  decision: 'approved' | 'rejected'
  comments: string
  decidedAt: string
}

export interface RequestFulfillment {
  id: string
  requestId: string
  lineId: string | null
  givId: string | null
  reference: string
  locationId: string
  locationName: string
  quantityIssued: number
  issuedBy: string
  issuedByName: string
  issuedAt: string
  note: string
  acknowledgementReference: string | null
}

export type StockTransactionType =
  | 'REQUEST_ISSUE'
  | 'RECEIPT'
  | 'RETURN'
  | 'TRANSFER_IN'
  | 'TRANSFER_OUT'
  | 'ADJUSTMENT'
  | 'STOCKTAKE'

export interface StockTransaction {
  id: string
  reference: string
  transactionType: StockTransactionType
  direction: 'in' | 'out'
  itemId: string
  itemCode: string
  itemName: string
  locationId: string
  locationName: string
  quantity: number
  balanceAfter: number
  relatedRequestId: string | null
  performedBy: string
  performedByName: string
  performedAt: string
  note: string
}

export interface AuditLog {
  id: string
  userId: string | null
  username: string | null
  action: string
  entityType: string
  entityId: string | null
  oldValue: unknown
  newValue: unknown
  ipAddress: string | null
  timestamp: string
}

export interface Session {
  tokenHash: string
  userId: string
  createdAt: number
  lastActivityAt: number
  expiresAt: number
}

export type ActionState = {
  status: 'idle' | 'success' | 'error'
  message?: string
  fieldErrors?: Record<string, string[] | undefined>
}

export const LOCATION_TYPE_LABELS: Record<LocationType, string> = {
  warehouse: 'Warehouse',
  store: 'Store',
  storage_location: 'Storage location',
}

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  consumable: 'Consumable',
  fixed_asset: 'Fixed asset',
}

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  pending_first: 'Awaiting department review',
  pending_second: 'Awaiting facility review',
  approved: 'Approved — awaiting issue',
  partially_issued: 'Partially issued',
  issued: 'Issued',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
}

export const REQUEST_URGENCY_LABELS: Record<RequestUrgency, string> = {
  normal: 'Normal',
  urgent: 'Urgent',
}

export const STOCK_TRANSACTION_TYPE_LABELS: Record<StockTransactionType, string> = {
  REQUEST_ISSUE: 'Request issue',
  RECEIPT: 'Goods receipt',
  RETURN: 'Stock return',
  TRANSFER_IN: 'Transfer in',
  TRANSFER_OUT: 'Transfer out',
  ADJUSTMENT: 'Adjustment',
  STOCKTAKE: 'Stocktake',
}

// Ethiopian Inventory Management Types

export type PaymentStatus = 'pending' | 'partial' | 'paid'
export type GRVStatus = 'pending' | 'inspected' | 'accepted' | 'rejected' | 'draft' | 'completed' | 'cancelled'
export type SerialNumberStatus = 'in_stock' | 'issued' | 'maintenance' | 'retired' | 'lost'

export interface Supplier {
  id: string
  name: string
  tinNumber: string | null
  contactPerson: string | null
  phone: string | null
  email: string | null
  address: string | null
  status: RecordStatus
  createdAt: string
  updatedAt: string
}

export interface PurchaseReceipt {
  id: string
  receiptNumber: string
  supplierId: string
  supplierName?: string
  purchaseDate: string
  totalBeforeVat: number
  vatAmount: number
  totalWithVat: number
  paymentStatus: PaymentStatus
  notes: string | null
  createdBy: string
  createdByName?: string
  createdAt: string
  updatedAt: string
}

export interface PurchaseReceiptItem {
  id: string
  receiptId: string
  itemId: string
  itemCode?: string
  itemName?: string
  quantity: number
  unitPrice: number
  unitOfMeasurement?: string | null
  lineTotalBeforeVat: number
  vatAmount: number
  lineTotalWithVat: number
  serialNumbers: string[] | null
}

export interface GoodsReceivingVoucher {
  id: string
  grvNumber: string
  receiptId: string | null
  receiptNumber?: string
  receivedDate: string
  locationId: string
  locationName?: string
  receivedBy: string
  receivedByName?: string
  inspectedBy: string | null
  inspectedByName?: string | null
  inspectionNotes: string | null
  status: GRVStatus
  createdAt: string
  updatedAt: string
}

export interface GRVItem {
  id: string
  grvId: string
  itemId: string
  itemCode?: string
  itemName?: string
  quantity: number
  serialNumbers: string[] | null
  conditionNotes: string | null
}

export interface GoodsIssueVoucher {
  id: string
  givNumber: string
  requestId: string | null
  requestReference?: string
  issueDate: string
  locationId: string
  locationName?: string
  departmentId: string | null
  departmentName?: string | null
  issuedToUser: string | null
  issuedToUserName?: string | null
  issuedToName: string | null
  issuedBy: string
  issuedByName?: string
  purpose: string | null
  createdAt: string
}

export interface GIVItem {
  id: string
  givId: string
  itemId: string
  itemCode?: string
  itemName?: string
  quantity: number
  serialNumbers: string[] | null
}

export interface ItemSerialNumber {
  id: string
  serialNumber: string
  itemId: string
  itemCode?: string
  itemName?: string
  currentLocationId: string | null
  currentLocationName?: string | null
  currentUserId: string | null
  currentUserName?: string | null
  status: SerialNumberStatus
  receivedDate: string | null
  issueDate: string | null
  grvId: string | null
  grvNumber?: string | null
  givId: string | null
  givNumber?: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pending: 'Pending',
  partial: 'Partially Paid',
  paid: 'Paid',
}

export const GRV_STATUS_LABELS: Record<GRVStatus, string> = {
  pending: 'Pending Inspection',
  inspected: 'Inspected',
  accepted: 'Accepted',
  rejected: 'Rejected',
  draft: 'Draft',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

export const SERIAL_NUMBER_STATUS_LABELS: Record<SerialNumberStatus, string> = {
  in_stock: 'In Stock',
  issued: 'Issued',
  maintenance: 'Under Maintenance',
  retired: 'Retired',
  lost: 'Lost',
}

// Stock adjustments and write-offs (Planning & Design 3.6)
export type AdjustmentDirection = 'increase' | 'decrease'
export type AdjustmentReason = 'damage' | 'loss' | 'expiry' | 'counting_error' | 'other'
export type AdjustmentStatus = 'pending' | 'approved' | 'rejected'

export interface StockAdjustment {
  id: string
  reference: string
  itemId: string
  itemCode: string
  itemName: string
  unitOfMeasurement: string
  locationId: string
  locationName: string
  branchId: string
  branchName: string
  direction: AdjustmentDirection
  reason: AdjustmentReason
  quantity: number
  explanation: string
  evidenceReference: string | null
  status: AdjustmentStatus
  requestedBy: string
  requestedByName: string
  requestedAt: string
  decidedBy: string | null
  decidedByName: string | null
  decidedAt: string | null
  decisionComments: string
  transactionReference: string | null
}

export const ADJUSTMENT_REASON_LABELS: Record<AdjustmentReason, string> = {
  damage: 'Damage',
  loss: 'Loss',
  expiry: 'Expiry',
  counting_error: 'Counting error',
  other: 'Other',
}

export const ADJUSTMENT_STATUS_LABELS: Record<AdjustmentStatus, string> = {
  pending: 'Awaiting approval',
  approved: 'Posted',
  rejected: 'Rejected',
}

// Item returns (Planning & Design 3.7)
export type ReturnReason = 'unused' | 'damaged' | 'resignation' | 'department_transfer' | 'other'
export type ReturnCondition = 'serviceable' | 'damaged' | 'unserviceable'
export type ReturnOutcome = 'restock' | 'inspection' | 'repair' | 'disposal'
export type ReturnStatus = 'restocked' | 'under_inspection' | 'sent_for_repair' | 'proposed_disposal'

export interface ItemReturn {
  id: string
  reference: string
  itemId: string
  itemCode: string
  itemName: string
  unitOfMeasurement: string
  locationId: string
  locationName: string
  branchId: string
  branchName: string
  quantity: number
  reason: ReturnReason
  condition: ReturnCondition
  outcome: ReturnOutcome
  status: ReturnStatus
  returningName: string
  receivedBy: string
  receivedByName: string
  evidenceReference: string | null
  inspectionNotes: string | null
  returnedAt: string
  transactionReference: string | null
}

export const RETURN_REASON_LABELS: Record<ReturnReason, string> = {
  unused: 'Unused / surplus',
  damaged: 'Damaged',
  resignation: 'Employee resignation',
  department_transfer: 'Department transfer',
  other: 'Other',
}

export const RETURN_CONDITION_LABELS: Record<ReturnCondition, string> = {
  serviceable: 'Serviceable',
  damaged: 'Damaged',
  unserviceable: 'Unserviceable',
}

export const RETURN_OUTCOME_LABELS: Record<ReturnOutcome, string> = {
  restock: 'Return to stock',
  inspection: 'Hold for inspection',
  repair: 'Send for repair',
  disposal: 'Propose disposal',
}

export const RETURN_STATUS_LABELS: Record<ReturnStatus, string> = {
  restocked: 'Returned to stock',
  under_inspection: 'Under inspection',
  sent_for_repair: 'Sent for repair',
  proposed_disposal: 'Proposed for disposal',
}

// In-app notifications (Planning & Design 3.3, 3.4, 3.5)
export interface AppNotification {
  id: string
  userId: string
  type: string
  title: string
  body: string
  entityType: string | null
  entityId: string | null
  readAt: string | null
  createdAt: string
}

// Fixed assets, custody and lifecycle (Planning & Design 3.8–3.12)
export type AssetCondition = 'new' | 'good' | 'fair' | 'poor' | 'damaged'
export type AssetStatus =
  | 'in_stock'
  | 'assigned'
  | 'transfer_pending'
  | 'under_maintenance'
  | 'reported_missing'
  | 'written_off_lost'
  | 'disposed'

export interface FixedAsset {
  id: string
  assetCode: string
  itemId: string | null
  itemCode: string | null
  grvId: string | null
  grvNumber: string | null
  name: string
  description: string | null
  category: string
  makeModel: string | null
  serialNumber: string | null
  acquisitionDate: string | null
  acquisitionCost: number
  conditionStatus: AssetCondition
  status: AssetStatus
  branchId: string
  branchName: string
  departmentId: string | null
  departmentName: string | null
  locationId: string | null
  locationName: string | null
  custodianUserId: string | null
  custodianName: string | null
  notes: string | null
  createdBy: string
  createdByName: string
  createdAt: string
  updatedAt: string
}

export interface AssetEvent {
  id: string
  assetId: string
  eventType: string
  fromUserId: string | null
  fromName: string | null
  toUserId: string | null
  toName: string | null
  toEmployeeNumber: string | null
  departmentId: string | null
  departmentName: string | null
  locationId: string | null
  locationName: string | null
  conditionStatus: AssetCondition | null
  acknowledgementReference: string | null
  referenceType: string | null
  referenceId: string | null
  details: string | null
  performedBy: string
  performedByName: string
  performedAt: string
}

export type AssetTransferStatus =
  | 'pending_receiving_approval'
  | 'approved'
  | 'completed'
  | 'rejected'
  | 'cancelled'

export interface AssetTransfer {
  id: string
  reference: string
  assetId: string
  assetCode: string
  assetName: string
  fromUserId: string | null
  fromName: string | null
  fromDepartmentId: string | null
  fromDepartmentName: string | null
  toUserId: string
  toName: string
  toEmployeeNumber: string | null
  toDepartmentId: string
  toDepartmentName: string
  toLocationId: string | null
  toLocationName: string | null
  reason: string
  conditionBefore: AssetCondition
  conditionOnReceipt: AssetCondition | null
  status: AssetTransferStatus
  initiatedBy: string
  initiatedByName: string
  initiatedAt: string
  receivingApprovedBy: string | null
  receivingApprovedByName: string | null
  receivingApprovedAt: string | null
  executedBy: string | null
  executedByName: string | null
  executedAt: string | null
  receivedBy: string | null
  receivedByName: string | null
  receivedAt: string | null
  acknowledgementReference: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export type MaintenanceRoute = 'internal' | 'external' | 'disposal'
export type MaintenanceStatus =
  | 'requested'
  | 'pending_authority'
  | 'approved'
  | 'in_repair'
  | 'repaired'
  | 'returned'
  | 'unrepairable'
  | 'rejected'

export interface AssetMaintenance {
  id: string
  reference: string
  assetId: string
  assetCode: string
  assetName: string
  reportedBy: string
  reportedByName: string
  reportedAt: string
  faultDescription: string
  diagnosis: string | null
  route: MaintenanceRoute | null
  vendor: string | null
  estimatedCost: number
  repairCost: number
  approvedBy: string | null
  approvedByName: string | null
  approvedAt: string | null
  status: MaintenanceStatus
  finalCondition: AssetCondition | null
  scheduledFor: string | null
  completedBy: string | null
  completedByName: string | null
  completedAt: string | null
  acknowledgementReference: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export type AssetLossStatus = 'reported' | 'investigating' | 'recovered' | 'written_off'
export type AssetLossType = 'lost' | 'missing' | 'stolen'

export interface AssetLoss {
  id: string
  reference: string
  assetId: string
  assetCode: string
  assetName: string
  lossType: AssetLossType
  reportedBy: string
  reportedByName: string
  reportedAt: string
  circumstances: string
  evidenceReference: string | null
  status: AssetLossStatus
  investigationFindings: string | null
  responsibleParty: string | null
  previousStatus: string | null
  recoveredAt: string | null
  decidedBy: string | null
  decidedByName: string | null
  decidedAt: string | null
  decisionReference: string | null
  createdAt: string
  updatedAt: string
}

export type DisposalMethod = 'sale' | 'donation' | 'scrap' | 'recycling' | 'other'
export type DisposalStatus = 'pending' | 'approved' | 'rejected' | 'completed'

export interface AssetDisposal {
  id: string
  reference: string
  assetId: string
  assetCode: string
  assetName: string
  reason: string
  conditionNotes: string | null
  inspectionResults: string | null
  proposedMethod: DisposalMethod
  method: DisposalMethod | null
  status: DisposalStatus
  requestedBy: string
  requestedByName: string
  requestedAt: string
  decidedBy: string | null
  decidedByName: string | null
  decidedAt: string | null
  decisionComments: string
  disposedBy: string | null
  disposedByName: string | null
  disposedAt: string | null
  evidenceReference: string | null
  createdAt: string
  updatedAt: string
}

// Physical verification, clearance and delegation (Planning & Design 3.13–3.15)
export type VerificationScope = 'location' | 'department' | 'category'
export type VerificationStatus = 'draft' | 'counting' | 'reconciled' | 'locked'
export type VerificationResult = 'pending' | 'matched' | 'variance' | 'not_found' | 'wrong_location'

export interface VerificationRound {
  id: string
  reference: string
  scopeType: VerificationScope
  scopeId: string | null
  scopeLabel: string
  periodStart: string
  periodEnd: string
  status: VerificationStatus
  createdBy: string
  createdByName: string
  createdAt: string
  reconciledBy: string | null
  reconciledByName: string | null
  reconciledAt: string | null
  approvedBy: string | null
  approvedByName: string | null
  approvedAt: string | null
  notes: string | null
  lineCount: number
  varianceCount: number
  updatedAt: string
}

export interface VerificationLine {
  id: string
  roundId: string
  assetId: string | null
  assetCode: string | null
  assetName: string | null
  itemId: string | null
  itemCode: string | null
  itemName: string | null
  locationId: string | null
  locationName: string | null
  expectedQuantity: number
  countedQuantity: number | null
  result: VerificationResult
  notes: string | null
  countedBy: string | null
  countedByName: string | null
  countedAt: string | null
  adjustmentId: string | null
}

export interface VerificationRoundWithLines extends VerificationRound {
  lines: VerificationLine[]
}

export type ClearanceKind = 'exit' | 'department_transfer'
export type ClearanceStatus = 'open' | 'items_outstanding' | 'cleared' | 'not_cleared' | 'completed'

export interface Clearance {
  id: string
  reference: string
  kind: ClearanceKind
  employeeUserId: string | null
  employeeName: string
  employeeNumber: string | null
  departmentId: string
  departmentName: string
  newDepartmentId: string | null
  newDepartmentName: string | null
  status: ClearanceStatus
  initiatedBy: string
  initiatedByName: string
  initiatedAt: string
  completedBy: string | null
  completedByName: string | null
  completedAt: string | null
  newDepartmentApprovedBy: string | null
  newDepartmentApprovedByName: string | null
  newDepartmentApprovedAt: string | null
  evidenceReference: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface ClearanceItem {
  id: string
  clearanceId: string
  assetId: string | null
  assetCode: string | null
  assetName: string | null
  itemId: string | null
  itemCode: string | null
  itemName: string | null
  expectedQuantity: number
  returnedQuantity: number
  decision: 'pending' | 'retained' | 'returned'
  status: 'outstanding' | 'returned' | 'retained'
  returnId: string | null
  notes: string | null
  updatedAt: string
}

export interface ClearanceWithItems extends Clearance {
  items: ClearanceItem[]
}

export interface Delegation {
  id: string
  delegatorUserId: string
  delegatorName: string
  delegateUserId: string
  delegateName: string
  startsOn: string
  endsOn: string
  reason: string
  status: 'active' | 'revoked' | 'expired'
  createdBy: string
  createdByName: string
  createdAt: string
  revokedBy: string | null
  revokedByName: string | null
  revokedAt: string | null
}

export const ASSET_CONDITION_LABELS: Record<AssetCondition, string> = {
  new: 'New',
  good: 'Good',
  fair: 'Fair',
  poor: 'Poor',
  damaged: 'Damaged',
}

export const ASSET_STATUS_LABELS: Record<AssetStatus, string> = {
  in_stock: 'In store',
  assigned: 'Assigned to custodian',
  transfer_pending: 'Transfer pending',
  under_maintenance: 'Under maintenance',
  reported_missing: 'Reported missing',
  written_off_lost: 'Written off — lost',
  disposed: 'Disposed',
}

export const ASSET_TRANSFER_STATUS_LABELS: Record<AssetTransferStatus, string> = {
  pending_receiving_approval: 'Awaiting receiving approval',
  approved: 'Approved — awaiting receipt',
  completed: 'Completed',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
}

export const MAINTENANCE_ROUTE_LABELS: Record<MaintenanceRoute, string> = {
  internal: 'Internal repair',
  external: 'External vendor',
  disposal: 'Recommend disposal',
}

export const MAINTENANCE_STATUS_LABELS: Record<MaintenanceStatus, string> = {
  requested: 'Requested',
  pending_authority: 'Awaiting Approving Authority',
  approved: 'Approved',
  in_repair: 'In repair',
  repaired: 'Repaired',
  returned: 'Returned to custodian',
  unrepairable: 'Unrepairable',
  rejected: 'Rejected',
}

export const ASSET_LOSS_TYPE_LABELS: Record<AssetLossType, string> = {
  lost: 'Lost',
  missing: 'Missing',
  stolen: 'Stolen',
}

export const ASSET_LOSS_STATUS_LABELS: Record<AssetLossStatus, string> = {
  reported: 'Reported',
  investigating: 'Under investigation',
  recovered: 'Recovered',
  written_off: 'Written off',
}

export const DISPOSAL_METHOD_LABELS: Record<DisposalMethod, string> = {
  sale: 'Sale',
  donation: 'Donation',
  scrap: 'Scrap',
  recycling: 'Recycling',
  other: 'Other',
}

export const DISPOSAL_STATUS_LABELS: Record<DisposalStatus, string> = {
  pending: 'Awaiting approval',
  approved: 'Approved — awaiting disposal',
  rejected: 'Rejected',
  completed: 'Disposed',
}

export const VERIFICATION_SCOPE_LABELS: Record<VerificationScope, string> = {
  location: 'Location',
  department: 'Department',
  category: 'Category',
}

export const VERIFICATION_STATUS_LABELS: Record<VerificationStatus, string> = {
  draft: 'Draft',
  counting: 'Counting',
  reconciled: 'Reconciled',
  locked: 'Locked',
}

export const VERIFICATION_RESULT_LABELS: Record<VerificationResult, string> = {
  pending: 'Not counted',
  matched: 'Found',
  variance: 'Quantity variance',
  not_found: 'Not found',
  wrong_location: 'Found elsewhere',
}

export const CLEARANCE_KIND_LABELS: Record<ClearanceKind, string> = {
  exit: 'Exit clearance',
  department_transfer: 'Department transfer',
}

export const CLEARANCE_STATUS_LABELS: Record<ClearanceStatus, string> = {
  open: 'Open',
  items_outstanding: 'Items outstanding',
  cleared: 'Cleared',
  not_cleared: 'Not cleared',
  completed: 'Completed',
}
