import type { Permission } from './rbac'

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

export type BuiltinRoleId =
  | 'system_admin'
  | 'asset_management_officer'
  | 'storekeeper'
  | 'branch_manager'
  | 'department_head'
  | 'employee'
  | 'approving_authority'
  | 'hr_officer'
  | 'finance_officer'
  | 'internal_auditor'
  | 'it_security'
  // Legacy roles retained so existing accounts keep working until they are migrated.
  | 'facility_management_officer'
  | 'approver'

/** Built-in role ids plus database-defined custom role ids. */
export type RoleId = BuiltinRoleId | (string & {})

export type RoleType = 'builtin' | 'custom'
export type RoleStatus = 'active' | 'archived'

export interface Role {
  id: RoleId
  name: string
  description: string
  permissions: Permission[]
  roleType: RoleType
  status: RoleStatus
  version: number
  createdBy: string | null
  updatedBy: string | null
  archivedBy: string | null
  archivedAt: string | null
  createdAt: string
  updatedAt: string
}

export type RoleChangeRequestType = 'role_create' | 'role_edit' | 'user_role_assign' | 'role_archive'
export type RoleChangeRequestStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn'

export interface RoleStateSnapshot {
  name?: string
  description?: string
  permissions?: string[]
  roleType?: RoleType
  status?: RoleStatus
  version?: number
}

export interface UserRoleStateSnapshot {
  userId: string
  roleId: RoleId
  roleName?: string
  roleVersion?: number
  userUpdatedAt?: string
}

export interface RoleChangeRequest {
  id: string
  requestType: RoleChangeRequestType
  status: RoleChangeRequestStatus
  targetRoleId: string | null
  targetRoleName: string | null
  targetRoleStatus: RoleStatus | null
  targetUserId: string | null
  targetUserName: string | null
  targetUserStatus: UserStatus | null
  requestedBy: string
  requestedByName: string
  requestedAt: string
  businessReason: string
  previousState: RoleStateSnapshot | UserRoleStateSnapshot | null
  proposedState: RoleStateSnapshot | UserRoleStateSnapshot | null
  baseVersion: number | null
  decidedBy: string | null
  decidedByName: string | null
  decidedAt: string | null
  decisionComment: string | null
  appliedAt: string | null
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
  requestId: string | null
  reason: string | null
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
  receiptReference?: string | null
  receiptNumber?: string | null
  supplierId?: string | null
  supplierName?: string | null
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
  unitOfMeasurement?: string | null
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
export type AdjustmentReason = 'damage' | 'loss' | 'expiry' | 'counting_error' | 'disposal' | 'other'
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
  returnId: string | null
  returnReference: string | null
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
  executedBy: string | null
  executedByName: string | null
  executedAt: string | null
  decisionComments: string
  transactionReference: string | null
  isExecuted: boolean
}

export const ADJUSTMENT_REASON_LABELS: Record<AdjustmentReason, string> = {
  damage: 'Damage',
  loss: 'Loss',
  expiry: 'Expiry',
  counting_error: 'Counting error',
  disposal: 'Disposal / write-off',
  other: 'Other',
}

export const ADJUSTMENT_STATUS_LABELS: Record<AdjustmentStatus, string> = {
  pending: 'Awaiting approval',
  approved: 'Posted',
  rejected: 'Rejected',
}

// Item returns and the integrated resolution workflow (Planning & Design 3.7)
export type ReturnReason = 'unused' | 'damaged' | 'resignation' | 'department_transfer' | 'other'
export type ReturnCondition = 'serviceable' | 'damaged' | 'unserviceable'
export type ReturnOutcome = 'restock' | 'inspection' | 'repair' | 'disposal'
export type ReturnType = 'consumable' | 'fixed_asset'
export type ReturnStatus =
  | 'pending_department_approval'
  | 'returned_for_correction'
  | 'rejected'
  | 'approved'
  | 'received'
  | 'under_inspection'
  | 'partially_resolved'
  | 'restocked'
  | 'returned_to_store'
  | 'under_repair'
  | 'repaired_pending_inspection'
  | 'proposed_disposal'
  | 'awaiting_disposal_approval'
  | 'awaiting_disposal_execution'
  | 'disposed'
  | 'closed'
  | 'cancelled'
  // Legacy value retained for historical rows.
  | 'sent_for_repair'
export type ReturnResolution = 'pending' | 'restocked' | 'returned_to_store' | 'repair' | 'disposal' | 'mixed' | 'closed'
export type ReturnAction =
  | 'submitted'
  | 'approved'
  | 'rejected'
  | 'correction_requested'
  | 'received'
  | 'inspected'
  | 'restocked'
  | 'repair_started'
  | 'repair_completed'
  | 'reinspected'
  | 'disposal_proposed'
  | 'disposal_submitted'
  | 'disposal_approved'
  | 'disposal_rejected'
  | 'disposal_executed'
  | 'closed'
  | 'cancelled'
  | 'legacy_import'

export interface ItemReturn {
  id: string
  reference: string
  returnType: ReturnType
  requestId: string | null
  givId: string | null
  givNumber: string | null
  givItemId: number | null
  assetId: string | null
  assetCode: string | null
  assetName: string | null
  branchId: string | null
  branchName: string | null
  departmentId: string | null
  departmentName: string | null
  requestedBy: string | null
  requestedByName: string | null
  requestedAt: string | null
  itemId: string
  itemCode: string
  itemName: string
  unitOfMeasurement: string
  locationId: string
  locationName: string
  quantity: number
  requestedQuantity: number
  receivedQuantity: number
  acceptedQuantity: number
  restockedQuantity: number
  repairQuantity: number
  disposalQuantity: number
  disposedQuantity: number
  reason: ReturnReason
  condition: ReturnCondition
  outcome: ReturnOutcome
  status: ReturnStatus
  resolution: ReturnResolution
  repairId: string | null
  disposalId: string | null
  returningUserId: string | null
  returningName: string
  receivedBy: string | null
  receivedByName: string | null
  departmentApprovedBy: string | null
  departmentApprovedByName: string | null
  departmentApprovedAt: string | null
  departmentComments: string | null
  evidenceReference: string | null
  inspectionNotes: string | null
  returnedAt: string
  receivedAt: string | null
  inspectionDate: string | null
  inspectorUserId: string | null
  inspectorName: string | null
  damageDescription: string | null
  recommendedAction: string | null
  inspectionEvidenceReference: string | null
  transactionReference: string | null
  closedBy: string | null
  closedByName: string | null
  closedAt: string | null
  legacyRecord: boolean
  createdAt: string
}

export interface ReturnStatusHistory {
  id: string
  returnId: string
  fromStatus: string | null
  toStatus: string
  action: string
  actorUserId: string | null
  actorName: string | null
  reason: string | null
  notes: string | null
  createdAt: string
}

export interface ReturnInspection {
  id: string
  returnId: string
  inspectionDate: string
  inspectorUserId: string
  inspectorName: string
  conditionStatus: AssetCondition
  damageDescription: string | null
  notes: string | null
  recommendedAction: 'restock' | 'repair' | 'disposal' | 'asset_return' | 'mixed'
  serviceableQuantity: number
  repairQuantity: number
  disposalQuantity: number
  evidenceReference: string | null
  createdAt: string
}

export type ReturnRepairStatus =
  | 'awaiting_repair'
  | 'sent_for_repair'
  | 'under_repair'
  | 'completed'
  | 'returned_from_repair'
  | 're_inspection_required'
  | 'failed'
  | 'cancelled'

export interface ReturnRepair {
  id: string
  reference: string
  returnId: string
  returnReference?: string
  itemId: string | null
  assetId: string | null
  vendor: string | null
  description: string
  startDate: string | null
  expectedCompletion: string | null
  actualCompletion: string | null
  cost: number
  status: ReturnRepairStatus
  completionNotes: string | null
  evidenceReference: string | null
  createdBy: string
  createdByName?: string | null
  createdAt: string
  updatedAt: string
}

export interface ReturnRepairHistory {
  id: string
  repairId: string
  fromStatus: string | null
  toStatus: string
  actorUserId: string
  actorName?: string | null
  notes: string | null
  createdAt: string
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
  pending_department_approval: 'Awaiting Department Head',
  returned_for_correction: 'Returned for correction',
  rejected: 'Rejected',
  approved: 'Approved — awaiting Storekeeper receipt',
  received: 'Received by Storekeeper',
  under_inspection: 'Under inspection',
  partially_resolved: 'Partially resolved',
  restocked: 'Returned to stock',
  returned_to_store: 'Returned to store',
  under_repair: 'Under repair',
  repaired_pending_inspection: 'Repaired — awaiting reinspection',
  proposed_disposal: 'Disposal proposed',
  awaiting_disposal_approval: 'Awaiting disposal approval',
  awaiting_disposal_execution: 'Approved — awaiting disposal execution',
  disposed: 'Disposed',
  closed: 'Closed',
  cancelled: 'Cancelled',
  sent_for_repair: 'Sent for repair (legacy)',
}

export const RETURN_TYPE_LABELS: Record<ReturnType, string> = {
  consumable: 'Consumable',
  fixed_asset: 'Fixed asset',
}

export const RETURN_RESOLUTION_LABELS: Record<ReturnResolution, string> = {
  pending: 'Pending resolution',
  restocked: 'Restocked',
  returned_to_store: 'Returned to store',
  repair: 'Repair',
  disposal: 'Disposal',
  mixed: 'Mixed',
  closed: 'Closed',
}

export const RETURN_REPAIR_STATUS_LABELS: Record<ReturnRepairStatus, string> = {
  awaiting_repair: 'Awaiting repair',
  sent_for_repair: 'Sent for repair',
  under_repair: 'Under repair',
  completed: 'Repair completed',
  returned_from_repair: 'Returned from repair',
  re_inspection_required: 'Reinspection required',
  failed: 'Repair failed',
  cancelled: 'Cancelled',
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
  | 'pending_inspection'
  | 'pending_disposal'
  | 'reported_missing'
  | 'written_off_lost'
  | 'disposed'
  | 'pending_acknowledgement'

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
  custodyAssignedBy: string | null
  custodyAssignedByName: string | null
  custodyAssignedAt: string | null
  custodyAssignmentReason: string | null
  custodyAssignmentReference: string | null
  custodyAcknowledgedBy: string | null
  custodyAcknowledgedByName: string | null
  custodyAcknowledgedAt: string | null
  custodyAcknowledgementReference: string | null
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
  returnId: string | null
  returnReference: string | null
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
  proceedsAmount: number
  disposalCosts: number
  netBookValue: number | null
  gainLoss: number | null
  financialStatus: 'pending' | 'subledger_posted' | 'not_capitalized'
  journalReference: string | null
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
  sourceType: 'giv' | 'asset' | null
  givItemId: number | null
  givNumber: string | null
  expectedQuantity: number
  returnedQuantity: number
  decision: 'pending' | 'retained' | 'returned'
  status: 'outstanding' | 'returned' | 'retained'
  resolutionStatus: 'outstanding' | 'in_progress' | 'resolved' | 'retained'
  blockedReason: string | null
  returnId: string | null
  returnReference: string | null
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
  pending_inspection: 'Pending inspection',
  pending_disposal: 'Pending disposal',
  reported_missing: 'Reported missing',
  written_off_lost: 'Written off — lost',
  disposed: 'Disposed',
  pending_acknowledgement: 'Pending employee acknowledgement',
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

export const CLEARANCE_RESOLUTION_LABELS: Record<ClearanceItem['resolutionStatus'], string> = {
  outstanding: 'Outstanding',
  in_progress: 'In progress',
  resolved: 'Resolved',
  retained: 'Retained',
}

// ---------------------------------------------------------------------------
// Financial asset subledger (no general-ledger integration is assumed)
// ---------------------------------------------------------------------------

export type FinanceMethod = 'straight_line' | 'declining_balance'
export type FinancePolicyStatus = 'draft' | 'active' | 'retired'
export type FinanceFrequency = 'monthly' | 'quarterly' | 'annual'
export type FinanceStartConvention = 'same_month' | 'next_month'
export type FinancialTransactionType =
  | 'CAPITALIZATION'
  | 'DEPRECIATION'
  | 'REVALUATION'
  | 'IMPAIRMENT'
  | 'DISPOSAL'
  | 'REVERSAL'
  | 'CORRECTION'
export type GlStatus = 'unposted' | 'exported' | 'posted'
export type ValuationStatus = 'pending' | 'approved' | 'rejected'

export interface FinancePolicy {
  id: string
  name: string
  category: string | null
  method: FinanceMethod
  usefulLifeMonths: number
  residualPercent: number
  annualRate: number | null
  startConvention: FinanceStartConvention
  frequency: FinanceFrequency
  capitalizationThreshold: number
  switchToStraightLine: boolean
  status: FinancePolicyStatus
  demo: boolean
  preparedBy: string
  preparedByName: string
  approvedBy: string | null
  approvedByName: string | null
  approvedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AssetFinancialProfile {
  assetId: string
  assetCode: string
  assetName: string
  policyId: string
  policyName: string
  capitalizationDate: string
  capitalizedCost: number
  usefulLifeMonths: number
  residualValue: number
  method: FinanceMethod
  annualRate: number | null
  depreciationStartDate: string
  sourceType: string
  sourceId: string | null
  status: 'active' | 'fully_depreciated' | 'disposed' | 'pending_policy'
  accumulatedDepreciation: number
  netBookValue: number
  createdAt: string
  updatedAt: string
}

export interface FinancialPeriod {
  id: string
  periodStart: string
  periodEnd: string
  label: string
  status: 'open' | 'locked'
  lockedBy: string | null
  lockedByName: string | null
  lockedAt: string | null
  createdAt: string
}

export interface DepreciationRun {
  id: string
  reference: string
  policyId: string
  policyName: string
  periodStart: string
  periodEnd: string
  status: 'draft' | 'posted' | 'reversed'
  totalAmount: number
  entryCount: number
  preparedBy: string
  preparedByName: string
  preparedAt: string
  postedBy: string | null
  postedByName: string | null
  postedAt: string | null
  reversedBy: string | null
  reversedAt: string | null
  notes: string | null
  createdAt: string
}

export interface DepreciationEntry {
  id: string
  runId: string
  assetId: string
  assetCode: string
  assetName: string
  periodStart: string
  periodEnd: string
  openingNbv: number
  depreciationAmount: number
  accumulatedAfter: number
  nbvAfter: number
  createdAt: string
}

export interface AssetRevaluation {
  id: string
  assetId: string
  assetCode: string
  assetName: string
  valuationDate: string
  previousCarrying: number
  newValue: number
  adjustment: number
  reason: string
  evidenceReference: string | null
  status: ValuationStatus
  requestedBy: string
  requestedByName: string
  requestedAt: string
  approvedBy: string | null
  approvedByName: string | null
  approvedAt: string | null
  decisionComments: string
  createdAt: string
  updatedAt: string
}

export interface AssetImpairment {
  id: string
  assetId: string
  assetCode: string
  assetName: string
  assessmentDate: string
  previousCarrying: number
  impairmentAmount: number
  revisedCarrying: number
  reason: string
  evidenceReference: string | null
  status: ValuationStatus
  requestedBy: string
  requestedByName: string
  requestedAt: string
  approvedBy: string | null
  approvedByName: string | null
  approvedAt: string | null
  decisionComments: string
  createdAt: string
  updatedAt: string
}

export interface AssetFinancialTransaction {
  id: string
  assetId: string
  assetCode: string
  assetName: string
  transactionType: FinancialTransactionType
  amount: number
  effectiveDate: string
  sourceType: string
  sourceId: string
  description: string
  reversalOfTransactionId: string | null
  glStatus: GlStatus
  journalReference: string | null
  createdBy: string
  createdByName: string
  createdAt: string
}

export interface AssetFinanceSummary {
  assetId: string
  assetCode: string
  assetName: string
  category: string
  acquisitionCost: number
  accumulatedDepreciation: number
  netBookValue: number
  capitalized: boolean
  policyName: string | null
  status: string
}

export const FINANCE_METHOD_LABELS: Record<FinanceMethod, string> = {
  straight_line: 'Straight line',
  declining_balance: 'Declining balance',
}

export const FINANCE_POLICY_STATUS_LABELS: Record<FinancePolicyStatus, string> = {
  draft: 'Draft — not usable',
  active: 'Active — approved',
  retired: 'Retired',
}

export const FINANCE_FREQUENCY_LABELS: Record<FinanceFrequency, string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  annual: 'Annual',
}

export const FINANCE_START_CONVENTION_LABELS: Record<FinanceStartConvention, string> = {
  same_month: 'Start in the acquisition month',
  next_month: 'Start the following month',
}

export const VALUATION_STATUS_LABELS: Record<ValuationStatus, string> = {
  pending: 'Awaiting Approving Authority',
  approved: 'Approved',
  rejected: 'Rejected',
}

export const GL_STATUS_LABELS: Record<GlStatus, string> = {
  unposted: 'Unposted journal',
  exported: 'Exported (not posted to GL)',
  posted: 'Posted',
}

export const FINANCIAL_TRANSACTION_LABELS: Record<FinancialTransactionType, string> = {
  CAPITALIZATION: 'Capitalization',
  DEPRECIATION: 'Depreciation',
  REVALUATION: 'Revaluation',
  IMPAIRMENT: 'Impairment',
  DISPOSAL: 'Disposal',
  REVERSAL: 'Reversal',
  CORRECTION: 'Correction',
}

export const DEPRECIATION_RUN_STATUS_LABELS: Record<DepreciationRun['status'], string> = {
  draft: 'Draft',
  posted: 'Posted',
  reversed: 'Reversed',
}
