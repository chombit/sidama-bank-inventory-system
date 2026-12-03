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
  remainingQuantity: number
  unitCost: number
  estimatedCost: number
  requiresStock: boolean
  alreadyOrderedReference: string | null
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
  reference: string
  locationId: string
  locationName: string
  quantityIssued: number
  issuedBy: string
  issuedByName: string
  issuedAt: string
  note: string
}

export type StockTransactionType =
  | 'REQUEST_ISSUE'
  | 'RECEIPT'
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
