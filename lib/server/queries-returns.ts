import 'server-only'
import type {
  ItemReturn,
  ReturnCondition,
  ReturnOutcome,
  ReturnReason,
  ReturnStatus,
} from '@/lib/types'
import { can } from './access'
import { writeAudit } from './audit'
import { newId, now, sql, sqlOne, transaction, type SqlRunner } from './db'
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

const RETURN_COLS = (t = 'r') =>
  `${t}.id, ${t}.reference, ${t}.item_id AS \`itemId\`, i.item_code AS \`itemCode\`,
   i.name AS \`itemName\`, i.unit_of_measurement AS \`unitOfMeasurement\`,
   ${t}.location_id AS \`locationId\`, l.name AS \`locationName\`,
   l.branch_id AS \`branchId\`, b.name AS \`branchName\`,
   ${t}.quantity, ${t}.reason, ${t}.item_condition AS \`condition\`, ${t}.outcome, ${t}.status,
   ${t}.returning_name AS \`returningName\`, ${t}.received_by AS \`receivedBy\`,
   u.full_name AS \`receivedByName\`, ${t}.evidence_reference AS \`evidenceReference\`,
   ${t}.inspection_notes AS \`inspectionNotes\`, ${t}.returned_at AS \`returnedAt\`,
   ${t}.transaction_reference AS \`transactionReference\``

const RETURN_JOINS = `
  JOIN items i ON i.id = r.item_id
  JOIN locations l ON l.id = r.location_id
  JOIN branches b ON b.id = l.branch_id
  JOIN users u ON u.id = r.received_by`

export async function listReturns(ctx: SessionContext, filters: { status?: string } = {}) {
  const params: unknown[] = []
  const clauses = [locationScope(ctx, 'l', params)]
  if (filters.status) {
    params.push(filters.status)
    clauses.push(`r.status = $${params.length}`)
  }
  return sql<ItemReturn>(
    `SELECT ${RETURN_COLS()} FROM item_returns r ${RETURN_JOINS}
     WHERE ${clauses.join(' AND ')}
     ORDER BY r.returned_at DESC`,
    params,
  )
}

export async function findReturn(id: string) {
  return sqlOne<ItemReturn>(
    `SELECT ${RETURN_COLS()} FROM item_returns r ${RETURN_JOINS} WHERE r.id = $1`,
    [id],
  )
}

/** Active employees in the user's branch who can be named as the returning employee. */
export function returnUserOptions(ctx: SessionContext) {
  const params: unknown[] = []
  return sql<{ id: string; fullName: string }>(
    `SELECT id, full_name AS \`fullName\` FROM users
     WHERE status = 'active' AND ${branchScope(ctx, 'users.branch_id', params)}
     ORDER BY full_name`,
    params,
  )
}

export class ReturnError extends Error {}

const STATUS_BY_OUTCOME: Record<ReturnOutcome, ReturnStatus> = {
  restock: 'restocked',
  inspection: 'under_inspection',
  repair: 'sent_for_repair',
  disposal: 'proposed_disposal',
}

export interface CreateReturnInput {
  itemId: string
  locationId: string
  quantity: number
  reason: ReturnReason
  condition: ReturnCondition
  outcome: ReturnOutcome
  returningUserId: string | null
  returningName: string
  evidenceReference: string | null
  inspectionNotes: string | null
  requestId: string | null
}

async function nextReturnReference() {
  let reference: string
  do {
    reference = `RET-${new Date().getFullYear()}-${newId('ret').slice(-6).toUpperCase()}`
  } while (await sqlOne<{ id: string }>(`SELECT id FROM item_returns WHERE reference = $1 LIMIT 1`, [reference]))
  return reference
}

async function nextTransactionReference() {
  let reference: string
  do {
    reference = `STX-${new Date().getFullYear()}-${newId('stx').slice(-6).toUpperCase()}`
  } while (await sqlOne<{ id: string }>(`SELECT id FROM stock_transactions WHERE reference = $1 LIMIT 1`, [reference]))
  return reference
}

export async function createReturn(ctx: SessionContext, input: CreateReturnInput) {
  const id = newId('ret')
  const reference = await nextReturnReference()

  return transaction(async (tx) => {
    const item = await tx.queryOne<{ name: string; itemType: string }>(
      `SELECT name, item_type AS \`itemType\` FROM items WHERE id = $1`,
      [input.itemId],
    )
    if (!item) throw new ReturnError('Item not found.')
    if (item.itemType !== 'consumable') {
      throw new ReturnError('This return workflow covers consumable items; fixed asset custody is handled by the asset register.')
    }

    const location = await tx.queryOne<{ name: string; status: string }>(
      `SELECT name, status FROM locations WHERE id = $1`,
      [input.locationId],
    )
    if (!location || location.status !== 'active') throw new ReturnError('Select an active receiving location.')

    if (input.returningUserId) {
      const returningUser = await tx.queryOne<{ id: string }>(`SELECT id FROM users WHERE id = $1`, [
        input.returningUserId,
      ])
      if (!returningUser) throw new ReturnError('Returning employee not found.')
    }

    if (input.outcome === 'restock' && input.condition !== 'serviceable') {
      throw new ReturnError('Only serviceable items can be returned directly to stock.')
    }

    const status = STATUS_BY_OUTCOME[input.outcome]
    let transactionReference: string | null = null

    if (input.outcome === 'restock') {
      const balance = await tx.queryOne<{
        id: string
        onHandQuantity: number
        reservedQuantity: number
      }>(
        `SELECT id, on_hand_quantity AS \`onHandQuantity\`, reserved_quantity AS \`reservedQuantity\`
         FROM stock_balances WHERE item_id = $1 AND location_id = $2 FOR UPDATE`,
        [input.itemId, input.locationId],
      )
      const onHand = Number(balance?.onHandQuantity ?? 0)
      const reserved = Number(balance?.reservedQuantity ?? 0)
      const onHandAfter = onHand + input.quantity
      const balanceAfter = onHandAfter - reserved

      if (balance) {
        await tx.query(`UPDATE stock_balances SET on_hand_quantity = $1 WHERE id = $2`, [onHandAfter, balance.id])
      } else {
        await tx.query(
          `INSERT INTO stock_balances (id, item_id, location_id, on_hand_quantity, reserved_quantity, updated_at)
           VALUES ($1, $2, $3, $4, 0, $5)`,
          [newId('sb'), input.itemId, input.locationId, input.quantity, now()],
        )
      }

      transactionReference = await nextTransactionReference()
      await tx.query(
        `INSERT INTO stock_transactions
          (reference, transaction_type, direction, item_id, location_id, quantity, balance_after,
           performed_by, performed_at, note)
         VALUES ($1, 'RETURN', 'in', $2, $3, $4, $5, $6, $7, $8)`,
        [
          transactionReference,
          input.itemId,
          input.locationId,
          input.quantity,
          balanceAfter,
          ctx.user.id,
          now(),
          `Return ${reference} received from ${input.returningName}.`.slice(0, 1000),
        ],
      )
    }

    await tx.query(
      `INSERT INTO item_returns
        (id, reference, request_id, item_id, location_id, quantity, reason, item_condition,
         outcome, status, returning_user_id, returning_name, received_by, evidence_reference,
         inspection_notes, returned_at, transaction_reference)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
      [
        id,
        reference,
        input.requestId,
        input.itemId,
        input.locationId,
        input.quantity,
        input.reason,
        input.condition,
        input.outcome,
        status,
        input.returningUserId,
        input.returningName,
        ctx.user.id,
        input.evidenceReference,
        input.inspectionNotes,
        now(),
        transactionReference,
      ],
    )

    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'RETURN_RECORDED',
        entityType: 'item_return',
        entityId: id,
        newValue: {
          reference,
          itemId: input.itemId,
          locationId: input.locationId,
          quantity: input.quantity,
          reason: input.reason,
          condition: input.condition,
          outcome: input.outcome,
          status,
          transactionReference,
        },
      },
      tx.query,
    )

    return { id, reference, status, transactionReference }
  })
}
