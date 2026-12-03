import 'server-only'
import { newId, now, sql, sqlOne, transaction, type SqlRunner } from './db'

/** The status values supported by goods_receiving_vouchers.status. */
export type GRVRecordStatus = 'pending' | 'inspected' | 'accepted' | 'rejected'

export interface GRV {
  id: string
  grvNumber: string
  receiptId: string | null
  receivedDate: string
  locationId: string
  receivedBy: string
  inspectedBy: string | null
  inspectionNotes: string | null
  status: GRVRecordStatus
  createdAt: string
  updatedAt: string
  // Joined / derived fields
  receivedByName: string
  inspectedByName: string | null
  locationName: string
  receiptNumber: string | null
  supplierId: string | null
  supplierName: string | null
  totalItems: number
}

export interface GRVLineItem {
  id: string
  grvId: string
  itemId: string
  quantity: number
  serialNumbers: string[] | null
  conditionNotes: string | null
  // Joined fields
  itemCode: string
  itemName: string
  unitOfMeasurement: string
  /** Only available when the GRV is linked to a purchase receipt. */
  unitPrice: number | null
}

export interface GRVWithItems extends GRV {
  items: GRVLineItem[]
}

export interface GRVFilters {
  search?: string
  status?: string
  locationId?: string
  locationIds?: string[]
  supplierId?: string
  dateFrom?: string
  dateTo?: string
}

const GRV_COLS = (t = 'g') =>
  `${t}.id, ${t}.grv_number AS \`grvNumber\`, ${t}.receipt_id AS \`receiptId\`,
   ${t}.received_date AS \`receivedDate\`, ${t}.location_id AS \`locationId\`,
   ${t}.received_by AS \`receivedBy\`, ${t}.inspected_by AS \`inspectedBy\`,
   ${t}.inspection_notes AS \`inspectionNotes\`, ${t}.status,
   ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\`,
   received_user.full_name AS \`receivedByName\`,
   inspected_user.full_name AS \`inspectedByName\`,
   l.name AS \`locationName\`,
   pr.receipt_number AS \`receiptNumber\`,
   pr.supplier_id AS \`supplierId\`,
   s.name AS \`supplierName\``

const GRV_JOINS = `
  LEFT JOIN users received_user ON received_user.id = g.received_by
  LEFT JOIN users inspected_user ON inspected_user.id = g.inspected_by
  LEFT JOIN locations l ON l.id = g.location_id
  LEFT JOIN purchase_receipts pr ON pr.id = g.receipt_id
  LEFT JOIN suppliers s ON s.id = pr.supplier_id`

const GRV_ITEM_COLS = (t = 'gli') =>
  `${t}.id, ${t}.grv_id AS \`grvId\`, ${t}.item_id AS \`itemId\`,
   ${t}.quantity, ${t}.serial_numbers AS \`serialNumbers\`,
   ${t}.condition_notes AS \`conditionNotes\`,
   i.item_code AS \`itemCode\`, i.name AS \`itemName\`,
   i.unit_of_measurement AS \`unitOfMeasurement\`,
   (SELECT pri.unit_price FROM purchase_receipt_items pri
    WHERE pri.receipt_id = $2 AND pri.item_id = ${t}.item_id
    LIMIT 1) AS \`unitPrice\``

function parseSerialNumbers(value: unknown): string[] | null {
  if (value == null) return null
  if (Array.isArray(value)) return value.map(String)
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null
    try {
      const parsed = JSON.parse(trimmed)
      return Array.isArray(parsed) ? parsed.map(String) : [trimmed]
    } catch {
      return [trimmed]
    }
  }
  return null
}

function toNumberOrNull(value: unknown): number | null {
  if (value == null || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export async function listGRVs(filters: GRVFilters = {}): Promise<GRV[]> {
  let query = `SELECT ${GRV_COLS()},
    (SELECT COUNT(*) FROM grv_items WHERE grv_id = g.id) AS \`totalItems\`
   FROM goods_receiving_vouchers g ${GRV_JOINS} WHERE 1=1`
  const params: unknown[] = []
  let n = 1

  if (filters.search) {
    query += ` AND (g.grv_number LIKE $${n} OR pr.receipt_number LIKE $${n} OR s.name LIKE $${n} OR received_user.full_name LIKE $${n})`
    params.push(`%${filters.search}%`)
    n++
  }
  if (filters.status) {
    query += ` AND g.status = $${n++}`
    params.push(filters.status)
  }
  if (filters.locationIds) {
    if (filters.locationIds.length === 0) {
      query += ' AND 1=0'
    } else {
      const placeholders = filters.locationIds.map(() => `$${n++}`).join(', ')
      query += ` AND g.location_id IN (${placeholders})`
      params.push(...filters.locationIds)
    }
  }
  if (filters.locationId) {
    query += ` AND g.location_id = $${n++}`
    params.push(filters.locationId)
  }
  if (filters.supplierId) {
    query += ` AND pr.supplier_id = $${n++}`
    params.push(filters.supplierId)
  }
  if (filters.dateFrom) {
    query += ` AND g.received_date >= $${n++}`
    params.push(filters.dateFrom)
  }
  if (filters.dateTo) {
    query += ` AND g.received_date <= $${n++}`
    params.push(filters.dateTo)
  }

  query += ` ORDER BY g.received_date DESC, g.created_at DESC`

  const rows = await sql<GRV>(query, params)
  return rows.map((row) => ({ ...row, totalItems: Number(row.totalItems) || 0 }))
}

export async function findGRV(id: string): Promise<GRVWithItems | null> {
  const grv = await sqlOne<GRV>(
    `SELECT ${GRV_COLS()},
       (SELECT COUNT(*) FROM grv_items WHERE grv_id = g.id) AS \`totalItems\`
     FROM goods_receiving_vouchers g ${GRV_JOINS}
     WHERE g.id = $1`,
    [id],
  )
  if (!grv) return null

  const rows = await sql<GRVLineItem>(
    `SELECT ${GRV_ITEM_COLS()}
     FROM grv_items gli
     JOIN items i ON i.id = gli.item_id
     WHERE gli.grv_id = $1
     ORDER BY gli.id`,
    [id, grv.receiptId],
  )

  const items = rows.map((item) => ({
    ...item,
    quantity: Number(item.quantity),
    unitPrice: toNumberOrNull(item.unitPrice),
    serialNumbers: parseSerialNumbers(item.serialNumbers),
  }))

  return { ...grv, totalItems: Number(grv.totalItems) || items.length, items }
}

export async function createGRV(data: {
  receiptId?: string | null
  receivedDate: string
  receivedBy: string
  locationId: string
  inspectedBy?: string | null
  inspectionNotes?: string | null
  status: GRVRecordStatus
  items: {
    itemId: string
    quantity: number
    serialNumbers?: string[] | null
    conditionNotes?: string | null
  }[]
}): Promise<string> {
  const id = newId('grv')
  const grvNumber = await generateGRVNumber()
  const timestamp = now()

  await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO goods_receiving_vouchers
        (id, grv_number, receipt_id, received_date, location_id, received_by,
         inspected_by, inspection_notes, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)`,
      [
        id,
        grvNumber,
        data.receiptId ?? null,
        data.receivedDate,
        data.locationId,
        data.receivedBy,
        data.inspectedBy ?? null,
        data.inspectionNotes ?? null,
        data.status,
        timestamp,
      ],
    )

    for (const item of data.items) {
      await tx.query(
        `INSERT INTO grv_items
          (grv_id, item_id, quantity, serial_numbers, condition_notes)
         VALUES ($1,$2,$3,$4,$5)`,
        [
          id,
          item.itemId,
          item.quantity,
          item.serialNumbers?.length ? item.serialNumbers : null,
          item.conditionNotes ?? null,
        ],
      )
    }

    if (data.status === 'accepted') {
      await receiveStockForGRV(tx, id, data.locationId, data.receivedBy)
    }
  })

  return id
}

export async function updateGRVStatus(
  id: string,
  status: Exclude<GRVRecordStatus, 'pending'>,
  performedBy: string,
): Promise<GRVRecordStatus | null> {
  return transaction(async (tx) => {
    const current = await tx.queryOne<{ status: GRVRecordStatus; locationId: string }>(
      `SELECT status, location_id AS \`locationId\`
       FROM goods_receiving_vouchers
       WHERE id = $1
       FOR UPDATE`,
      [id],
    )
    if (!current) return null

    if (current.status === status) return current.status
    if (current.status === 'accepted' && status !== 'accepted') {
      throw new Error('Accepted GRVs cannot be reopened.')
    }

    await tx.query(`UPDATE goods_receiving_vouchers SET status = $1, updated_at = $2 WHERE id = $3`, [
      status,
      now(),
      id,
    ])

    if (current.status !== 'accepted' && status === 'accepted') {
      await receiveStockForGRV(tx, id, current.locationId, performedBy)
    }

    return current.status
  })
}

export async function deleteGRV(id: string): Promise<GRVRecordStatus> {
  return transaction(async (tx) => {
    const grv = await tx.queryOne<{ status: GRVRecordStatus }>(
      `SELECT status FROM goods_receiving_vouchers WHERE id = $1 FOR UPDATE`,
      [id],
    )
    if (!grv) throw new Error('GRV not found.')
    if (grv.status === 'accepted') throw new Error('Accepted GRVs cannot be deleted.')

    await tx.query(`DELETE FROM grv_items WHERE grv_id = $1`, [id])
    await tx.query(`DELETE FROM goods_receiving_vouchers WHERE id = $1`, [id])
    return grv.status
  })
}

/**
 * Quantities are the only stock-bearing value grv_items stores. When a GRV is
 * accepted, those quantities are added to the receiving location's balances and
 * recorded in the append-only stock ledger.
 */
async function receiveStockForGRV(
  tx: SqlRunner,
  grvId: string,
  locationId: string,
  performedBy: string,
) {
  const items = await tx.query<{ itemId: string; quantity: number }>(
    `SELECT item_id AS \`itemId\`, quantity FROM grv_items WHERE grv_id = $1`,
    [grvId],
  )

  for (const item of items) {
    const quantity = Number(item.quantity)
    const receiptAt = now()
    const balance = await tx.queryOne<{ onHandQuantity: number; reservedQuantity: number }>(
      `SELECT on_hand_quantity AS \`onHandQuantity\`, reserved_quantity AS \`reservedQuantity\`
       FROM stock_balances
       WHERE item_id = $1 AND location_id = $2
       FOR UPDATE`,
      [item.itemId, locationId],
    )
    const onHandAfter = Number(balance?.onHandQuantity ?? 0) + quantity
    const balanceAfter = onHandAfter - Number(balance?.reservedQuantity ?? 0)

    await tx.query(
      `INSERT INTO stock_balances
        (id, item_id, location_id, on_hand_quantity, reserved_quantity, updated_at)
       VALUES ($1, $2, $3, $4, 0, $5)
       ON DUPLICATE KEY UPDATE
         on_hand_quantity = on_hand_quantity + $4,
         updated_at = $5`,
      [newId('sb'), item.itemId, locationId, quantity, receiptAt],
    )

    await tx.query(
      `INSERT INTO stock_transactions
        (reference, transaction_type, direction, item_id, location_id, quantity, balance_after,
         grv_id, performed_by, performed_at, note)
       VALUES ($1, 'RECEIPT', 'in', $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        `STX-${new Date().getFullYear()}-${newId('stx').slice(-10).toUpperCase()}`,
        item.itemId,
        locationId,
        quantity,
        balanceAfter,
        grvId,
        performedBy,
        receiptAt,
        `Received on GRV ${grvId}.`,
      ],
    )
  }
}

export async function generateGRVNumber(): Promise<string> {
  const year = new Date().getFullYear()
  const prefix = `GRV-${year}-`
  const row = await sqlOne<{ lastNum: string | null }>(
    `SELECT grv_number AS \`lastNum\` FROM goods_receiving_vouchers
     WHERE grv_number LIKE $1
     ORDER BY created_at DESC LIMIT 1`,
    [`${prefix}%`],
  )
  if (!row?.lastNum) return `${prefix}00001`
  const match = row.lastNum.match(/GRV-\d{4}-(\d+)$/)
  const next = match ? parseInt(match[1], 10) + 1 : 1
  return `${prefix}${String(next).padStart(5, '0')}`
}

export async function getPurchaseReceiptItems(receiptId: string) {
  const rows = await sql<{
    itemId: string
    itemName: string
    itemCode: string
    quantity: number
    unitPrice: number
    unitOfMeasurement: string
  }>(
    `SELECT pri.item_id AS \`itemId\`, i.name AS \`itemName\`, i.item_code AS \`itemCode\`,
            pri.quantity, pri.unit_price AS \`unitPrice\`,
            i.unit_of_measurement AS \`unitOfMeasurement\`
     FROM purchase_receipt_items pri
     JOIN items i ON i.id = pri.item_id
     WHERE pri.receipt_id = $1
     ORDER BY pri.id`,
    [receiptId],
  )

  return rows.map((row) => ({ ...row, quantity: Number(row.quantity), unitPrice: Number(row.unitPrice) }))
}
