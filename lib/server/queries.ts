import 'server-only'
import type {
  AuditLog,
  Branch,
  Department,
  Item,
  ItemRequest,
  Location,
  PublicUser,
  RequestApproval,
  RequestFulfillment,
  RequestLine,
  RoleId,
  StockTransaction,
} from '@/lib/types'
import { roleNames } from '@/lib/server/roles'
import {
  APPROVAL_COLS,
  BRANCH_COLS,
  DEPARTMENT_COLS,
  FULFILLMENT_COLS,
  FULFILLMENT_JOINS,
  ITEM_COLS,
  LOCATION_COLS,
  PUBLIC_USER_COLS,
  REQUEST_COLS,
  REQUEST_JOINS,
  STOCK_COLS,
  STOCK_TRANSACTION_COLS,
  STOCK_TRANSACTION_JOINS,
  sql,
  sqlOne,
} from './db'
import { canApproveAtLevel } from '@/lib/approvals'
import { can } from './access'
import type { SessionContext } from './session'

/** SQL predicate limiting rows to the branches the user may see. Appends its param to `params`. */
function branchScope(ctx: SessionContext, column: string, params: unknown[]) {
  if (can(ctx, 'scope.all_branches')) return 'TRUE'
  params.push(ctx.user.branchId)
  return `${column} = $${params.length}`
}

/** Asset Management Officers only see locations in their custody; everyone else is branch-scoped. */
function locationScope(ctx: SessionContext, alias: string, params: unknown[]) {
  if (can(ctx, 'scope.own_locations')) {
    params.push(ctx.user.id)
    return `${alias}.custodian_user_id = $${params.length}`
  }
  return branchScope(ctx, `${alias}.branch_id`, params)
}

export function scopedBranches(ctx: SessionContext) {
  const params: unknown[] = []
  return sql<Branch>(
    `SELECT ${BRANCH_COLS()} FROM branches b WHERE ${branchScope(ctx, 'b.id', params)} ORDER BY b.code`,
    params,
  )
}

export function listBranches(ctx: SessionContext) {
  const params: unknown[] = []
  return sql<Branch & { departmentCount: number; userCount: number; locationCount: number }>(
    `SELECT ${BRANCH_COLS()},
       (SELECT count(*)::int FROM departments d WHERE d.branch_id = b.id) AS "departmentCount",
       (SELECT count(*)::int FROM users u WHERE u.branch_id = b.id) AS "userCount",
       (SELECT count(*)::int FROM locations l WHERE l.branch_id = b.id) AS "locationCount"
     FROM branches b
     WHERE ${branchScope(ctx, 'b.id', params)}
     ORDER BY b.code`,
    params,
  )
}

export function listDepartments(ctx: SessionContext) {
  const params: unknown[] = []
  return sql<Department & { branchName: string; staffCount: number }>(
    `SELECT ${DEPARTMENT_COLS()}, b.name AS "branchName",
       (SELECT count(*)::int FROM users u WHERE u.department_id = d.id) AS "staffCount"
     FROM departments d JOIN branches b ON b.id = d.branch_id
     WHERE ${branchScope(ctx, 'd.branch_id', params)}
     ORDER BY b.name, d.name`,
    params,
  )
}

export function scopedLocations(ctx: SessionContext) {
  const params: unknown[] = []
  return sql<Location>(
    `SELECT ${LOCATION_COLS()} FROM locations l WHERE ${locationScope(ctx, 'l', params)} ORDER BY l.name`,
    params,
  )
}

export function listLocations(ctx: SessionContext) {
  const params: unknown[] = []
  return sql<Location & { branchName: string; custodianName: string | null; itemCount: number }>(
    `SELECT ${LOCATION_COLS()}, b.name AS "branchName", c.full_name AS "custodianName",
       (SELECT count(*)::int FROM stock_balances s WHERE s.location_id = l.id) AS "itemCount"
     FROM locations l
     JOIN branches b ON b.id = l.branch_id
     LEFT JOIN users c ON c.id = l.custodian_user_id
     WHERE ${locationScope(ctx, 'l', params)}
     ORDER BY b.name, l.name`,
    params,
  )
}

export async function listUsers(ctx: SessionContext) {
  const params: unknown[] = []
  let scope: string
  if (can(ctx, 'scope.all_branches')) scope = 'TRUE'
  else if (can(ctx, 'scope.department')) {
    params.push(ctx.user.departmentId)
    scope = `u.department_id = $1`
  } else scope = branchScope(ctx, 'u.branch_id', params)

  const rows = await sql<PublicUser & { branchName: string; departmentName: string | null }>(
    `SELECT ${PUBLIC_USER_COLS()}, b.name AS "branchName", d.name AS "departmentName"
     FROM users u
     JOIN branches b ON b.id = u.branch_id
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE ${scope}
     ORDER BY u.full_name`,
    params,
  )
  const names = await roleNames()
  return rows.map((u) => ({ ...u, roleName: names[u.roleId] ?? u.roleId }))
}

export function listItems(ctx: SessionContext) {
  const params: unknown[] = []
  return sql<Item & { onHand: number }>(
    `SELECT ${ITEM_COLS()},
       COALESCE((
         SELECT sum(s.on_hand_quantity) FROM stock_balances s JOIN locations l ON l.id = s.location_id
         WHERE s.item_id = i.id AND ${locationScope(ctx, 'l', params)}
       ), 0)::int AS "onHand"
     FROM items i
     ORDER BY i.item_code`,
    params,
  )
}

export type StockLevel = 'out' | 'reorder' | 'low' | 'ok' | 'over'

export function stockLevel(available: number, item: { reorderPoint: number; minimumStockLevel: number; maximumStockLevel: number }): StockLevel {
  if (available <= 0) return 'out'
  if (available < item.minimumStockLevel) return 'low'
  if (available <= item.reorderPoint) return 'reorder'
  if (item.maximumStockLevel > 0 && available > item.maximumStockLevel) return 'over'
  return 'ok'
}

interface StockRow {
  id: string
  itemId: string
  locationId: string
  onHandQuantity: number
  reservedQuantity: number
  updatedAt: string
  available: number
  itemCode: string
  itemName: string
  category: string
  unit: string
  reorderPoint: number
  minimumStockLevel: number
  maximumStockLevel: number
  locationName: string
  branchId: string
  branchName: string
}

export async function listStock(ctx: SessionContext) {
  const params: unknown[] = []
  const rows = await sql<StockRow>(
    `SELECT ${STOCK_COLS()}, s.available_quantity AS available,
       i.item_code AS "itemCode", i.name AS "itemName", i.category, i.unit_of_measurement AS unit,
       i.reorder_point AS "reorderPoint", i.minimum_stock_level AS "minimumStockLevel",
       i.maximum_stock_level AS "maximumStockLevel",
       l.name AS "locationName", l.branch_id AS "branchId", b.name AS "branchName"
     FROM stock_balances s
     JOIN items i ON i.id = s.item_id
     JOIN locations l ON l.id = s.location_id
     JOIN branches b ON b.id = l.branch_id
     WHERE ${locationScope(ctx, 'l', params)}
     ORDER BY i.item_code, l.name`,
    params,
  )
  return rows.map((r) => ({ ...r, level: stockLevel(r.available, r) }))
}

export async function categories() {
  const rows = await sql<{ category: string }>(`SELECT DISTINCT category FROM items ORDER BY category`)
  return rows.map((r) => r.category)
}

export async function custodianCandidates(branchId?: string) {
  const params: unknown[] = [JSON.stringify('locations.custody')]
  const clauses = [
    "u.status = 'active'",
    "r.status = 'active'",
    'JSON_CONTAINS(r.permissions, $1)',
  ]
  if (branchId) {
    params.push(branchId)
    clauses.push(`u.branch_id = $${params.length}`)
  }
  const rows = await sql<{ id: string; fullName: string; branchId: string; roleId: RoleId }>(
    `SELECT u.id, u.full_name AS "fullName", u.branch_id AS "branchId", u.role_id AS "roleId"
     FROM users u JOIN roles r ON r.id = u.role_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY u.full_name`,
    params,
  )
  const names = await roleNames()
  return rows.map(({ roleId, ...u }) => ({ ...u, roleName: names[roleId] ?? roleId }))
}

export function departmentOptions(ctx: SessionContext) {
  const params: unknown[] = []
  return sql<{ id: string; name: string; branchId: string }>(
    `SELECT d.id, d.name, d.branch_id AS "branchId" FROM departments d
     WHERE d.status = 'active' AND ${branchScope(ctx, 'd.branch_id', params)}
     ORDER BY d.name`,
    params,
  )
}

export async function roleUserCounts() {
  const rows = await sql<{ roleId: RoleId; count: number }>(
    `SELECT role_id AS "roleId", count(*)::int AS count FROM users GROUP BY role_id`,
  )
  return Object.fromEntries(rows.map((r) => [r.roleId, r.count])) as Partial<Record<RoleId, number>>
}

const AUDIT_COLS = `id::text AS id, user_id AS "userId", username, action, entity_type AS "entityType",
  entity_id AS "entityId", old_value AS "oldValue", new_value AS "newValue", ip_address AS "ipAddress", timestamp`

export function recentAuditLogs(limit: number) {
  return sql<AuditLog>(`SELECT ${AUDIT_COLS} FROM audit_logs ORDER BY timestamp DESC, id DESC LIMIT $1`, [limit])
}

export async function auditFacets() {
  const [actions, entities] = await Promise.all([
    sql<{ v: string }>(`SELECT DISTINCT action AS v FROM audit_logs ORDER BY v`),
    sql<{ v: string }>(`SELECT DISTINCT entity_type AS v FROM audit_logs ORDER BY v`),
  ])
  return { actions: actions.map((r) => r.v), entities: entities.map((r) => r.v) }
}

/** Filtered, paginated audit search executed in the database. */
export async function searchAuditLogs(filters: { q: string; action: string; entity: string; page: string; pageSize: number }) {
  const where: string[] = []
  const params: unknown[] = []
  if (filters.q) {
    params.push(`%${filters.q}%`)
    const p = `$${params.length}`
    where.push(`(username ILIKE ${p} OR entity_id ILIKE ${p} OR ip_address ILIKE ${p})`)
  }
  if (filters.action) {
    params.push(filters.action)
    where.push(`action = $${params.length}`)
  }
  if (filters.entity) {
    params.push(filters.entity)
    where.push(`entity_type = $${params.length}`)
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : ''

  const total = (await sqlOne<{ n: number }>(`SELECT count(*)::int AS n FROM audit_logs ${clause}`, params))?.n ?? 0
  const pageCount = Math.max(1, Math.ceil(total / filters.pageSize))
  const page = Math.min(Math.max(1, Number.parseInt(filters.page, 10) || 1), pageCount)
  const rows = await sql<AuditLog>(
    `SELECT ${AUDIT_COLS} FROM audit_logs ${clause}
     ORDER BY timestamp DESC, id DESC
     LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, filters.pageSize, (page - 1) * filters.pageSize],
  )
  return { rows, total, page, pageCount, pageSize: filters.pageSize }
}

export type RequestView = 'mine' | 'review' | 'all' | 'fulfillment'

type RequestHeader = Omit<ItemRequest, 'lines' | 'totalQuantity' | 'totalIssuedQuantity'>

/** Attach request lines and computed totals to a page of request headers. */
async function attachRequestLines(rows: RequestHeader[]): Promise<ItemRequest[]> {
  if (rows.length === 0) return []
  const params: unknown[] = rows.map((row) => row.id)
  const placeholders = params.map((_, index) => `$${index + 1}`).join(', ')
  const lineRows = await sql<Omit<RequestLine, 'requiresStock'> & { requiresStock: number | boolean }>(
    `SELECT l.id, l.request_id AS \`requestId\`, l.line_number AS \`lineNumber\`,
            l.item_id AS \`itemId\`, i.item_code AS \`itemCode\`, l.item_name AS \`itemName\`,
            COALESCE(l.description, '') AS description,
            l.unit_of_measurement AS \`unitOfMeasurement\`, l.item_type AS \`itemType\`,
            l.quantity, l.issued_quantity AS \`issuedQuantity\`,
            l.cancelled_quantity AS \`cancelledQuantity\`,
            (l.quantity - l.issued_quantity - l.cancelled_quantity) AS \`remainingQuantity\`,
            l.unit_cost AS \`unitCost\`, l.estimated_cost AS \`estimatedCost\`,
            l.requires_stock AS \`requiresStock\`,
            l.already_ordered_reference AS \`alreadyOrderedReference\`,
            l.cancellation_reason AS \`cancellationReason\`
     FROM item_request_lines l
     LEFT JOIN items i ON i.id = l.item_id
     WHERE l.request_id IN (${placeholders})
     ORDER BY l.request_id, l.line_number`,
    params,
  )

  const byRequest = new Map<string, RequestLine[]>()
  for (const line of lineRows) {
    const normalised: RequestLine = { ...line, requiresStock: Boolean(line.requiresStock) }
    const list = byRequest.get(line.requestId) ?? []
    list.push(normalised)
    byRequest.set(line.requestId, list)
  }

  return rows.map((row) => {
    const lines = byRequest.get(row.id) ?? []
    return {
      ...row,
      lines,
      totalQuantity: lines.reduce((sum, line) => sum + line.quantity, 0),
      totalIssuedQuantity: lines.reduce((sum, line) => sum + line.issuedQuantity, 0),
    }
  })
}

/** Asset Management Officers only see requests connected to a location they custody. */
function custodyScope(ctx: SessionContext, params: unknown[]) {
  params.push(ctx.user.id)
  return `EXISTS (
    SELECT 1 FROM locations fl
    WHERE fl.custodian_user_id = $${params.length}
      AND fl.branch_id = r.branch_id
      AND (r.delivery_location_id IS NULL OR fl.id = r.delivery_location_id)
  )`
}

export async function listItemRequests(ctx: SessionContext, view: RequestView = 'mine') {
  const params: unknown[] = []
  let scope: string

  if (view === 'mine') {
    params.push(ctx.user.id)
    scope = `r.requester_id = $${params.length}`
  } else {
    scope = branchScope(ctx, 'r.branch_id', params)
    // Department heads see only their own department, even within the same branch.
    if (can(ctx, 'scope.department') && ctx.user.departmentId) {
      params.push(ctx.user.departmentId)
      scope += ` AND r.department_id = $${params.length}`
    }
    if (view === 'review') {
      scope += ` AND r.status IN ('pending_first', 'pending_second')`
    }
    if (view === 'fulfillment') {
      scope += ` AND r.status IN ('approved', 'partially_issued')`
      scope += ` AND EXISTS (
        SELECT 1 FROM item_request_lines fl
        WHERE fl.request_id = r.id AND fl.requires_stock = 1 AND fl.issued_quantity < fl.quantity
      )`
      if (can(ctx, 'scope.own_locations')) scope += ` AND ${custodyScope(ctx, params)}`
    }
    if (view === 'all' && can(ctx, 'scope.own_locations')) {
      scope += ` AND r.status IN ('approved', 'partially_issued', 'issued')`
      scope += ` AND ${custodyScope(ctx, params)}`
    }
  }

  const rows = await sql<RequestHeader>(
    `SELECT ${REQUEST_COLS()}
     FROM item_requests r ${REQUEST_JOINS}
     WHERE ${scope}
     ORDER BY r.submitted_at DESC, r.id DESC`,
    params,
  )
  return attachRequestLines(rows)
}

export async function findItemRequest(id: string) {
  const row = await sqlOne<RequestHeader>(
    `SELECT ${REQUEST_COLS()} FROM item_requests r ${REQUEST_JOINS} WHERE r.id = $1`,
    [id],
  )
  if (!row) return null
  const [request] = await attachRequestLines([row])
  return request
}

export function requestApprovals(requestId: string) {
  return sql<RequestApproval>(
    `SELECT ${APPROVAL_COLS()}
     FROM request_approvals a JOIN users approver ON approver.id = a.approver_id
     WHERE a.request_id = $1 ORDER BY a.level`,
    [requestId],
  )
}

export function requestFulfillments(requestId: string) {
  return sql<RequestFulfillment>(
    `SELECT ${FULFILLMENT_COLS()}
     FROM request_fulfillments f ${FULFILLMENT_JOINS}
     WHERE f.request_id = $1 ORDER BY f.issued_at, f.id`,
    [requestId],
  )
}

export function stockTransactionsForRequest(requestId: string) {
  return sql<StockTransaction>(
    `SELECT ${STOCK_TRANSACTION_COLS()}
     FROM stock_transactions tx ${STOCK_TRANSACTION_JOINS}
     WHERE tx.related_request_id = $1 ORDER BY tx.performed_at, tx.id`,
    [requestId],
  )
}

export interface IssuableStock {
  id: string
  itemId: string
  itemCode: string
  itemName: string
  locationId: string
  locationName: string
  onHandQuantity: number
  reservedQuantity: number
  available: number
}

/** Stock lines in the request's branch that the current user may issue from. */
export function issuableStock(ctx: SessionContext, request: Pick<ItemRequest, 'branchId' | 'lines'>) {
  const itemIds = [
    ...new Set(
      request.lines
        .filter((line) => line.requiresStock && line.itemId)
        .map((line) => line.itemId as string),
    ),
  ]
  if (itemIds.length === 0) return Promise.resolve([] as IssuableStock[])

  const params: unknown[] = [...itemIds, request.branchId]
  const itemSlots = itemIds.map((_, index) => `$${index + 1}`).join(', ')
  const branchSlot = `$${itemIds.length + 1}`
  return sql<IssuableStock>(
    `SELECT ${STOCK_COLS('s')}, i.item_code AS "itemCode", i.name AS "itemName",
            l.name AS "locationName", s.available_quantity AS available
     FROM stock_balances s
     JOIN locations l ON l.id = s.location_id
     JOIN items i ON i.id = s.item_id
     WHERE s.item_id IN (${itemSlots}) AND l.branch_id = ${branchSlot} AND l.status = 'active'
       AND ${locationScope(ctx, 'l', params)}
     ORDER BY i.item_code, l.name`,
    params,
  )
}

/** Active items with available stock visible to the requester's scope. */
export function requestableItems(ctx: SessionContext) {
  const params: unknown[] = []
  return sql<Item & { available: number }>(
    `SELECT ${ITEM_COLS()}, COALESCE((
       SELECT sum(s.available_quantity) FROM stock_balances s JOIN locations l ON l.id = s.location_id
       WHERE s.item_id = i.id AND ${locationScope(ctx, 'l', params)}
     ), 0) AS "available"
     FROM items i
     WHERE i.status = 'active'
     ORDER BY i.item_code`,
    params,
  )
}

/** Number of requests the current user can actually decide on. */
export async function pendingReviewCount(ctx: SessionContext) {
  const rows = await listItemRequests(ctx, 'review')
  return rows.filter(
    (r) =>
      r.requesterId !== ctx.user.id &&
      canApproveAtLevel(ctx.permissions, r.status === 'pending_first' ? 1 : 2),
  ).length
}

export async function pendingFulfillmentCount(ctx: SessionContext) {
  return (await listItemRequests(ctx, 'fulfillment')).length
}
