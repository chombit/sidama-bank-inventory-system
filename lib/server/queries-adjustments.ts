import 'server-only'
import type {
  AdjustmentDirection,
  AdjustmentReason,
  AdjustmentStatus,
  StockAdjustment,
} from '@/lib/types'
import { can } from './access'
import { writeAudit } from './audit'
import { newId, now, sql, sqlOne, transaction, type SqlRunner } from './db'
import { notifyLowStock } from './notifications'
import type { SessionContext } from './session'

/** Adjustments above this quantity need Approving Authority clearance (3.6). */
export const ADJUSTMENT_APPROVAL_THRESHOLD = Number(process.env.ADJUSTMENT_APPROVAL_THRESHOLD ?? 10)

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

const ADJUSTMENT_COLS = (t = 'a') =>
  `${t}.id, ${t}.reference, ${t}.item_id AS \`itemId\`, i.item_code AS \`itemCode\`,
   i.name AS \`itemName\`, i.unit_of_measurement AS \`unitOfMeasurement\`,
   ${t}.location_id AS \`locationId\`, l.name AS \`locationName\`,
   l.branch_id AS \`branchId\`, b.name AS \`branchName\`,
   ${t}.direction, ${t}.reason, ${t}.quantity, ${t}.explanation,
   ${t}.evidence_reference AS \`evidenceReference\`, ${t}.status,
   ${t}.requested_by AS \`requestedBy\`, ru.full_name AS \`requestedByName\`,
   ${t}.requested_at AS \`requestedAt\`, ${t}.decided_by AS \`decidedBy\`,
   du.full_name AS \`decidedByName\`, ${t}.decided_at AS \`decidedAt\`,
   ${t}.decision_comments AS \`decisionComments\`,
   ${t}.transaction_reference AS \`transactionReference\``

const ADJUSTMENT_JOINS = `
  JOIN items i ON i.id = a.item_id
  JOIN locations l ON l.id = a.location_id
  JOIN branches b ON b.id = l.branch_id
  JOIN users ru ON ru.id = a.requested_by
  LEFT JOIN users du ON du.id = a.decided_by`

export async function listAdjustments(
  ctx: SessionContext,
  filters: { status?: string; search?: string } = {},
) {
  const params: unknown[] = []
  const clauses = [locationScope(ctx, 'l', params)]
  if (filters.search) {
    params.push(`%${filters.search}%`)
    const n = params.length
    clauses.push(`(a.reference LIKE $${n} OR i.name LIKE $${n} OR i.item_code LIKE $${n} OR l.name LIKE $${n})`)
  }
  if (filters.status) {
    params.push(filters.status)
    clauses.push(`a.status = $${params.length}`)
  }
  return sql<StockAdjustment>(
    `SELECT ${ADJUSTMENT_COLS()}
     FROM stock_adjustments a ${ADJUSTMENT_JOINS}
     WHERE ${clauses.join(' AND ')}
     ORDER BY a.requested_at DESC`,
    params,
  )
}

export async function findAdjustment(id: string) {
  return sqlOne<StockAdjustment>(
    `SELECT ${ADJUSTMENT_COLS()} FROM stock_adjustments a ${ADJUSTMENT_JOINS} WHERE a.id = $1`,
    [id],
  )
}

async function nextReference(prefix: string, table: string, column: string) {
  let reference: string
  do {
    reference = `${prefix}-${new Date().getFullYear()}-${newId('ref').slice(-6).toUpperCase()}`
  } while (await sqlOne<{ id: string }>(`SELECT id FROM ${table} WHERE ${column} = $1 LIMIT 1`, [reference]))
  return reference
}

export class AdjustmentError extends Error {}

interface PostableAdjustment {
  id: string
  itemId: string
  itemName: string
  locationId: string
  locationName: string
  direction: AdjustmentDirection
  quantity: number
  reason: AdjustmentReason
  explanation: string
}

/** Apply an approved adjustment to stock and append the immutable ledger entry. */
async function postAdjustment(tx: SqlRunner, adjustment: PostableAdjustment, performedBy: string) {
  const balance = await tx.queryOne<{
    id: string
    onHandQuantity: number
    reservedQuantity: number
  }>(
    `SELECT id, on_hand_quantity AS \`onHandQuantity\`, reserved_quantity AS \`reservedQuantity\`
     FROM stock_balances WHERE item_id = $1 AND location_id = $2 FOR UPDATE`,
    [adjustment.itemId, adjustment.locationId],
  )

  const onHand = Number(balance?.onHandQuantity ?? 0)
  const reserved = Number(balance?.reservedQuantity ?? 0)
  const delta = adjustment.direction === 'increase' ? adjustment.quantity : -adjustment.quantity
  const onHandAfter = onHand + delta
  if (onHandAfter < 0) throw new AdjustmentError('Adjustment would make the on-hand quantity negative.')
  if (onHandAfter < reserved) {
    throw new AdjustmentError('Adjustment would reduce stock below the reserved quantity.')
  }
  const balanceAfter = onHandAfter - reserved

  if (balance) {
    await tx.query(`UPDATE stock_balances SET on_hand_quantity = $1 WHERE id = $2`, [onHandAfter, balance.id])
  } else {
    await tx.query(
      `INSERT INTO stock_balances (id, item_id, location_id, on_hand_quantity, reserved_quantity, updated_at)
       VALUES ($1, $2, $3, $4, 0, $5)`,
      [newId('sb'), adjustment.itemId, adjustment.locationId, adjustment.quantity, now()],
    )
  }

  const transactionReference = await nextReference('STX', 'stock_transactions', 'reference')
  await tx.query(
    `INSERT INTO stock_transactions
      (reference, transaction_type, direction, item_id, location_id, quantity, balance_after,
       performed_by, performed_at, note)
     VALUES ($1, 'ADJUSTMENT', $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      transactionReference,
      adjustment.direction === 'increase' ? 'in' : 'out',
      adjustment.itemId,
      adjustment.locationId,
      adjustment.quantity,
      balanceAfter,
      performedBy,
      now(),
      `Stock adjustment ${adjustment.id}: ${adjustment.reason} — ${adjustment.explanation}`.slice(0, 1000),
    ],
  )

  if (adjustment.direction === 'decrease') {
    const item = await tx.queryOne<{ minimumStockLevel: number }>(
      `SELECT minimum_stock_level AS \`minimumStockLevel\` FROM items WHERE id = $1`,
      [adjustment.itemId],
    )
    await notifyLowStock(tx, {
      itemId: adjustment.itemId,
      itemName: adjustment.itemName,
      locationId: adjustment.locationId,
      locationName: adjustment.locationName,
      available: balanceAfter,
      minimum: Number(item?.minimumStockLevel ?? 0),
    })
  }

  return { transactionReference, balanceAfter }
}

export interface CreateAdjustmentInput {
  itemId: string
  locationId: string
  direction: AdjustmentDirection
  reason: AdjustmentReason
  quantity: number
  explanation: string
  evidenceReference: string | null
}

export async function createAdjustment(ctx: SessionContext, input: CreateAdjustmentInput) {
  const reference = await nextReference('ADJ', 'stock_adjustments', 'reference')
  const id = newId('adj')
  const autoApprove = input.quantity <= ADJUSTMENT_APPROVAL_THRESHOLD

  return transaction(async (tx) => {
    const item = await tx.queryOne<{
      name: string
      itemType: string
      unitOfMeasurement: string
    }>(
      `SELECT name, item_type AS \`itemType\`, unit_of_measurement AS \`unitOfMeasurement\`
       FROM items WHERE id = $1`,
      [input.itemId],
    )
    if (!item) throw new AdjustmentError('Item not found.')
    if (item.itemType !== 'consumable') {
      throw new AdjustmentError('Adjustments and write-offs apply to consumable items only.')
    }

    const location = await tx.queryOne<{ name: string; branchId: string; custodianUserId: string | null; status: string }>(
      `SELECT name, branch_id AS \`branchId\`, custodian_user_id AS \`custodianUserId\`, status
       FROM locations WHERE id = $1`,
      [input.locationId],
    )
    if (!location || location.status !== 'active') throw new AdjustmentError('Select an active location.')

    const requestedAt = now()
    await tx.query(
      `INSERT INTO stock_adjustments
        (id, reference, item_id, location_id, direction, reason, quantity, explanation,
         evidence_reference, status, requested_by, requested_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12, $12)`,
      [
        id,
        reference,
        input.itemId,
        input.locationId,
        input.direction,
        input.reason,
        input.quantity,
        input.explanation,
        input.evidenceReference,
        autoApprove ? 'approved' : 'pending',
        ctx.user.id,
        requestedAt,
      ],
    )

    let transactionReference: string | null = null
    if (autoApprove) {
      const posted = await postAdjustment(
        tx,
        {
          id,
          itemId: input.itemId,
          itemName: item.name,
          locationId: input.locationId,
          locationName: location.name,
          direction: input.direction,
          quantity: input.quantity,
          reason: input.reason,
          explanation: input.explanation,
        },
        ctx.user.id,
      )
      transactionReference = posted.transactionReference
      await tx.query(
        `UPDATE stock_adjustments
         SET decided_by = $1, decided_at = $2, decision_comments = $3, transaction_reference = $4
         WHERE id = $5`,
        [ctx.user.id, requestedAt, 'Auto-posted within the approval threshold.', transactionReference, id],
      )
    }

    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'CREATE',
        entityType: 'stock_adjustment',
        entityId: id,
        newValue: {
          reference,
          itemId: input.itemId,
          locationId: input.locationId,
          direction: input.direction,
          reason: input.reason,
          quantity: input.quantity,
          status: autoApprove ? 'approved' : 'pending',
          transactionReference,
        },
      },
      tx.query,
    )

    return { id, reference, autoApprove, transactionReference }
  })
}

export async function decideAdjustment(
  ctx: SessionContext,
  id: string,
  decision: 'approved' | 'rejected',
  comments: string,
) {
  return transaction(async (tx) => {
    const adjustment = await tx.queryOne<{
      id: string
      reference: string
      itemId: string
      itemName: string
      locationId: string
      locationName: string
      direction: AdjustmentDirection
      reason: AdjustmentReason
      quantity: number
      explanation: string
      status: AdjustmentStatus
      requestedBy: string
    }>(
      `SELECT a.id, a.reference, a.item_id AS \`itemId\`, i.name AS \`itemName\`,
              a.location_id AS \`locationId\`, l.name AS \`locationName\`, a.direction,
              a.reason, a.quantity, a.explanation, a.status, a.requested_by AS \`requestedBy\`
       FROM stock_adjustments a
       JOIN items i ON i.id = a.item_id
       JOIN locations l ON l.id = a.location_id
       WHERE a.id = $1 FOR UPDATE`,
      [id],
    )
    if (!adjustment) throw new AdjustmentError('Adjustment not found.')
    if (adjustment.status !== 'pending') throw new AdjustmentError('This adjustment has already been decided.')
    if (adjustment.requestedBy === ctx.user.id) {
      throw new AdjustmentError('You cannot approve an adjustment that you raised.')
    }

    let transactionReference: string | null = null
    if (decision === 'approved') {
      const posted = await postAdjustment(tx, adjustment, ctx.user.id)
      transactionReference = posted.transactionReference
    }

    await tx.query(
      `UPDATE stock_adjustments
       SET status = $1, decided_by = $2, decided_at = $3, decision_comments = $4, transaction_reference = $5
       WHERE id = $6`,
      [decision, ctx.user.id, now(), comments, transactionReference, id],
    )

    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: decision === 'approved' ? 'STOCK_ADJUSTED' : 'STATUS_CHANGE',
        entityType: 'stock_adjustment',
        entityId: id,
        oldValue: { status: adjustment.status },
        newValue: {
          status: decision,
          comments,
          reference: adjustment.reference,
          quantity: adjustment.quantity,
          direction: adjustment.direction,
          transactionReference,
        },
      },
      tx.query,
    )

    return { reference: adjustment.reference, transactionReference }
  })
}
