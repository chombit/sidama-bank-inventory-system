import 'server-only'
import { can } from './access'
import { newId, now, sql, sqlOne, transaction, type SqlRunner } from './db'
import type { SessionContext } from './session'

export interface GIV {
  id: string
  givNumber: string
  requestId: string | null
  requestReference: string | null
  issueDate: string
  locationId: string
  locationName: string
  departmentId: string | null
  departmentName: string | null
  issuedToUser: string | null
  issuedToUserName: string | null
  issuedToName: string | null
  issuedBy: string
  issuedByName: string
  purpose: string | null
  acknowledgementReference: string | null
  acknowledgedBy: string | null
  acknowledgedAt: string | null
  receivedQuantity: number | null
  createdAt: string
  totalItems: number
}

export interface GIVLine {
  id: string
  givId: string
  itemId: string
  itemCode: string
  itemName: string
  unitOfMeasurement: string
  quantity: number
  receivedQuantity: number
  serialNumbers: string[] | null
  fixedAssetId: string | null
}

export interface GIVWithItems extends GIV {
  items: GIVLine[]
}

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

const GIV_COLS = (t = 'g') =>
  `${t}.id, ${t}.giv_number AS \`givNumber\`, ${t}.request_id AS \`requestId\`,
   r.reference AS \`requestReference\`, ${t}.issue_date AS \`issueDate\`,
   ${t}.location_id AS \`locationId\`, l.name AS \`locationName\`,
   ${t}.department_id AS \`departmentId\`, d.name AS \`departmentName\`,
   ${t}.issued_to_user AS \`issuedToUser\`, tu.full_name AS \`issuedToUserName\`,
   ${t}.issued_to_name AS \`issuedToName\`, ${t}.issued_by AS \`issuedBy\`,
   u.full_name AS \`issuedByName\`, ${t}.purpose,
   ${t}.acknowledgement_reference AS \`acknowledgementReference\`,
   ${t}.acknowledged_by AS \`acknowledgedBy\`, ${t}.acknowledged_at AS \`acknowledgedAt\`,
   ${t}.received_quantity AS \`receivedQuantity\`,
   ${t}.created_at AS \`createdAt\``

const GIV_JOINS = `
  LEFT JOIN item_requests r ON r.id = g.request_id
  JOIN locations l ON l.id = g.location_id
  LEFT JOIN departments d ON d.id = g.department_id
  LEFT JOIN users tu ON tu.id = g.issued_to_user
  JOIN users u ON u.id = g.issued_by`

export async function listGIVs(ctx: SessionContext, filters: { search?: string; locationId?: string } = {}) {
  const params: unknown[] = []
  const clauses = [locationScope(ctx, 'l', params)]
  if (filters.search) {
    params.push(`%${filters.search}%`)
    const n = params.length
    clauses.push(`(g.giv_number LIKE $${n} OR r.reference LIKE $${n} OR u.full_name LIKE $${n} OR tu.full_name LIKE $${n})`)
  }
  if (filters.locationId) {
    params.push(filters.locationId)
    clauses.push(`g.location_id = $${params.length}`)
  }
  return sql<GIV>(
    `SELECT ${GIV_COLS()},
       (SELECT COUNT(*) FROM giv_items WHERE giv_id = g.id) AS \`totalItems\`
     FROM goods_issue_vouchers g ${GIV_JOINS}
     WHERE ${clauses.join(' AND ')}
     ORDER BY g.issue_date DESC, g.created_at DESC`,
    params,
  )
}

function parseSerialNumbers(value: unknown): string[] | null {
  if (value == null) return null
  if (Array.isArray(value)) return value.map(String)
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? parsed.map(String) : [value]
    } catch {
      return [value]
    }
  }
  return null
}

export async function findGIV(id: string): Promise<GIVWithItems | null> {
  const giv = await sqlOne<GIV>(
    `SELECT ${GIV_COLS()},
       (SELECT COUNT(*) FROM giv_items WHERE giv_id = g.id) AS \`totalItems\`
     FROM goods_issue_vouchers g ${GIV_JOINS}
     WHERE g.id = $1`,
    [id],
  )
  if (!giv) return null

  const rows = await sql<GIVLine>(
    `SELECT gi.id, gi.giv_id AS \`givId\`, gi.item_id AS \`itemId\`,
            i.item_code AS \`itemCode\`, i.name AS \`itemName\`,
            i.unit_of_measurement AS \`unitOfMeasurement\`, gi.quantity,
            gi.received_quantity AS \`receivedQuantity\`,
            gi.serial_numbers AS \`serialNumbers\`,
            gi.fixed_asset_id AS \`fixedAssetId\`
     FROM giv_items gi
     JOIN items i ON i.id = gi.item_id
     WHERE gi.giv_id = $1
     ORDER BY gi.id`,
    [id],
  )

  return {
    ...giv,
    items: rows.map((row) => ({
      ...row,
      quantity: Number(row.quantity),
      serialNumbers: parseSerialNumbers(row.serialNumbers),
    })),
  }
}

async function nextGIVNumber(tx: SqlRunner) {
  const year = new Date().getFullYear()
  const prefix = `GIV-${year}-`
  const row = await tx.queryOne<{ lastNum: string | null }>(
    `SELECT giv_number AS \`lastNum\` FROM goods_issue_vouchers
     WHERE giv_number LIKE $1 ORDER BY created_at DESC LIMIT 1`,
    [`${prefix}%`],
  )
  const match = row?.lastNum?.match(/GIV-\d{4}-(\d+)$/)
  const next = match ? Number.parseInt(match[1], 10) + 1 : 1
  return `${prefix}${String(next).padStart(5, '0')}`
}

/**
 * Goods Issue Voucher created alongside a request issue. One GIV is produced per
 * delivery so each issue has its own signed acknowledgement (3.2 / 3.3).
 */
export async function createGIVForIssue(
  tx: SqlRunner,
  params: {
    requestId: string
    requestReference: string
    departmentId: string | null
    requesterId: string
    locationId: string
    itemId: string
    quantity: number
    serialNumbers?: string[] | null
    fixedAssetIds?: string[]
    issuedBy: string
    note?: string
  },
) {
  const id = newId('giv')
  const givNumber = await nextGIVNumber(tx)
  const issueDate = now().slice(0, 10)

  await tx.query(
    `INSERT INTO goods_issue_vouchers
      (id, giv_number, request_id, issue_date, location_id, department_id,
       issued_to_user, issued_by, purpose, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      id,
      givNumber,
      params.requestId,
      issueDate,
      params.locationId,
      params.departmentId,
      params.requesterId,
      params.issuedBy,
      params.note || `Issue against ${params.requestReference}`,
      now(),
    ],
  )
  if (params.fixedAssetIds?.length) {
    // A fixed asset is unique: one GIV line per assigned asset so each keeps its
    // own custody link, serial number and employee acknowledgement.
    for (const [index, fixedAssetId] of params.fixedAssetIds.entries()) {
      await tx.query(
        `INSERT INTO giv_items (giv_id, item_id, quantity, serial_numbers, fixed_asset_id)
         VALUES ($1, $2, 1, $3, $4)`,
        [
          id,
          params.itemId,
          params.serialNumbers?.[index] ? JSON.stringify([params.serialNumbers[index]]) : null,
          fixedAssetId,
        ],
      )
    }
  } else {
    await tx.query(
      `INSERT INTO giv_items (giv_id, item_id, quantity, serial_numbers)
       VALUES ($1, $2, $3, $4)`,
      [id, params.itemId, params.quantity, params.serialNumbers?.length ? params.serialNumbers : null],
    )
  }

  return { id, givNumber }
}

export async function recordGIVAcknowledgement(id: string, reference: string) {
  const current = await sqlOne<{ id: string }>(`SELECT id FROM goods_issue_vouchers WHERE id = $1`, [id])
  if (!current) return null
  await sql(`UPDATE goods_issue_vouchers SET acknowledgement_reference = $1 WHERE id = $2`, [reference, id])
  return current
}
