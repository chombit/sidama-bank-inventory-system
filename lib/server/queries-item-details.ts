import 'server-only'
import { can } from './access'
import { ITEM_COLS, sql, sqlOne } from './db'
import type { SessionContext } from './session'

function branchScope(ctx: SessionContext, column: string, params: unknown[]) {
  if (can(ctx, 'scope.all_branches')) return 'TRUE'
  params.push(ctx.user.branchId)
  return `${column} = $${params.length}`
}

function locationScope(ctx: SessionContext, alias: string, params: unknown[]) {
  if (can(ctx, 'scope.own_locations')) {
    params.push(ctx.user.id)
    return `${alias}.custodian_user_id = $${params.length}`
  }
  return branchScope(ctx, `${alias}.branch_id`, params)
}

export interface ItemDetailHeader {
  id: string
  itemCode: string
  name: string
  description: string
  category: string
  unitOfMeasurement: string
  itemType: 'consumable' | 'fixed_asset'
  unitCost: number
  minimumStockLevel: number
  maximumStockLevel: number
  reorderPoint: number
  status: 'active' | 'inactive'
  hasSerialNumbers: number | boolean
  defaultSupplierId: string | null
  defaultSupplierName: string | null
  createdAt: string
  updatedAt: string
}

export function findItemDetail(id: string) {
  return sqlOne<ItemDetailHeader>(
    `SELECT ${ITEM_COLS()}, i.has_serial_numbers AS \`hasSerialNumbers\`,
            i.default_supplier_id AS \`defaultSupplierId\`, sup.name AS \`defaultSupplierName\`
     FROM items i
     LEFT JOIN suppliers sup ON sup.id = i.default_supplier_id
     WHERE i.id = $1`,
    [id],
  )
}

export interface ItemStockRow {
  id: string
  locationId: string
  locationName: string
  locationType: string
  branchId: string
  branchName: string
  custodianName: string | null
  onHandQuantity: number
  reservedQuantity: number
  available: number
  updatedAt: string
}

export function itemStockBalances(ctx: SessionContext, itemId: string) {
  const params: unknown[] = [itemId]
  const scope = locationScope(ctx, 'l', params)
  return sql<ItemStockRow>(
    `SELECT s.id, s.location_id AS \`locationId\`, l.name AS \`locationName\`, l.type AS \`locationType\`,
            l.branch_id AS \`branchId\`, b.name AS \`branchName\`, c.full_name AS \`custodianName\`,
            s.on_hand_quantity AS \`onHandQuantity\`, s.reserved_quantity AS \`reservedQuantity\`,
            s.available_quantity AS available, s.updated_at AS \`updatedAt\`
     FROM stock_balances s
     JOIN locations l ON l.id = s.location_id
     JOIN branches b ON b.id = l.branch_id
     LEFT JOIN users c ON c.id = l.custodian_user_id
     WHERE s.item_id = $1 AND ${scope}
     ORDER BY b.name, l.name`,
    params,
  )
}

export interface ItemGrvRow {
  id: number
  grvId: string
  grvNumber: string
  receivedDate: string
  status: string
  supplierName: string | null
  receiptReference: string | null
  locationName: string
  branchName: string
  quantity: number
  unitOfMeasurement: string | null
  serialNumbers: unknown
  conditionNotes: string | null
  receivedByName: string
  inspectedByName: string | null
}

export function itemGrvHistory(ctx: SessionContext, itemId: string) {
  const params: unknown[] = [itemId]
  const scope = locationScope(ctx, 'l', params)
  return sql<ItemGrvRow>(
    `SELECT gi.id, g.id AS \`grvId\`, g.grv_number AS \`grvNumber\`, g.received_date AS \`receivedDate\`,
            g.status, g.supplier_name AS \`supplierName\`, g.receipt_reference AS \`receiptReference\`,
            l.name AS \`locationName\`, b.name AS \`branchName\`, gi.quantity,
            gi.unit_of_measurement AS \`unitOfMeasurement\`, gi.serial_numbers AS \`serialNumbers\`,
            gi.condition_notes AS \`conditionNotes\`, ru.full_name AS \`receivedByName\`,
            iu.full_name AS \`inspectedByName\`
     FROM grv_items gi
     JOIN goods_receiving_vouchers g ON g.id = gi.grv_id
     JOIN locations l ON l.id = g.location_id
     JOIN branches b ON b.id = l.branch_id
     JOIN users ru ON ru.id = g.received_by
     LEFT JOIN users iu ON iu.id = g.inspected_by
     WHERE gi.item_id = $1 AND ${scope}
     ORDER BY g.received_date DESC, gi.id DESC`,
    params,
  )
}

export interface ItemGivRow {
  id: number
  givId: string
  givNumber: string
  issueDate: string
  requestReference: string | null
  issuedToUserName: string | null
  issuedToName: string | null
  departmentName: string | null
  locationName: string
  branchName: string
  quantity: number
  unitOfMeasurement: string
  serialNumbers: unknown
  acknowledgementReference: string | null
  acknowledgedAt: string | null
  acknowledgedByName: string | null
  receivedQuantity: number
  issuedByName: string
}

export function itemGivHistory(ctx: SessionContext, itemId: string) {
  const params: unknown[] = [itemId]
  const scope = locationScope(ctx, 'l', params)
  return sql<ItemGivRow>(
    `SELECT gi.id, g.id AS \`givId\`, g.giv_number AS \`givNumber\`, g.issue_date AS \`issueDate\`,
            r.reference AS \`requestReference\`, tu.full_name AS \`issuedToUserName\`,
            g.issued_to_name AS \`issuedToName\`, d.name AS \`departmentName\`,
            l.name AS \`locationName\`, b.name AS \`branchName\`, gi.quantity,
            i.unit_of_measurement AS \`unitOfMeasurement\`, gi.serial_numbers AS \`serialNumbers\`,
            g.acknowledgement_reference AS \`acknowledgementReference\`,
            g.acknowledged_at AS \`acknowledgedAt\`, acku.full_name AS \`acknowledgedByName\`,
            gi.received_quantity AS \`receivedQuantity\`, u.full_name AS \`issuedByName\`
     FROM giv_items gi
     JOIN goods_issue_vouchers g ON g.id = gi.giv_id
     JOIN items i ON i.id = gi.item_id
     JOIN locations l ON l.id = g.location_id
     JOIN branches b ON b.id = l.branch_id
     JOIN users u ON u.id = g.issued_by
     LEFT JOIN users tu ON tu.id = g.issued_to_user
     LEFT JOIN users acku ON acku.id = g.acknowledged_by
     LEFT JOIN item_requests r ON r.id = g.request_id
     LEFT JOIN departments d ON d.id = g.department_id
     WHERE gi.item_id = $1 AND ${scope}
     ORDER BY g.issue_date DESC, gi.id DESC`,
    params,
  )
}

export interface ItemReturnRow {
  id: string
  reference: string
  returnType: string
  quantity: number
  receivedQuantity: number
  acceptedQuantity: number
  repairQuantity: number
  disposalQuantity: number
  disposedQuantity: number
  status: string
  reason: string
  itemCondition: string
  returningName: string
  receivedByName: string
  evidenceReference: string | null
  inspectionNotes: string | null
  returnedAt: string
  transactionReference: string | null
  locationName: string
  branchName: string
}

export function itemReturnHistory(ctx: SessionContext, itemId: string) {
  const params: unknown[] = [itemId]
  const scope = locationScope(ctx, 'l', params)
  return sql<ItemReturnRow>(
    `SELECT r.id, r.reference, r.return_type AS \`returnType\`, r.quantity,
            r.received_quantity AS \`receivedQuantity\`, r.accepted_quantity AS \`acceptedQuantity\`,
            r.repair_quantity AS \`repairQuantity\`, r.disposal_quantity AS \`disposalQuantity\`,
            r.disposed_quantity AS \`disposedQuantity\`, r.status, r.reason,
            r.item_condition AS \`itemCondition\`, r.returning_name AS \`returningName\`,
            u.full_name AS \`receivedByName\`, r.evidence_reference AS \`evidenceReference\`,
            r.inspection_notes AS \`inspectionNotes\`, r.returned_at AS \`returnedAt\`,
            r.transaction_reference AS \`transactionReference\`, l.name AS \`locationName\`,
            b.name AS \`branchName\`
     FROM item_returns r
     JOIN locations l ON l.id = r.location_id
     JOIN branches b ON b.id = l.branch_id
     JOIN users u ON u.id = r.received_by
     WHERE r.item_id = $1 AND ${scope}
     ORDER BY r.returned_at DESC, r.id DESC`,
    params,
  )
}

export interface ItemAdjustmentRow {
  id: string
  reference: string
  requestedAt: string
  direction: string
  reason: string
  quantity: number
  status: string
  explanation: string
  requestedByName: string
  decidedByName: string | null
  decidedAt: string | null
  decisionComments: string
  transactionReference: string | null
  locationName: string
  branchName: string
}

export function itemAdjustmentHistory(ctx: SessionContext, itemId: string) {
  const params: unknown[] = [itemId]
  const scope = locationScope(ctx, 'l', params)
  return sql<ItemAdjustmentRow>(
    `SELECT a.id, a.reference, a.requested_at AS \`requestedAt\`, a.direction, a.reason,
            a.quantity, a.status, a.explanation, ru.full_name AS \`requestedByName\`,
            du.full_name AS \`decidedByName\`, a.decided_at AS \`decidedAt\`,
            a.decision_comments AS \`decisionComments\`,
            a.transaction_reference AS \`transactionReference\`,
            l.name AS \`locationName\`, b.name AS \`branchName\`
     FROM stock_adjustments a
     JOIN locations l ON l.id = a.location_id
     JOIN branches b ON b.id = l.branch_id
     JOIN users ru ON ru.id = a.requested_by
     LEFT JOIN users du ON du.id = a.decided_by
     WHERE a.item_id = $1 AND ${scope}
     ORDER BY a.requested_at DESC, a.id DESC`,
    params,
  )
}

export interface ItemMovementRow {
  id: number
  reference: string
  performedAt: string
  transactionType: string
  direction: string
  quantity: number
  balanceAfter: number
  locationName: string
  branchName: string
  grvId: string | null
  grvNumber: string | null
  givId: string | null
  givNumber: string | null
  requestId: string | null
  requestReference: string | null
  performedByName: string
  note: string
}

export function itemMovementHistory(ctx: SessionContext, itemId: string) {
  const params: unknown[] = [itemId]
  const scope = locationScope(ctx, 'l', params)
  return sql<ItemMovementRow>(
    `SELECT t.id, t.reference, t.performed_at AS \`performedAt\`,
            t.transaction_type AS \`transactionType\`, t.direction, t.quantity,
            t.balance_after AS \`balanceAfter\`, l.name AS \`locationName\`, b.name AS \`branchName\`,
            grv.id AS \`grvId\`, grv.grv_number AS \`grvNumber\`,
            giv.id AS \`givId\`, giv.giv_number AS \`givNumber\`,
            r.id AS \`requestId\`, r.reference AS \`requestReference\`,
            u.full_name AS \`performedByName\`, t.note
     FROM stock_transactions t
     JOIN locations l ON l.id = t.location_id
     JOIN branches b ON b.id = l.branch_id
     JOIN users u ON u.id = t.performed_by
     LEFT JOIN goods_receiving_vouchers grv ON grv.id = t.grv_id
     LEFT JOIN goods_issue_vouchers giv ON giv.id = t.giv_id
     LEFT JOIN item_requests r ON r.id = t.related_request_id
     WHERE t.item_id = $1 AND ${scope}
     ORDER BY t.performed_at DESC, t.id DESC`,
    params,
  )
}

export interface ItemFixedAssetRow {
  id: string
  assetCode: string
  name: string
  serialNumber: string | null
  status: string
  conditionStatus: string
  custodianName: string | null
  departmentName: string | null
  locationName: string | null
  branchName: string
  acquisitionCost: number
}

export function itemFixedAssets(ctx: SessionContext, itemId: string) {
  const params: unknown[] = [itemId]
  const scope = can(ctx, 'scope.all_branches')
    ? 'TRUE'
    : (() => {
        params.push(ctx.user.branchId)
        return `a.branch_id = $${params.length}`
      })()
  return sql<ItemFixedAssetRow>(
    `SELECT a.id, a.asset_code AS \`assetCode\`, a.name, a.serial_number AS \`serialNumber\`,
            a.status, a.condition_status AS \`conditionStatus\`, cu.full_name AS \`custodianName\`,
            d.name AS \`departmentName\`, l.name AS \`locationName\`, b.name AS \`branchName\`,
            a.acquisition_cost AS \`acquisitionCost\`
     FROM fixed_assets a
     JOIN branches b ON b.id = a.branch_id
     LEFT JOIN users cu ON cu.id = a.custodian_user_id
     LEFT JOIN departments d ON d.id = a.department_id
     LEFT JOIN locations l ON l.id = a.location_id
     WHERE a.item_id = $1 AND ${scope}
     ORDER BY a.asset_code`,
    params,
  )
}

export function itemDepartmentUsage(itemId: string) {
  return sql<{ departmentId: string; departmentName: string; branchName: string; source: string; n: number }>(
    `SELECT d.id AS \`departmentId\`, d.name AS \`departmentName\`, b.name AS \`branchName\`,
            'Requisition' AS source, COUNT(*) AS n
     FROM item_request_lines il
     JOIN item_requests r ON r.id = il.request_id
     JOIN departments d ON d.id = r.department_id
     JOIN branches b ON b.id = d.branch_id
     WHERE il.item_id = $1
     GROUP BY d.id, d.name, b.name
     UNION ALL
     SELECT d.id, d.name, b.name, 'Asset custody', COUNT(*)
     FROM fixed_assets a
     JOIN departments d ON d.id = a.department_id
     JOIN branches b ON b.id = a.branch_id
     WHERE a.item_id = $1
     GROUP BY d.id, d.name, b.name
     ORDER BY departmentName, source`,
    [itemId],
  )
}
