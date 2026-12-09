import 'server-only'
import type { SessionContext } from './session'
import { can } from './access'
import { sql } from './db'
import type { ReportColumn } from '@/lib/reports'
import { listItemRequests } from './queries'
import { canApproveAtLevel } from '@/lib/approvals'
import { listAssetTransfers } from './queries-asset-transfers'
import { listAssetMaintenance } from './queries-asset-maintenance'
import { listAssetLosses } from './queries-asset-losses'
import { listAssetDisposals } from './queries-asset-disposals'
import { listVerificationRounds } from './queries-verification'
import { listClearances } from './queries-clearances'

export interface ReportFilters {
  q?: string
  branch?: string
  department?: string
  location?: string
  category?: string
  status?: string
  from?: string
  to?: string
  user?: string
  method?: string
  vendor?: string
  asset?: string
  item?: string
  round?: string
  age?: string
}

export interface ReportResult {
  columns: ReportColumn[]
  rows: Record<string, unknown>[]
  summary?: { label: string; value: string }[]
}

export interface TaskItem {
  id: string
  category: string
  reference: string
  description: string
  ageDays: number
  href: string
  status: string
}

export interface ReportOptions {
  branches: { id: string; name: string }[]
  departments: { id: string; name: string; branchName: string }[]
  locations: { id: string; name: string; branchName: string }[]
  categories: string[]
  users: { id: string; fullName: string }[]
  rounds: { id: string; reference: string }[]
}

function branchScope(ctx: SessionContext, column: string, filters: ReportFilters, params: unknown[]) {
  if (!can(ctx, 'scope.all_branches')) {
    params.push(ctx.user.branchId)
    return `${column} = $${params.length}`
  }
  if (filters.branch) {
    params.push(filters.branch)
    return `${column} = $${params.length}`
  }
  return 'TRUE'
}

/** Department heads only see assets in their department; wider roles are branch-scoped. */
function assetScope(ctx: SessionContext, alias: string, filters: ReportFilters, params: unknown[]) {
  if (!can(ctx, 'scope.all_branches') && ctx.user.roleId === 'department_head' && ctx.user.departmentId) {
    params.push(ctx.user.departmentId)
    return `${alias}.department_id = $${params.length}`
  }
  return branchScope(ctx, `${alias}.branch_id`, filters, params)
}

function eq(clauses: string[], params: unknown[], column: string, value: string | undefined) {
  if (!value) return
  params.push(value)
  clauses.push(`${column} = $${params.length}`)
}

function like(clauses: string[], params: unknown[], columns: string[], value: string | undefined) {
  if (!value) return
  params.push(`%${value}%`)
  const n = params.length
  clauses.push(`(${columns.map((column) => `${column} LIKE $${n}`).join(' OR ')})`)
}

function dateFrom(clauses: string[], params: unknown[], column: string, value: string | undefined) {
  if (!value) return
  params.push(value)
  clauses.push(`DATE(${column}) >= $${params.length}`)
}

function dateTo(clauses: string[], params: unknown[], column: string, value: string | undefined) {
  if (!value) return
  params.push(value)
  clauses.push(`DATE(${column}) <= $${params.length}`)
}

function ageAtLeast(clauses: string[], params: unknown[], age: string | undefined) {
  const days = Number.parseInt(age ?? '', 10)
  if (!Number.isFinite(days) || days <= 0) return
  params.push(days)
  clauses.push(`DATEDIFF(CURDATE(), DATE(r.submitted_at)) >= $${params.length}`)
}

function daysSince(iso: string | null | undefined) {
  if (!iso) return 0
  return Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86_400_000))
}

const STATUS_LABELS: Record<string, string> = {
  pending_first: 'Awaiting level 1',
  pending_second: 'Awaiting level 2',
  approved: 'Approved',
  partially_issued: 'Partially issued',
  issued: 'Issued',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
  pending: 'Pending',
  pending_authority: 'Awaiting authority',
  pending_receiving_approval: 'Awaiting receiving approval',
  completed: 'Completed',
  requested: 'Requested',
  in_repair: 'In repair',
  repaired: 'Repaired',
  returned: 'Returned',
  unrepairable: 'Unrepairable',
  reported: 'Reported',
  investigating: 'Investigating',
  recovered: 'Recovered',
  written_off: 'Written off',
  counting: 'Counting',
  reconciled: 'Reconciled',
  locked: 'Locked',
  open: 'Open',
  items_outstanding: 'Items outstanding',
  cleared: 'Cleared',
  not_cleared: 'Not cleared',
  matched: 'Matched',
  variance: 'Variance',
  not_found: 'Not found',
  wrong_location: 'Wrong location',
  disposed: 'Disposed',
  reported_missing: 'Reported missing',
  written_off_lost: 'Written off (lost)',
  assigned: 'Assigned',
  in_stock: 'In stock',
  under_maintenance: 'Under maintenance',
  transfer_pending: 'Transfer pending',
  active: 'Active',
  inactive: 'Inactive',
  locked_account: 'Locked account',
}

const label = (value: unknown) => {
  const key = String(value ?? '')
  return STATUS_LABELS[key] ?? key.replaceAll('_', ' ')
}

export async function runReport(
  ctx: SessionContext,
  slug: string,
  filters: ReportFilters,
): Promise<ReportResult> {
  switch (slug) {
    case 'stock-balance': {
      const params: unknown[] = []
      const clauses = [branchScope(ctx, 'l.branch_id', filters, params)]
      eq(clauses, params, 'i.category', filters.category)
      eq(clauses, params, 'l.id', filters.location)
      eq(clauses, params, 'i.status', filters.status)
      like(clauses, params, ['i.item_code', 'i.name', 'i.category'], filters.q)
      const rows = await sql<Record<string, unknown>>(
        `SELECT i.item_code AS \`itemCode\`, i.name AS \`itemName\`, i.category,
                i.unit_of_measurement AS \`unit\`, b.name AS \`branchName\`, l.name AS \`locationName\`,
                s.on_hand_quantity AS \`onHand\`, s.reserved_quantity AS \`reserved\`,
                (s.on_hand_quantity - s.reserved_quantity) AS \`available\`,
                CASE
                  WHEN s.on_hand_quantity <= 0 THEN 'out_of_stock'
                  WHEN (s.on_hand_quantity - s.reserved_quantity) <= i.reorder_point THEN 'low'
                  ELSE 'healthy'
                END AS \`level\`
         FROM stock_balances s
         JOIN items i ON i.id = s.item_id
         JOIN locations l ON l.id = s.location_id
         JOIN branches b ON b.id = l.branch_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY i.name, l.name`,
        params,
      )
      return {
        columns: [
          { key: 'itemCode', label: 'Item code' },
          { key: 'itemName', label: 'Item' },
          { key: 'category', label: 'Category' },
          { key: 'branchName', label: 'Branch' },
          { key: 'locationName', label: 'Location' },
          { key: 'onHand', label: 'On hand', type: 'number', align: 'right' },
          { key: 'reserved', label: 'Reserved', type: 'number', align: 'right' },
          { key: 'available', label: 'Available', type: 'number', align: 'right' },
          { key: 'unit', label: 'Unit' },
          { key: 'level', label: 'Level' },
        ],
        rows: rows.map((row) => ({
          ...row,
          level: row.level === 'out_of_stock' ? 'Out of stock' : row.level === 'low' ? 'Low' : 'Healthy',
        })),
        summary: [
          { label: 'Stock lines', value: String(rows.length) },
          {
            label: 'Lines low or out',
            value: String(rows.filter((row) => row.level !== 'healthy').length),
          },
        ],
      }
    }

    case 'stock-by-branch': {
      const params: unknown[] = []
      const clauses = [branchScope(ctx, 'b.id', filters, params)]
      eq(clauses, params, 'i.category', filters.category)
      like(clauses, params, ['i.item_code', 'i.name', 'i.category'], filters.q)
      const rows = await sql<Record<string, unknown>>(
        `SELECT b.name AS \`branchName\`, i.item_code AS \`itemCode\`, i.name AS \`itemName\`,
                i.category, i.unit_of_measurement AS \`unit\`,
                SUM(s.on_hand_quantity) AS \`onHand\`, SUM(s.reserved_quantity) AS \`reserved\`,
                SUM(s.on_hand_quantity - s.reserved_quantity) AS \`available\`
         FROM stock_balances s
         JOIN items i ON i.id = s.item_id
         JOIN locations l ON l.id = s.location_id
         JOIN branches b ON b.id = l.branch_id
         WHERE ${clauses.join(' AND ')}
         GROUP BY b.id, b.name, i.id, i.item_code, i.name, i.category, i.unit_of_measurement
         ORDER BY b.name, i.name`,
        params,
      )
      return {
        columns: [
          { key: 'branchName', label: 'Branch' },
          { key: 'itemCode', label: 'Item code' },
          { key: 'itemName', label: 'Item' },
          { key: 'category', label: 'Category' },
          { key: 'onHand', label: 'On hand', type: 'number', align: 'right' },
          { key: 'reserved', label: 'Reserved', type: 'number', align: 'right' },
          { key: 'available', label: 'Available', type: 'number', align: 'right' },
          { key: 'unit', label: 'Unit' },
        ],
        rows,
        summary: [{ label: 'Branch/item lines', value: String(rows.length) }],
      }
    }

    case 'receipts': {
      const params: unknown[] = []
      const clauses = ["tx.transaction_type = 'RECEIPT'", branchScope(ctx, 'l.branch_id', filters, params)]
      eq(clauses, params, 'i.category', filters.category)
      eq(clauses, params, 'l.id', filters.location)
      dateFrom(clauses, params, 'tx.performed_at', filters.from)
      dateTo(clauses, params, 'tx.performed_at', filters.to)
      like(clauses, params, ['i.item_code', 'i.name', 'tx.reference', 'grv.grv_number'], filters.q)
      const rows = await sql<Record<string, unknown>>(
        `SELECT tx.performed_at AS \`occurredAt\`, tx.reference, grv.grv_number AS \`grvNumber\`,
                i.item_code AS \`itemCode\`, i.name AS \`itemName\`, i.category,
                b.name AS \`branchName\`, l.name AS \`locationName\`, tx.quantity,
                u.full_name AS \`performedByName\`, tx.note
         FROM stock_transactions tx
         JOIN items i ON i.id = tx.item_id
         JOIN locations l ON l.id = tx.location_id
         JOIN branches b ON b.id = l.branch_id
         JOIN users u ON u.id = tx.performed_by
         LEFT JOIN goods_receiving_vouchers grv ON grv.id = tx.grv_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY tx.performed_at DESC`,
        params,
      )
      return {
        columns: [
          { key: 'occurredAt', label: 'Received', type: 'datetime' },
          { key: 'reference', label: 'Reference' },
          { key: 'grvNumber', label: 'GRV' },
          { key: 'itemCode', label: 'Item code' },
          { key: 'itemName', label: 'Item' },
          { key: 'category', label: 'Category' },
          { key: 'branchName', label: 'Branch' },
          { key: 'locationName', label: 'Location' },
          { key: 'quantity', label: 'Quantity', type: 'number', align: 'right' },
          { key: 'performedByName', label: 'Received by' },
          { key: 'note', label: 'Note' },
        ],
        rows,
        summary: [{ label: 'Receipts', value: String(rows.length) }],
      }
    }

    case 'issues': {
      const issuedParams: unknown[] = []
      const issuedClauses = [
        "tx.transaction_type = 'REQUEST_ISSUE'",
        branchScope(ctx, 'l.branch_id', filters, issuedParams),
      ]
      eq(issuedClauses, issuedParams, 'r.department_id', filters.department)
      eq(issuedClauses, issuedParams, 'l.id', filters.location)
      eq(issuedClauses, issuedParams, 'i.category', filters.category)
      eq(issuedClauses, issuedParams, 'r.status', filters.status)
      dateFrom(issuedClauses, issuedParams, 'tx.performed_at', filters.from)
      dateTo(issuedClauses, issuedParams, 'tx.performed_at', filters.to)
      like(issuedClauses, issuedParams, ['i.item_code', 'i.name', 'r.reference', 'tx.reference'], filters.q)
      const issued = await sql<Record<string, unknown>>(
        `SELECT tx.performed_at AS \`occurredAt\`, 'Issued' AS \`movement\`, tx.reference,
                r.reference AS \`requestReference\`, COALESCE(r.status, 'direct') AS \`requestStatus\`,
                i.item_code AS \`itemCode\`, i.name AS \`itemName\`, i.category,
                d.name AS \`departmentName\`, b.name AS \`branchName\`, l.name AS \`locationName\`,
                tx.quantity, u.full_name AS \`performedByName\`, tx.note
         FROM stock_transactions tx
         JOIN items i ON i.id = tx.item_id
         JOIN locations l ON l.id = tx.location_id
         JOIN branches b ON b.id = l.branch_id
         JOIN users u ON u.id = tx.performed_by
         LEFT JOIN item_requests r ON r.id = tx.related_request_id
         LEFT JOIN departments d ON d.id = r.department_id
         WHERE ${issuedClauses.join(' AND ')}`,
        issuedParams,
      )

      const outstandingParams: unknown[] = []
      const outstandingClauses = [
        "r.status IN ('approved', 'partially_issued')",
        '(l.quantity - l.issued_quantity - l.cancelled_quantity) > 0',
        'l.requires_stock = 1',
        'l.item_id IS NOT NULL',
        branchScope(ctx, 'b.id', filters, outstandingParams),
      ]
      eq(outstandingClauses, outstandingParams, 'r.department_id', filters.department)
      eq(outstandingClauses, outstandingParams, 'r.delivery_location_id', filters.location)
      eq(outstandingClauses, outstandingParams, 'i.category', filters.category)
      eq(outstandingClauses, outstandingParams, 'r.status', filters.status)
      dateFrom(outstandingClauses, outstandingParams, 'r.submitted_at', filters.from)
      dateTo(outstandingClauses, outstandingParams, 'r.submitted_at', filters.to)
      like(outstandingClauses, outstandingParams, ['i.item_code', 'i.name', 'r.reference'], filters.q)
      const outstanding = await sql<Record<string, unknown>>(
        `SELECT r.submitted_at AS \`occurredAt\`, 'Outstanding' AS \`movement\`, NULL AS \`reference\`,
                r.reference AS \`requestReference\`, r.status AS \`requestStatus\`,
                i.item_code AS \`itemCode\`, i.name AS \`itemName\`, i.category,
                d.name AS \`departmentName\`, b.name AS \`branchName\`, dl.name AS \`locationName\`,
                (l.quantity - l.issued_quantity - l.cancelled_quantity) AS \`quantity\`,
                NULL AS \`performedByName\`, 'Outstanding balance on the request.' AS \`note\`
         FROM item_requests r
         JOIN item_request_lines l ON l.request_id = r.id
         JOIN items i ON i.id = l.item_id
         JOIN branches b ON b.id = r.branch_id
         LEFT JOIN departments d ON d.id = r.department_id
         LEFT JOIN locations dl ON dl.id = r.delivery_location_id
         WHERE ${outstandingClauses.join(' AND ')}`,
        outstandingParams,
      )

      const rows = [...issued, ...outstanding].sort((a, b) =>
        String(b.occurredAt ?? '').localeCompare(String(a.occurredAt ?? '')),
      )
      return {
        columns: [
          { key: 'occurredAt', label: 'Date', type: 'datetime' },
          { key: 'movement', label: 'Movement' },
          { key: 'reference', label: 'Issue ref.' },
          { key: 'requestReference', label: 'Request' },
          { key: 'requestStatus', label: 'Request status' },
          { key: 'itemCode', label: 'Item code' },
          { key: 'itemName', label: 'Item' },
          { key: 'category', label: 'Category' },
          { key: 'departmentName', label: 'Department' },
          { key: 'branchName', label: 'Branch' },
          { key: 'locationName', label: 'Location' },
          { key: 'quantity', label: 'Quantity', type: 'number', align: 'right' },
          { key: 'performedByName', label: 'Issued by' },
          { key: 'note', label: 'Note' },
        ],
        rows: rows.map((row) => ({
          ...row,
          requestStatus: row.requestStatus === 'direct' ? 'Direct issue' : label(row.requestStatus),
        })),
        summary: [
          { label: 'Issued movements', value: String(issued.length) },
          { label: 'Outstanding lines', value: String(outstanding.length) },
        ],
      }
    }

    case 'request-status': {
      const params: unknown[] = []
      const clauses = [branchScope(ctx, 'r.branch_id', filters, params)]
      eq(clauses, params, 'r.department_id', filters.department)
      eq(clauses, params, 'r.status', filters.status)
      dateFrom(clauses, params, 'r.submitted_at', filters.from)
      dateTo(clauses, params, 'r.submitted_at', filters.to)
      like(clauses, params, ['r.reference', 'requester.full_name', 'r.justification'], filters.q)
      const rows = await sql<Record<string, unknown>>(
        `SELECT r.reference, requester.full_name AS \`requesterName\`, d.name AS \`departmentName\`,
                b.name AS \`branchName\`, r.status, r.urgency,
                r.required_approval_levels AS \`requiredApprovalLevels\`,
                r.total_estimated_cost AS \`totalEstimatedCost\`, r.needed_by AS \`neededBy\`,
                r.submitted_at AS \`submittedAt\`,
                (SELECT count(*) FROM item_request_lines l WHERE l.request_id = r.id) AS \`lineCount\`
         FROM item_requests r
         JOIN users requester ON requester.id = r.requester_id
         JOIN branches b ON b.id = r.branch_id
         LEFT JOIN departments d ON d.id = r.department_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY r.submitted_at DESC`,
        params,
      )
      const pendingCount = rows.filter((row) =>
        ['pending_first', 'pending_second'].includes(String(row.status)),
      ).length
      return {
        columns: [
          { key: 'reference', label: 'Request' },
          { key: 'requesterName', label: 'Requester' },
          { key: 'departmentName', label: 'Department' },
          { key: 'branchName', label: 'Branch' },
          { key: 'status', label: 'Status' },
          { key: 'urgency', label: 'Urgency' },
          { key: 'requiredApprovalLevels', label: 'Levels', type: 'number', align: 'right' },
          { key: 'lineCount', label: 'Lines', type: 'number', align: 'right' },
          { key: 'totalEstimatedCost', label: 'Estimated cost', type: 'currency', align: 'right' },
          { key: 'neededBy', label: 'Needed by', type: 'date' },
          { key: 'submittedAt', label: 'Submitted', type: 'datetime' },
        ],
        rows: rows.map((row) => ({ ...row, status: label(row.status) })),
        summary: [
          { label: 'Requests', value: String(rows.length) },
          { label: 'Pending', value: String(pendingCount) },
        ],
      }
    }

    case 'request-aging': {
      const params: unknown[] = []
      const clauses = ["r.status IN ('pending_first', 'pending_second')", branchScope(ctx, 'r.branch_id', filters, params)]
      eq(clauses, params, 'r.department_id', filters.department)
      if (filters.status) eq(clauses, params, 'r.status', filters.status)
      ageAtLeast(clauses, params, filters.age)
      like(clauses, params, ['r.reference', 'requester.full_name', 'r.justification'], filters.q)
      const rows = await sql<Record<string, unknown>>(
        `SELECT r.reference, requester.full_name AS \`requesterName\`, d.name AS \`departmentName\`,
                b.name AS \`branchName\`, r.status,
                CASE WHEN r.status = 'pending_first' THEN 'Level 1' ELSE 'Level 2' END AS \`stage\`,
                DATEDIFF(CURDATE(), DATE(r.submitted_at)) AS \`ageDays\`,
                r.total_estimated_cost AS \`totalEstimatedCost\`, r.submitted_at AS \`submittedAt\`
         FROM item_requests r
         JOIN users requester ON requester.id = r.requester_id
         JOIN branches b ON b.id = r.branch_id
         LEFT JOIN departments d ON d.id = r.department_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY \`ageDays\` DESC, r.submitted_at ASC`,
        params,
      )
      return {
        columns: [
          { key: 'reference', label: 'Request' },
          { key: 'requesterName', label: 'Requester' },
          { key: 'departmentName', label: 'Department' },
          { key: 'branchName', label: 'Branch' },
          { key: 'status', label: 'Status' },
          { key: 'stage', label: 'Pending at' },
          { key: 'ageDays', label: 'Age (days)', type: 'number', align: 'right' },
          { key: 'totalEstimatedCost', label: 'Estimated cost', type: 'currency', align: 'right' },
          { key: 'submittedAt', label: 'Submitted', type: 'datetime' },
        ],
        rows: rows.map((row) => ({ ...row, status: label(row.status) })),
        summary: [{ label: 'Requests waiting', value: String(rows.length) }],
      }
    }

    case 'transfers': {
      const params: unknown[] = []
      const clauses = [assetScope(ctx, 'a', filters, params)]
      eq(clauses, params, 't.status', filters.status)
      if (filters.department) {
        params.push(filters.department)
        const n = params.length
        clauses.push(`(t.from_department_id = $${n} OR t.to_department_id = $${n})`)
      }
      dateFrom(clauses, params, 't.initiated_at', filters.from)
      dateTo(clauses, params, 't.initiated_at', filters.to)
      like(clauses, params, ['t.reference', 'a.asset_code', 'a.name', 't.to_name', 't.from_name'], filters.q)
      const rows = await sql<Record<string, unknown>>(
        `SELECT t.reference, a.asset_code AS \`assetCode\`, a.name AS \`assetName\`,
                t.from_name AS \`fromName\`, fd.name AS \`fromDepartmentName\`,
                t.to_name AS \`toName\`, td.name AS \`toDepartmentName\`,
                b.name AS \`branchName\`, t.status, t.initiated_at AS \`initiatedAt\`,
                t.receiving_approved_at AS \`approvedAt\`, t.received_at AS \`receivedAt\`,
                t.acknowledgement_reference AS \`acknowledgementReference\`
         FROM asset_transfers t
         JOIN fixed_assets a ON a.id = t.asset_id
         JOIN branches b ON b.id = a.branch_id
         LEFT JOIN departments fd ON fd.id = t.from_department_id
         LEFT JOIN departments td ON td.id = t.to_department_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY t.initiated_at DESC`,
        params,
      )
      const openCount = rows.filter((row) =>
        ['pending_receiving_approval', 'approved'].includes(String(row.status)),
      ).length
      return {
        columns: [
          { key: 'reference', label: 'Transfer' },
          { key: 'assetCode', label: 'Asset ID' },
          { key: 'assetName', label: 'Asset' },
          { key: 'fromName', label: 'From' },
          { key: 'fromDepartmentName', label: 'From department' },
          { key: 'toName', label: 'To' },
          { key: 'toDepartmentName', label: 'To department' },
          { key: 'branchName', label: 'Branch' },
          { key: 'status', label: 'Status' },
          { key: 'initiatedAt', label: 'Raised', type: 'datetime' },
          { key: 'approvedAt', label: 'Approved', type: 'datetime' },
          { key: 'receivedAt', label: 'Received', type: 'datetime' },
          { key: 'acknowledgementReference', label: 'Acknowledgement' },
        ],
        rows: rows.map((row) => ({ ...row, status: label(row.status) })),
        summary: [
          { label: 'Transfers', value: String(rows.length) },
          { label: 'Open', value: String(openCount) },
        ],
      }
    }

    case 'low-stock': {
      const params: unknown[] = []
      const clauses = [
        'i.status = \'active\'',
        '(s.on_hand_quantity - s.reserved_quantity) <= i.reorder_point',
        branchScope(ctx, 'l.branch_id', filters, params),
      ]
      eq(clauses, params, 'i.category', filters.category)
      eq(clauses, params, 'l.id', filters.location)
      like(clauses, params, ['i.item_code', 'i.name', 'i.category'], filters.q)
      const rows = await sql<Record<string, unknown>>(
        `SELECT i.item_code AS \`itemCode\`, i.name AS \`itemName\`, i.category,
                b.name AS \`branchName\`, l.name AS \`locationName\`,
                s.on_hand_quantity AS \`onHand\`, s.reserved_quantity AS \`reserved\`,
                (s.on_hand_quantity - s.reserved_quantity) AS \`available\`,
                i.minimum_stock_level AS \`minimum\`, i.reorder_point AS \`reorderPoint\`,
                CASE
                  WHEN (s.on_hand_quantity - s.reserved_quantity) <= 0 THEN 'out_of_stock'
                  ELSE 'low'
                END AS \`level\`
         FROM stock_balances s
         JOIN items i ON i.id = s.item_id
         JOIN locations l ON l.id = s.location_id
         JOIN branches b ON b.id = l.branch_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY \`available\` ASC, i.name`,
        params,
      )
      return {
        columns: [
          { key: 'itemCode', label: 'Item code' },
          { key: 'itemName', label: 'Item' },
          { key: 'category', label: 'Category' },
          { key: 'branchName', label: 'Branch' },
          { key: 'locationName', label: 'Location' },
          { key: 'onHand', label: 'On hand', type: 'number', align: 'right' },
          { key: 'reserved', label: 'Reserved', type: 'number', align: 'right' },
          { key: 'available', label: 'Available', type: 'number', align: 'right' },
          { key: 'minimum', label: 'Minimum', type: 'number', align: 'right' },
          { key: 'reorderPoint', label: 'Reorder point', type: 'number', align: 'right' },
          { key: 'level', label: 'Level' },
        ],
        rows: rows.map((row) => ({
          ...row,
          level: row.level === 'out_of_stock' ? 'Out of stock' : 'Low',
        })),
        summary: [
          { label: 'Lines needing attention', value: String(rows.length) },
          { label: 'Out of stock', value: String(rows.filter((row) => row.level === 'out_of_stock').length) },
        ],
      }
    }

    case 'verification': {
      const params: unknown[] = []
      const clauses = [branchScope(ctx, 'COALESCE(a.branch_id, l.branch_id)', filters, params)]
      if (filters.round) {
        params.push(filters.round)
        const n = params.length
        clauses.push(`(vr.id = $${n} OR vr.reference = $${n})`)
      }
      eq(clauses, params, 'vl.location_id', filters.location)
      eq(clauses, params, 'vl.result', filters.status)
      if (filters.category) {
        params.push(filters.category)
        clauses.push(`COALESCE(a.category, i.category) = $${params.length}`)
      }
      like(clauses, params, ['vr.reference', 'a.asset_code', 'a.name', 'i.item_code', 'i.name'], filters.q)
      const rows = await sql<Record<string, unknown>>(
        `SELECT vr.reference AS \`roundReference\`, vr.scope_label AS \`scopeLabel\`,
                COALESCE(a.asset_code, i.item_code) AS \`recordCode\`,
                COALESCE(a.name, i.name) AS \`recordName\`,
                COALESCE(a.category, i.category) AS \`category\`, l.name AS \`locationName\`,
                vl.expected_quantity AS \`expected\`, vl.counted_quantity AS \`counted\`,
                (COALESCE(vl.counted_quantity, 0) - vl.expected_quantity) AS \`variance\`,
                vl.result, vl.notes, u.full_name AS \`countedByName\`, vl.counted_at AS \`countedAt\`
         FROM verification_lines vl
         JOIN verification_rounds vr ON vr.id = vl.round_id
         LEFT JOIN fixed_assets a ON a.id = vl.asset_id
         LEFT JOIN items i ON i.id = vl.item_id
         LEFT JOIN locations l ON l.id = vl.location_id
         LEFT JOIN users u ON u.id = vl.counted_by
         WHERE ${clauses.join(' AND ')}
         ORDER BY vr.period_end DESC, vl.result, COALESCE(a.asset_code, i.item_code)`,
        params,
      )
      return {
        columns: [
          { key: 'roundReference', label: 'Round' },
          { key: 'scopeLabel', label: 'Scope' },
          { key: 'recordCode', label: 'Asset / item code' },
          { key: 'recordName', label: 'Asset / item' },
          { key: 'category', label: 'Category' },
          { key: 'locationName', label: 'Location' },
          { key: 'expected', label: 'Expected', type: 'number', align: 'right' },
          { key: 'counted', label: 'Counted', type: 'number', align: 'right' },
          { key: 'variance', label: 'Variance', type: 'number', align: 'right' },
          { key: 'result', label: 'Result' },
          { key: 'countedByName', label: 'Counted by' },
          { key: 'countedAt', label: 'Counted at', type: 'datetime' },
          { key: 'notes', label: 'Notes' },
        ],
        rows: rows.map((row) => ({ ...row, result: label(row.result) })),
        summary: [
          { label: 'Count lines', value: String(rows.length) },
          { label: 'Variances', value: String(rows.filter((row) => Number(row.variance ?? 0) !== 0).length) },
        ],
      }
    }

    case 'custody': {
      const params: unknown[] = []
      const clauses = ["a.custodian_user_id IS NOT NULL", assetScope(ctx, 'a', filters, params)]
      eq(clauses, params, 'a.department_id', filters.department)
      eq(clauses, params, 'a.location_id', filters.location)
      eq(clauses, params, 'a.category', filters.category)
      eq(clauses, params, 'a.custodian_user_id', filters.user)
      like(clauses, params, ['a.asset_code', 'a.name', 'a.custodian_name', 'u.full_name'], filters.q)
      const rows = await sql<Record<string, unknown>>(
        `SELECT a.asset_code AS \`assetCode\`, a.name, a.category, a.status, a.condition_status AS \`condition\`,
                COALESCE(u.full_name, a.custodian_name) AS \`custodianName\`,
                (SELECT e.to_employee_number FROM asset_events e
                  WHERE e.asset_id = a.id AND e.to_employee_number IS NOT NULL
                  ORDER BY e.performed_at DESC LIMIT 1) AS \`employeeNumber\`,
                d.name AS \`departmentName\`, b.name AS \`branchName\`, l.name AS \`locationName\`,
                a.acquisition_date AS \`acquisitionDate\`, a.acquisition_cost AS \`acquisitionCost\`
         FROM fixed_assets a
         JOIN branches b ON b.id = a.branch_id
         LEFT JOIN users u ON u.id = a.custodian_user_id
         LEFT JOIN departments d ON d.id = a.department_id
         LEFT JOIN locations l ON l.id = a.location_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY COALESCE(u.full_name, a.custodian_name), a.asset_code`,
        params,
      )
      return {
        columns: [
          { key: 'assetCode', label: 'Asset ID' },
          { key: 'name', label: 'Asset' },
          { key: 'category', label: 'Category' },
          { key: 'custodianName', label: 'Custodian' },
          { key: 'employeeNumber', label: 'Employee no.' },
          { key: 'departmentName', label: 'Department' },
          { key: 'branchName', label: 'Branch' },
          { key: 'locationName', label: 'Location' },
          { key: 'status', label: 'Status' },
          { key: 'condition', label: 'Condition' },
          { key: 'acquisitionDate', label: 'Acquired', type: 'date' },
          { key: 'acquisitionCost', label: 'Cost', type: 'currency', align: 'right' },
        ],
        rows: rows.map((row) => ({ ...row, status: label(row.status) })),
        summary: [{ label: 'Assets in custody', value: String(rows.length) }],
      }
    }

    case 'maintenance': {
      const params: unknown[] = []
      const clauses = [assetScope(ctx, 'a', filters, params)]
      eq(clauses, params, 'm.status', filters.status)
      eq(clauses, params, 'm.vendor', filters.vendor)
      dateFrom(clauses, params, 'm.reported_at', filters.from)
      dateTo(clauses, params, 'm.reported_at', filters.to)
      like(clauses, params, ['m.reference', 'a.asset_code', 'a.name', 'm.vendor', 'm.fault_description'], filters.q)
      const rows = await sql<Record<string, unknown>>(
        `SELECT m.reference, a.asset_code AS \`assetCode\`, a.name AS \`assetName\`, m.route,
                m.vendor, m.status, m.estimated_cost AS \`estimatedCost\`, m.repair_cost AS \`repairCost\`,
                m.reported_at AS \`reportedAt\`, ru.full_name AS \`reportedByName\`,
                m.approved_at AS \`approvedAt\`, m.completed_at AS \`completedAt\`,
                m.final_condition AS \`finalCondition\`, m.notes
         FROM asset_maintenance m
         JOIN fixed_assets a ON a.id = m.asset_id
         JOIN users ru ON ru.id = m.reported_by
         WHERE ${clauses.join(' AND ')}
         ORDER BY m.reported_at DESC`,
        params,
      )
      const totalRepair = rows.reduce((sum, row) => sum + Number(row.repairCost ?? 0), 0)
      const totalEstimated = rows.reduce((sum, row) => sum + Number(row.estimatedCost ?? 0), 0)
      return {
        columns: [
          { key: 'reference', label: 'Repair' },
          { key: 'assetCode', label: 'Asset ID' },
          { key: 'assetName', label: 'Asset' },
          { key: 'route', label: 'Route' },
          { key: 'vendor', label: 'Vendor' },
          { key: 'status', label: 'Status' },
          { key: 'estimatedCost', label: 'Estimated', type: 'currency', align: 'right' },
          { key: 'repairCost', label: 'Actual', type: 'currency', align: 'right' },
          { key: 'reportedAt', label: 'Reported', type: 'datetime' },
          { key: 'reportedByName', label: 'Reported by' },
          { key: 'approvedAt', label: 'Approved', type: 'datetime' },
          { key: 'completedAt', label: 'Completed', type: 'datetime' },
          { key: 'notes', label: 'Notes' },
        ],
        rows: rows.map((row) => ({ ...row, status: label(row.status), route: label(row.route) })),
        summary: [
          { label: 'Repairs', value: String(rows.length) },
          { label: 'Estimated cost', value: `ETB ${totalEstimated.toLocaleString('en-US')}` },
          { label: 'Actual repair cost', value: `ETB ${totalRepair.toLocaleString('en-US')}` },
        ],
      }
    }

    case 'asset-incidents': {
      const params: unknown[] = []
      const clauses = [
        "(a.status IN ('reported_missing', 'written_off_lost', 'disposed') OR a.condition_status IN ('poor', 'damaged'))",
        assetScope(ctx, 'a', filters, params),
      ]
      if (filters.status) eq(clauses, params, 'a.status', filters.status)
      eq(clauses, params, 'a.location_id', filters.location)
      if (filters.method) eq(clauses, params, 'd.method', filters.method)
      dateFrom(clauses, params, 'COALESCE(d.disposed_at, a.updated_at)', filters.from)
      dateTo(clauses, params, 'COALESCE(d.disposed_at, a.updated_at)', filters.to)
      like(clauses, params, ['a.asset_code', 'a.name', 'a.notes'], filters.q)
      const rows = await sql<Record<string, unknown>>(
        `SELECT a.asset_code AS \`assetCode\`, a.name, a.category, a.status,
                a.condition_status AS \`condition\`, b.name AS \`branchName\`, l.name AS \`locationName\`,
                d.reference AS \`disposalReference\`, d.method, d.disposed_at AS \`disposedAt\`,
                d.evidence_reference AS \`evidenceReference\`,
                (SELECT ls.reference FROM asset_losses ls
                  WHERE ls.asset_id = a.id ORDER BY ls.reported_at DESC LIMIT 1) AS \`lossReference\`,
                a.notes
         FROM fixed_assets a
         JOIN branches b ON b.id = a.branch_id
         LEFT JOIN locations l ON l.id = a.location_id
         LEFT JOIN asset_disposals d ON d.id = (
           SELECT d2.id FROM asset_disposals d2
           WHERE d2.asset_id = a.id AND d2.status = 'completed'
           ORDER BY d2.disposed_at DESC LIMIT 1
         )
         WHERE ${clauses.join(' AND ')}
         ORDER BY COALESCE(d.disposed_at, a.updated_at) DESC`,
        params,
      )
      return {
        columns: [
          { key: 'assetCode', label: 'Asset ID' },
          { key: 'name', label: 'Asset' },
          { key: 'category', label: 'Category' },
          { key: 'status', label: 'Asset status' },
          { key: 'condition', label: 'Condition' },
          { key: 'branchName', label: 'Branch' },
          { key: 'locationName', label: 'Location' },
          { key: 'lossReference', label: 'Loss case' },
          { key: 'disposalReference', label: 'Disposal' },
          { key: 'method', label: 'Method' },
          { key: 'disposedAt', label: 'Disposed', type: 'datetime' },
          { key: 'evidenceReference', label: 'Evidence' },
          { key: 'notes', label: 'Notes' },
        ],
        rows: rows.map((row) => ({ ...row, status: label(row.status), condition: label(row.condition), method: label(row.method) })),
        summary: [{ label: 'Assets', value: String(rows.length) }],
      }
    }

    case 'consumption': {
      const params: unknown[] = []
      const clauses = ["tx.transaction_type = 'REQUEST_ISSUE'", branchScope(ctx, 'l.branch_id', filters, params)]
      eq(clauses, params, 'r.department_id', filters.department)
      eq(clauses, params, 'i.category', filters.category)
      dateFrom(clauses, params, 'tx.performed_at', filters.from)
      dateTo(clauses, params, 'tx.performed_at', filters.to)
      like(clauses, params, ['i.item_code', 'i.name', 'd.name'], filters.q)
      const rows = await sql<Record<string, unknown>>(
        `SELECT d.name AS \`departmentName\`, b.name AS \`branchName\`, i.item_code AS \`itemCode\`,
                i.name AS \`itemName\`, i.category, i.unit_of_measurement AS \`unit\`,
                SUM(tx.quantity) AS \`quantity\`, SUM(tx.quantity * i.unit_cost) AS \`value\`
         FROM stock_transactions tx
         JOIN items i ON i.id = tx.item_id
         JOIN locations l ON l.id = tx.location_id
         JOIN branches b ON b.id = l.branch_id
         JOIN item_requests r ON r.id = tx.related_request_id
         LEFT JOIN departments d ON d.id = r.department_id
         WHERE ${clauses.join(' AND ')}
         GROUP BY d.id, d.name, b.id, b.name, i.id, i.item_code, i.name, i.category, i.unit_of_measurement
         ORDER BY \`value\` DESC, i.name`,
        params,
      )
      const total = rows.reduce((sum, row) => sum + Number(row.value ?? 0), 0)
      return {
        columns: [
          { key: 'departmentName', label: 'Department' },
          { key: 'branchName', label: 'Branch' },
          { key: 'itemCode', label: 'Item code' },
          { key: 'itemName', label: 'Item' },
          { key: 'category', label: 'Category' },
          { key: 'quantity', label: 'Quantity', type: 'number', align: 'right' },
          { key: 'unit', label: 'Unit' },
          { key: 'value', label: 'Value', type: 'currency', align: 'right' },
        ],
        rows,
        summary: [
          { label: 'Department/item lines', value: String(rows.length) },
          { label: 'Total consumption', value: `ETB ${total.toLocaleString('en-US')}` },
        ],
      }
    }

    case 'audit-activity': {
      const params: unknown[] = []
      const clauses = ['TRUE']
      if (filters.user) {
        params.push(filters.user)
        clauses.push(`(a.user_id = $${params.length} OR a.username = $${params.length})`)
      }
      eq(clauses, params, 'a.action', filters.status)
      dateFrom(clauses, params, 'a.timestamp', filters.from)
      dateTo(clauses, params, 'a.timestamp', filters.to)
      like(clauses, params, ['a.username', 'a.action', 'a.entity_type', 'a.entity_id'], filters.q)
      const rows = await sql<Record<string, unknown>>(
        `SELECT a.timestamp, a.username, a.action, a.entity_type AS \`entityType\`,
                a.entity_id AS \`entityId\`, a.ip_address AS \`ipAddress\`
         FROM audit_logs a
         WHERE ${clauses.join(' AND ')}
         ORDER BY a.timestamp DESC
         LIMIT 1000`,
        params,
      )
      return {
        columns: [
          { key: 'timestamp', label: 'Timestamp', type: 'datetime' },
          { key: 'username', label: 'User' },
          { key: 'action', label: 'Action' },
          { key: 'entityType', label: 'Record type' },
          { key: 'entityId', label: 'Record' },
          { key: 'ipAddress', label: 'IP address' },
        ],
        rows,
        summary: [{ label: 'Audit entries', value: String(rows.length) }],
      }
    }

    case 'department-inventory': {
      const params: unknown[] = []
      const clauses = [assetScope(ctx, 'a', filters, params)]
      eq(clauses, params, 'a.department_id', filters.department)
      const rows = await sql<Record<string, unknown>>(
        `SELECT b.name AS \`branchName\`, COALESCE(d.name, 'Unassigned') AS \`departmentName\`,
                COUNT(*) AS \`assetCount\`, SUM(a.acquisition_cost) AS \`totalValue\`,
                SUM(CASE WHEN a.status = 'assigned' THEN 1 ELSE 0 END) AS \`assignedCount\`,
                SUM(CASE WHEN a.status = 'in_stock' THEN 1 ELSE 0 END) AS \`inStockCount\`
         FROM fixed_assets a
         JOIN branches b ON b.id = a.branch_id
         LEFT JOIN departments d ON d.id = a.department_id
         WHERE ${clauses.join(' AND ')}
         GROUP BY b.id, b.name, d.id, d.name
         ORDER BY b.name, COALESCE(d.name, 'Unassigned')`,
        params,
      )
      const total = rows.reduce((sum, row) => sum + Number(row.totalValue ?? 0), 0)
      return {
        columns: [
          { key: 'branchName', label: 'Branch' },
          { key: 'departmentName', label: 'Department' },
          { key: 'assetCount', label: 'Assets', type: 'number', align: 'right' },
          { key: 'assignedCount', label: 'Assigned', type: 'number', align: 'right' },
          { key: 'inStockCount', label: 'In store', type: 'number', align: 'right' },
          { key: 'totalValue', label: 'Acquisition value', type: 'currency', align: 'right' },
        ],
        rows,
        summary: [
          { label: 'Departments', value: String(rows.length) },
          { label: 'Total acquisition value', value: `ETB ${total.toLocaleString('en-US')}` },
        ],
      }
    }

    case 'asset-lifecycle': {
      const params: unknown[] = []
      const clauses = [
        "e.event_type IN ('registered','assigned','returned','transfer_requested','transfer_approved','transfer_rejected','transfer_completed','department_transfer','loss_reported','loss_investigation','disposal_requested','disposal_approved','disposal_completed','maintenance_requested','maintenance_reviewed','maintenance_returned','maintenance_unrepairable')",
        assetScope(ctx, 'a', filters, params),
      ]
      eq(clauses, params, 'e.event_type', filters.status)
      if (filters.department) {
        params.push(filters.department)
        const n = params.length
        clauses.push(`(e.department_id = $${n} OR a.department_id = $${n})`)
      }
      dateFrom(clauses, params, 'e.performed_at', filters.from)
      dateTo(clauses, params, 'e.performed_at', filters.to)
      like(clauses, params, ['a.asset_code', 'a.name', 'e.details', 'e.to_name', 'e.from_name'], filters.q)
      const rows = await sql<Record<string, unknown>>(
        `SELECT e.performed_at AS \`performedAt\`, e.event_type AS \`eventType\`,
                a.asset_code AS \`assetCode\`, a.name AS \`assetName\`,
                e.from_name AS \`fromName\`, e.to_name AS \`toName\`,
                d.name AS \`departmentName\`, e.acknowledgement_reference AS \`acknowledgementReference\`,
                e.details, u.full_name AS \`performedByName\`
         FROM asset_events e
         JOIN fixed_assets a ON a.id = e.asset_id
         JOIN users u ON u.id = e.performed_by
         LEFT JOIN departments d ON d.id = e.department_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY e.performed_at DESC, e.id DESC`,
        params,
      )
      return {
        columns: [
          { key: 'performedAt', label: 'Date', type: 'datetime' },
          { key: 'eventType', label: 'Event' },
          { key: 'assetCode', label: 'Asset ID' },
          { key: 'assetName', label: 'Asset' },
          { key: 'fromName', label: 'From' },
          { key: 'toName', label: 'To' },
          { key: 'departmentName', label: 'Department' },
          { key: 'acknowledgementReference', label: 'Acknowledgement' },
          { key: 'details', label: 'Details' },
          { key: 'performedByName', label: 'Recorded by' },
        ],
        rows: rows.map((row) => ({ ...row, eventType: label(row.eventType) })),
        summary: [{ label: 'Custody events', value: String(rows.length) }],
      }
    }

    case 'movement-history': {
      const columns: ReportColumn[] = [
        { key: 'occurredAt', label: 'Date', type: 'datetime' },
        { key: 'source', label: 'Source' },
        { key: 'event', label: 'Movement' },
        { key: 'recordCode', label: 'Asset / item code' },
        { key: 'recordName', label: 'Asset / item' },
        { key: 'fromName', label: 'From' },
        { key: 'toName', label: 'To' },
        { key: 'locationName', label: 'Location' },
        { key: 'quantity', label: 'Quantity', type: 'number', align: 'right' },
        { key: 'details', label: 'Details' },
        { key: 'performedByName', label: 'Recorded by' },
      ]
      const rows: Record<string, unknown>[] = []
      if (!filters.asset && !filters.item) {
        return { columns, rows, summary: [{ label: 'Select a record', value: 'Enter an asset or item code' }] }
      }
      if (filters.asset) {
        const params: unknown[] = [filters.asset]
        const clauses = ['(a.asset_code = $1 OR a.id = $1)']
        if (!can(ctx, 'scope.all_branches')) {
          params.push(ctx.user.branchId)
          clauses.push(`a.branch_id = $${params.length}`)
        } else if (filters.branch) {
          params.push(filters.branch)
          clauses.push(`a.branch_id = $${params.length}`)
        }
        const assetRows = await sql<Record<string, unknown>>(
          `SELECT e.performed_at AS \`occurredAt\`, 'Asset custody' AS \`source\`,
                  e.event_type AS \`event\`, a.asset_code AS \`recordCode\`, a.name AS \`recordName\`,
                  e.from_name AS \`fromName\`, e.to_name AS \`toName\`, l.name AS \`locationName\`,
                  NULL AS \`quantity\`, e.details, u.full_name AS \`performedByName\`
           FROM asset_events e
           JOIN fixed_assets a ON a.id = e.asset_id
           JOIN users u ON u.id = e.performed_by
           LEFT JOIN locations l ON l.id = e.location_id
           WHERE ${clauses.join(' AND ')}`,
          params,
        )
        rows.push(...assetRows)
      }
      if (filters.item) {
        const params: unknown[] = []
        // The item reference is always the first parameter for this query.
        params.push(filters.item)
        const clauses = [`(i.item_code = $1 OR i.id = $1)`]
        if (!can(ctx, 'scope.all_branches')) {
          params.push(ctx.user.branchId)
          clauses.push(`l.branch_id = $${params.length}`)
        } else if (filters.branch) {
          params.push(filters.branch)
          clauses.push(`l.branch_id = $${params.length}`)
        }
        const itemRows = await sql<Record<string, unknown>>(
          `SELECT tx.performed_at AS \`occurredAt\`, 'Stock ledger' AS \`source\`,
                  tx.transaction_type AS \`event\`, i.item_code AS \`recordCode\`, i.name AS \`recordName\`,
                  NULL AS \`fromName\`, NULL AS \`toName\`, l.name AS \`locationName\`,
                  tx.quantity, tx.note AS \`details\`, u.full_name AS \`performedByName\`
           FROM stock_transactions tx
           JOIN items i ON i.id = tx.item_id
           JOIN locations l ON l.id = tx.location_id
           JOIN users u ON u.id = tx.performed_by
           WHERE ${clauses.join(' AND ')}`,
          params,
        )
        rows.push(...itemRows)
      }
      rows.sort((a, b) => String(b.occurredAt ?? '').localeCompare(String(a.occurredAt ?? '')))
      return { columns, rows, summary: [{ label: 'Movements', value: String(rows.length) }] }
    }

    case 'clearance-outstanding': {
      const params: unknown[] = []
      const clauses = [
        "ci.status = 'outstanding'",
        "c.status NOT IN ('completed', 'not_cleared')",
        branchScope(ctx, 'd.branch_id', filters, params),
      ]
      eq(clauses, params, 'c.department_id', filters.department)
      eq(clauses, params, 'c.employee_user_id', filters.user)
      const days = Number.parseInt(filters.age ?? '', 10)
      if (Number.isFinite(days) && days > 0) {
        params.push(days)
        clauses.push(`DATEDIFF(CURDATE(), DATE(c.initiated_at)) >= $${params.length}`)
      }
      like(clauses, params, ['c.reference', 'c.employee_name', 'c.employee_number', 'a.asset_code', 'i.item_code'], filters.q)
      const rows = await sql<Record<string, unknown>>(
        `SELECT c.reference, c.kind, c.employee_name AS \`employeeName\`,
                c.employee_number AS \`employeeNumber\`, d.name AS \`departmentName\`,
                COALESCE(a.asset_code, i.item_code) AS \`recordCode\`,
                COALESCE(a.name, i.name) AS \`recordName\`,
                ci.expected_quantity AS \`expected\`, ci.returned_quantity AS \`returned\`,
                DATEDIFF(CURDATE(), DATE(c.initiated_at)) AS \`ageDays\`,
                ci.notes
         FROM clearance_items ci
         JOIN clearances c ON c.id = ci.clearance_id
         JOIN departments d ON d.id = c.department_id
         LEFT JOIN fixed_assets a ON a.id = ci.asset_id
         LEFT JOIN items i ON i.id = ci.item_id
         WHERE ${clauses.join(' AND ')}
         ORDER BY \`ageDays\` DESC, c.employee_name`,
        params,
      )
      return {
        columns: [
          { key: 'reference', label: 'Clearance' },
          { key: 'kind', label: 'Type' },
          { key: 'employeeName', label: 'Employee' },
          { key: 'employeeNumber', label: 'Employee no.' },
          { key: 'departmentName', label: 'Department' },
          { key: 'recordCode', label: 'Asset / item code' },
          { key: 'recordName', label: 'Asset / item' },
          { key: 'expected', label: 'Expected', type: 'number', align: 'right' },
          { key: 'returned', label: 'Returned', type: 'number', align: 'right' },
          { key: 'ageDays', label: 'Age (days)', type: 'number', align: 'right' },
          { key: 'notes', label: 'Notes' },
        ],
        rows: rows.map((row) => ({ ...row, kind: label(row.kind) })),
        summary: [{ label: 'Outstanding items', value: String(rows.length) }],
      }
    }

    case 'my-tasks': {
      const tasks = await myTasks(ctx)
      const filtered = filters.status ? tasks.filter((task) => task.status === filters.status) : tasks
      return {
        columns: [
          { key: 'category', label: 'Category' },
          { key: 'status', label: 'Status' },
          { key: 'reference', label: 'Reference' },
          { key: 'description', label: 'Task' },
          { key: 'ageDays', label: 'Age (days)', type: 'number', align: 'right' },
        ],
        rows: filtered.map((task) => ({ ...task, status: label(task.status) })),
        summary: [{ label: 'Tasks waiting on you', value: String(filtered.length) }],
      }
    }

    default:
      return { columns: [], rows: [] }
  }
}

export async function reportOptions(ctx: SessionContext): Promise<ReportOptions> {
  const branchParam: unknown[] = []
  const branchWhere = can(ctx, 'scope.all_branches')
    ? 'TRUE'
    : (branchParam.push(ctx.user.branchId), 'b.id = $1')
  const [branches, departments, locations, categories, users, rounds] = await Promise.all([
    sql<{ id: string; name: string }>(`SELECT b.id, b.name FROM branches b WHERE ${branchWhere} ORDER BY b.name`, branchParam),
    sql<{ id: string; name: string; branchName: string }>(
      `SELECT d.id, d.name, b.name AS \`branchName\` FROM departments d JOIN branches b ON b.id = d.branch_id
       WHERE ${can(ctx, 'scope.all_branches') ? 'TRUE' : 'd.branch_id = $1'} ORDER BY b.name, d.name`,
      can(ctx, 'scope.all_branches') ? [] : [ctx.user.branchId],
    ),
    sql<{ id: string; name: string; branchName: string }>(
      `SELECT l.id, l.name, b.name AS \`branchName\` FROM locations l JOIN branches b ON b.id = l.branch_id
       WHERE ${can(ctx, 'scope.all_branches') ? 'TRUE' : 'l.branch_id = $1'} ORDER BY b.name, l.name`,
      can(ctx, 'scope.all_branches') ? [] : [ctx.user.branchId],
    ),
    sql<{ category: string }>(
      `SELECT DISTINCT category FROM (
         SELECT category FROM items WHERE category <> ''
         UNION SELECT category FROM fixed_assets WHERE category <> ''
       ) c ORDER BY category`,
    ),
    sql<{ id: string; fullName: string }>(
      `SELECT u.id, u.full_name AS \`fullName\` FROM users u
       WHERE ${can(ctx, 'scope.all_branches') ? 'TRUE' : 'u.branch_id = $1'} ORDER BY u.full_name`,
      can(ctx, 'scope.all_branches') ? [] : [ctx.user.branchId],
    ),
    sql<{ id: string; reference: string }>(
      `SELECT vr.id, vr.reference FROM verification_rounds vr
       WHERE ${can(ctx, 'scope.all_branches') ? 'TRUE' : 'vr.created_by IN (SELECT u.id FROM users u WHERE u.branch_id = $1)'}
       ORDER BY vr.period_end DESC`,
      can(ctx, 'scope.all_branches') ? [] : [ctx.user.branchId],
    ),
  ])
  return {
    branches,
    departments,
    locations,
    categories: categories.map((row) => row.category),
    users,
    rounds,
  }
}

export async function myTasks(ctx: SessionContext): Promise<TaskItem[]> {
  const tasks: TaskItem[] = []

  if (can(ctx, 'requests.approve')) {
    const requests = await listItemRequests(ctx, 'review')
    for (const request of requests) {
      if (request.requesterId === ctx.user.id) continue
      const level = request.status === 'pending_first' ? 1 : 2
      if (!canApproveAtLevel(ctx.user.roleId, level)) continue
      tasks.push({
        id: `request-${request.id}`,
        category: 'Request approval',
        reference: request.reference,
        description: `${request.requesterName} · ${request.departmentName ?? 'Department'} · ETB ${Number(request.totalEstimatedCost).toLocaleString('en-US')}`,
        ageDays: daysSince(request.submittedAt),
        href: `/requests/${request.id}`,
        status: request.status,
      })
    }
  }

  if (can(ctx, 'requests.fulfill')) {
    const requests = await listItemRequests(ctx, 'fulfillment')
    for (const request of requests) {
      tasks.push({
        id: `fulfil-${request.id}`,
        category: 'Issue stock',
        reference: request.reference,
        description: `${request.requesterName} · ${request.departmentName ?? 'Department'}`,
        ageDays: daysSince(request.submittedAt),
        href: `/requests/${request.id}`,
        status: request.status,
      })
    }
  }

  const transfers = await listAssetTransfers(ctx)
  for (const transfer of transfers) {
    const isReceivingHead =
      ctx.user.departmentId === transfer.toDepartmentId &&
      (ctx.user.roleId === 'department_head' || ctx.user.roleId === 'branch_manager')
    const isReceivingUser = ctx.user.id === transfer.toUserId
    if (transfer.status === 'pending_receiving_approval' && (can(ctx, 'assets.transfer') || isReceivingHead)) {
      tasks.push({
        id: `transfer-${transfer.id}`,
        category: 'Transfer approval',
        reference: transfer.reference,
        description: `${transfer.assetCode} ${transfer.assetName} → ${transfer.toName}`,
        ageDays: daysSince(transfer.initiatedAt),
        href: '/assets/transfers',
        status: transfer.status,
      })
    }
    if (transfer.status === 'approved' && (can(ctx, 'assets.transfer') || isReceivingHead || isReceivingUser)) {
      tasks.push({
        id: `transfer-receive-${transfer.id}`,
        category: 'Receive transfer',
        reference: transfer.reference,
        description: `${transfer.assetCode} ${transfer.assetName} → ${transfer.toName}`,
        ageDays: daysSince(transfer.initiatedAt),
        href: '/assets/transfers',
        status: transfer.status,
      })
    }
  }

  const maintenance = await listAssetMaintenance(ctx)
  for (const record of maintenance) {
    if (record.status === 'pending_authority' && ctx.user.roleId === 'approving_authority') {
      tasks.push({
        id: `maintenance-${record.id}`,
        category: 'Repair approval',
        reference: record.reference,
        description: `${record.assetCode} ${record.assetName} · ETB ${Number(record.estimatedCost).toLocaleString('en-US')}`,
        ageDays: daysSince(record.reportedAt),
        href: '/assets/maintenance',
        status: record.status,
      })
    } else if (
      can(ctx, 'assets.maintenance') &&
      ['requested', 'approved', 'in_repair', 'repaired'].includes(record.status)
    ) {
      tasks.push({
        id: `maintenance-${record.id}`,
        category: 'Maintenance',
        reference: record.reference,
        description: `${record.assetCode} ${record.assetName} · ${label(record.status)}`,
        ageDays: daysSince(record.reportedAt),
        href: '/assets/maintenance',
        status: record.status,
      })
    }
  }

  if (can(ctx, 'assets.manage') || ctx.user.roleId === 'approving_authority') {
    const losses = await listAssetLosses(ctx)
    for (const record of losses) {
      if (!['reported', 'investigating'].includes(record.status)) continue
      const allowed = can(ctx, 'assets.manage') || ctx.user.roleId === 'approving_authority'
      if (!allowed) continue
      tasks.push({
        id: `loss-${record.id}`,
        category: ctx.user.roleId === 'approving_authority' ? 'Loss decision' : 'Loss investigation',
        reference: record.reference,
        description: `${record.assetCode} ${record.assetName} · ${label(record.status)}`,
        ageDays: daysSince(record.reportedAt),
        href: '/assets/losses',
        status: record.status,
      })
    }
  }

  if (can(ctx, 'assets.dispose') || ctx.user.roleId === 'approving_authority') {
    const disposals = await listAssetDisposals(ctx)
    for (const record of disposals) {
      const canDecide = ctx.user.roleId === 'approving_authority' && record.requestedBy !== ctx.user.id
      if (record.status === 'pending' && canDecide) {
        tasks.push({
          id: `disposal-${record.id}`,
          category: 'Disposal approval',
          reference: record.reference,
          description: `${record.assetCode} ${record.assetName}`,
          ageDays: daysSince(record.requestedAt),
          href: '/assets/disposals',
          status: record.status,
        })
      }
      if (record.status === 'approved' && can(ctx, 'assets.dispose')) {
        tasks.push({
          id: `disposal-complete-${record.id}`,
          category: 'Complete disposal',
          reference: record.reference,
          description: `${record.assetCode} ${record.assetName}`,
          ageDays: daysSince(record.requestedAt),
          href: '/assets/disposals',
          status: record.status,
        })
      }
    }
  }

  if (can(ctx, 'assets.verify') || ctx.user.roleId === 'approving_authority') {
    const rounds = await listVerificationRounds(ctx)
    for (const round of rounds) {
      if (can(ctx, 'assets.verify') && round.status === 'counting') {
        tasks.push({
          id: `verification-${round.id}`,
          category: 'Physical verification',
          reference: round.reference,
          description: `${round.scopeLabel} · ${round.lineCount - round.varianceCount} line(s) to count`,
          ageDays: daysSince(round.createdAt),
          href: `/assets/verification/${round.id}`,
          status: round.status,
        })
      }
      if (ctx.user.roleId === 'approving_authority' && round.status === 'reconciled' && round.createdBy !== ctx.user.id) {
        tasks.push({
          id: `verification-lock-${round.id}`,
          category: 'Verification approval',
          reference: round.reference,
          description: `${round.scopeLabel} · approve and lock`,
          ageDays: daysSince(round.createdAt),
          href: `/assets/verification/${round.id}`,
          status: round.status,
        })
      }
    }
  }

  if (can(ctx, 'clearance.manage')) {
    const clearances = await listClearances(ctx, { status: 'items_outstanding' })
    for (const clearance of clearances) {
      tasks.push({
        id: `clearance-${clearance.id}`,
        category: 'Employee clearance',
        reference: clearance.reference,
        description: `${clearance.employeeName} · ${clearance.departmentName}`,
        ageDays: daysSince(clearance.initiatedAt),
        href: `/clearances/${clearance.id}`,
        status: clearance.status,
      })
    }
  }

  return tasks.sort((a, b) => b.ageDays - a.ageDays)
}
