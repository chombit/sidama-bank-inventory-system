import 'server-only'
import type {
  VerificationLine,
  VerificationResult,
  VerificationRound,
  VerificationRoundWithLines,
  VerificationScope,
} from '@/lib/types'
import { can } from './access'
import { writeAudit } from './audit'
import { newId, now, sql, sqlOne, transaction, type SqlRunner } from './db'
import { notifyUsers } from './notifications'
import type { SessionContext } from './session'

function branchScope(ctx: SessionContext, column: string, params: unknown[]) {
  if (can(ctx, 'scope.all_branches')) return 'TRUE'
  params.push(ctx.user.branchId)
  return `${column} = $${params.length}`
}

const ROUND_COLS = (t = 'v') =>
  `${t}.id, ${t}.reference, ${t}.scope_type AS \`scopeType\`, ${t}.scope_id AS \`scopeId\`,
   ${t}.scope_label AS \`scopeLabel\`, ${t}.period_start AS \`periodStart\`, ${t}.period_end AS \`periodEnd\`,
   ${t}.status, ${t}.created_by AS \`createdBy\`, cu.full_name AS \`createdByName\`, ${t}.created_at AS \`createdAt\`,
   ${t}.reconciled_by AS \`reconciledBy\`, rc.full_name AS \`reconciledByName\`, ${t}.reconciled_at AS \`reconciledAt\`,
   ${t}.approved_by AS \`approvedBy\`, ap.full_name AS \`approvedByName\`, ${t}.approved_at AS \`approvedAt\`,
   ${t}.notes, ${t}.updated_at AS \`updatedAt\`,
   (SELECT count(*) FROM verification_lines vl WHERE vl.round_id = ${t}.id) AS \`lineCount\`,
   (SELECT count(*) FROM verification_lines vl WHERE vl.round_id = ${t}.id AND vl.result IN ('variance','not_found','wrong_location')) AS \`varianceCount\``

const ROUND_JOINS = `
  JOIN users cu ON cu.id = v.created_by
  LEFT JOIN users rc ON rc.id = v.reconciled_by
  LEFT JOIN users ap ON ap.id = v.approved_by`

export async function listVerificationRounds(
  ctx: SessionContext,
  filters: { status?: string; search?: string } = {},
) {
  const params: unknown[] = []
  let clauses: string[]
  if (can(ctx, 'scope.all_branches')) {
    clauses = ['TRUE']
  } else {
    // Rounds are visible to their creator and to users whose branch the scope covers.
    params.push(ctx.user.id)
    const userIndex = params.length
    params.push(ctx.user.branchId)
    const branchIndex = params.length
    clauses = [
      `(v.created_by = $${userIndex}
        OR v.scope_id IN (SELECT id FROM locations WHERE branch_id = $${branchIndex})
        OR v.scope_id IN (SELECT id FROM departments WHERE branch_id = $${branchIndex}))`,
    ]
  }
  if (filters.status) {
    params.push(filters.status)
    clauses.push(`v.status = $${params.length}`)
  }
  if (filters.search) {
    params.push(`%${filters.search}%`)
    const n = params.length
    clauses.push(`(v.reference LIKE $${n} OR v.scope_label LIKE $${n})`)
  }
  return sql<VerificationRound>(
    `SELECT ${ROUND_COLS()} FROM verification_rounds v ${ROUND_JOINS}
     WHERE ${clauses.join(' AND ')}
     ORDER BY v.period_end DESC, v.created_at DESC`,
    params,
  )
}

export function findVerificationRound(id: string) {
  return sqlOne<VerificationRound>(
    `SELECT ${ROUND_COLS()} FROM verification_rounds v ${ROUND_JOINS} WHERE v.id = $1`,
    [id],
  )
}

export async function findVerificationRoundWithLines(id: string): Promise<VerificationRoundWithLines | null> {
  const round = await findVerificationRound(id)
  if (!round) return null
  const lines = await sql<VerificationLine>(
    `SELECT l.id, l.round_id AS \`roundId\`, l.asset_id AS \`assetId\`, a.asset_code AS \`assetCode\`,
            a.name AS \`assetName\`, l.item_id AS \`itemId\`, i.item_code AS \`itemCode\`, i.name AS \`itemName\`,
            l.location_id AS \`locationId\`, loc.name AS \`locationName\`,
            l.expected_quantity AS \`expectedQuantity\`, l.counted_quantity AS \`countedQuantity\`,
            l.result, l.notes, l.counted_by AS \`countedBy\`, u.full_name AS \`countedByName\`,
            l.counted_at AS \`countedAt\`, l.adjustment_id AS \`adjustmentId\`
     FROM verification_lines l
     LEFT JOIN fixed_assets a ON a.id = l.asset_id
     LEFT JOIN items i ON i.id = l.item_id
     LEFT JOIN locations loc ON loc.id = l.location_id
     LEFT JOIN users u ON u.id = l.counted_by
     WHERE l.round_id = $1
     ORDER BY a.asset_code, i.item_code`,
    [id],
  )
  return { ...round, lines }
}

export class VerificationError extends Error {}

interface ScopeOption {
  id: string
  name: string
}

export async function verificationScopeOptions(ctx: SessionContext) {
  const params: unknown[] = []
  const scope = branchScope(ctx, 'branch_id', params)
  const locations = await sql<ScopeOption>(`SELECT id, name FROM locations WHERE status = 'active' AND ${scope} ORDER BY name`, params)
  const departments = await sql<ScopeOption>(`SELECT id, name FROM departments WHERE status = 'active' AND ${scope} ORDER BY name`, params)
  const categories = await sql<ScopeOption>(
    `SELECT DISTINCT category AS id, category AS name FROM fixed_assets WHERE category <> '' ORDER BY category`,
  )
  return { locations, departments, categories }
}

async function resolveScopeLabel(
  tx: { queryOne<T>(text: string, params?: unknown[]): Promise<T | null> },
  scopeType: VerificationScope,
  scopeId: string,
) {
  if (scopeType === 'category') return scopeId
  if (scopeType === 'location') {
    const row = await tx.queryOne<{ name: string }>(`SELECT name FROM locations WHERE id = $1`, [scopeId])
    if (!row) throw new VerificationError('Location not found.')
    return row.name
  }
  const row = await tx.queryOne<{ name: string }>(`SELECT name FROM departments WHERE id = $1`, [scopeId])
  if (!row) throw new VerificationError('Department not found.')
  return row.name
}

export async function createVerificationRound(
  ctx: SessionContext,
  input: { scopeType: VerificationScope; scopeId: string; periodStart: string; periodEnd: string; notes: string | null },
) {
  return transaction(async (tx) => {
    const scopeLabel = await resolveScopeLabel(tx, input.scopeType, input.scopeId)
    let reference: string
    do {
      reference = `VER-${new Date().getFullYear()}-${newId('ver').slice(-6).toUpperCase()}`
    } while (await tx.queryOne<{ id: string }>(`SELECT id FROM verification_rounds WHERE reference = $1`, [reference]))

    const id = newId('ver')
    const timestamp = now()
    await tx.query(
      `INSERT INTO verification_rounds
        (id, reference, scope_type, scope_id, scope_label, period_start, period_end, status,
         created_by, created_at, notes, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'counting',$8,$9,$10,$9)`,
      [id, reference, input.scopeType, input.scopeId, scopeLabel, input.periodStart, input.periodEnd, ctx.user.id, timestamp, input.notes],
    )

    const lines: {
      assetId: string | null
      itemId: string | null
      locationId: string | null
      expectedQuantity: number
    }[] = []

    if (input.scopeType === 'location') {
      const assets = await tx.query<{ id: string; locationId: string }>(
        `SELECT id, location_id AS \`locationId\` FROM fixed_assets
         WHERE location_id = $1 AND status NOT IN ('disposed','written_off_lost')`,
        [input.scopeId],
      )
      lines.push(...assets.map((asset) => ({ assetId: asset.id, itemId: null, locationId: asset.locationId, expectedQuantity: 1 })))
      const balances = await tx.query<{ itemId: string; locationId: string; onHandQuantity: number }>(
        `SELECT item_id AS \`itemId\`, location_id AS \`locationId\`, on_hand_quantity AS \`onHandQuantity\`
         FROM stock_balances WHERE location_id = $1 AND on_hand_quantity > 0`,
        [input.scopeId],
      )
      lines.push(
        ...balances.map((balance) => ({
          assetId: null,
          itemId: balance.itemId,
          locationId: balance.locationId,
          expectedQuantity: Number(balance.onHandQuantity),
        })),
      )
    } else if (input.scopeType === 'department') {
      const assets = await tx.query<{ id: string; locationId: string | null }>(
        `SELECT id, location_id AS \`locationId\` FROM fixed_assets
         WHERE department_id = $1 AND status NOT IN ('disposed','written_off_lost')`,
        [input.scopeId],
      )
      lines.push(...assets.map((asset) => ({ assetId: asset.id, itemId: null, locationId: asset.locationId, expectedQuantity: 1 })))
    } else {
      const assets = await tx.query<{ id: string; locationId: string | null }>(
        `SELECT id, location_id AS \`locationId\` FROM fixed_assets
         WHERE category = $1 AND status NOT IN ('disposed','written_off_lost')`,
        [input.scopeId],
      )
      lines.push(...assets.map((asset) => ({ assetId: asset.id, itemId: null, locationId: asset.locationId, expectedQuantity: 1 })))
    }

    if (lines.length === 0) throw new VerificationError('No assets or stock were found for that scope.')

    for (const line of lines) {
      await tx.query(
        `INSERT INTO verification_lines
          (id, round_id, asset_id, item_id, location_id, expected_quantity, result)
         VALUES ($1,$2,$3,$4,$5,$6,'pending')`,
        [newId('vln'), id, line.assetId, line.itemId, line.locationId, line.expectedQuantity],
      )
    }

    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'VERIFICATION_CREATED',
        entityType: 'verification_round',
        entityId: id,
        newValue: { reference, scopeType: input.scopeType, scopeLabel, lineCount: lines.length },
      },
      tx.query,
    )
    return { id, reference, lineCount: lines.length }
  })
}

export async function countVerificationLine(
  ctx: SessionContext,
  lineId: string,
  input: { countedQuantity: number | null; wrongLocation: boolean; notes: string | null },
) {
  return transaction(async (tx) => {
    const line = await tx.queryOne<{
      id: string
      roundId: string
      status: string
      expectedQuantity: number
      assetId: string | null
      itemId: string | null
    }>(
      `SELECT l.id, l.round_id AS \`roundId\`, v.status, l.expected_quantity AS \`expectedQuantity\`,
              l.asset_id AS \`assetId\`, l.item_id AS \`itemId\`
       FROM verification_lines l JOIN verification_rounds v ON v.id = l.round_id
       WHERE l.id = $1 FOR UPDATE`,
      [lineId],
    )
    if (!line) throw new VerificationError('Verification line not found.')
    if (line.status !== 'counting') throw new VerificationError('This verification round is no longer open for counting.')

    let result: VerificationResult
    if (input.wrongLocation) result = 'wrong_location'
    else if (input.countedQuantity === null || input.countedQuantity === 0) result = 'not_found'
    else if (input.countedQuantity === Number(line.expectedQuantity)) result = 'matched'
    else result = 'variance'

    const timestamp = now()
    await tx.query(
      `UPDATE verification_lines
       SET counted_quantity = $1, result = $2, notes = COALESCE($3, notes), counted_by = $4, counted_at = $5
       WHERE id = $6`,
      [input.countedQuantity, result, input.notes, ctx.user.id, timestamp, line.id],
    )
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'VERIFICATION_COUNTED',
        entityType: 'verification_line',
        entityId: line.id,
        newValue: { countedQuantity: input.countedQuantity, result, notes: input.notes },
      },
      tx.query,
    )
    return { result }
  })
}

async function notifyAuthority(tx: SqlRunner, input: { title: string; body: string; entityId: string }) {
  const approvers = await tx.query<{ id: string }>(
    `SELECT id FROM users WHERE status = 'active' AND role_id = 'approving_authority'`,
  )
  await notifyUsers(tx, approvers.map((row: { id: string }) => row.id), {
    type: 'asset_verification',
    title: input.title,
    body: input.body,
    entityType: 'verification_round',
    entityId: input.entityId,
  })
}

export async function reconcileVerificationRound(ctx: SessionContext, id: string, notes: string | null) {
  return transaction(async (tx) => {
    const round = await tx.queryOne<VerificationRound>(
      `SELECT ${ROUND_COLS()} FROM verification_rounds v ${ROUND_JOINS} WHERE v.id = $1 FOR UPDATE`,
      [id],
    )
    if (!round) throw new VerificationError('Verification round not found.')
    if (round.status !== 'counting') throw new VerificationError('Only rounds in counting can be reconciled.')
    const pending = await tx.queryOne<{ n: number }>(
      `SELECT count(*) AS n FROM verification_lines WHERE round_id = $1 AND result = 'pending'`,
      [id],
    )
    if (Number(pending?.n ?? 0) > 0) throw new VerificationError('Record a count for every line before reconciling.')
    const timestamp = now()
    await tx.query(
      `UPDATE verification_rounds
       SET status = 'reconciled', reconciled_by = $1, reconciled_at = $2,
           notes = COALESCE($3, notes), updated_at = $2 WHERE id = $4`,
      [ctx.user.id, timestamp, notes, id],
    )
    await notifyAuthority(tx, {
      title: `Verification ${round.reference} ready for approval`,
      body: `${round.scopeLabel}: ${round.lineCount} line(s), ${round.varianceCount} variance(s) to review.`,
      entityId: id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'VERIFICATION_RECONCILED',
        entityType: 'verification_round',
        entityId: id,
        oldValue: { status: round.status },
        newValue: { status: 'reconciled', lineCount: round.lineCount, varianceCount: round.varianceCount },
      },
      tx.query,
    )
    return round
  })
}

export async function lockVerificationRound(ctx: SessionContext, id: string, comments: string) {
  return transaction(async (tx) => {
    const round = await tx.queryOne<VerificationRound>(
      `SELECT ${ROUND_COLS()} FROM verification_rounds v ${ROUND_JOINS} WHERE v.id = $1 FOR UPDATE`,
      [id],
    )
    if (!round) throw new VerificationError('Verification round not found.')
    if (round.status !== 'reconciled') throw new VerificationError('The round must be reconciled before it is locked.')
    if (round.createdBy === ctx.user.id) throw new VerificationError('You cannot approve a verification round you created.')
    const timestamp = now()
    await tx.query(
      `UPDATE verification_rounds
       SET status = 'locked', approved_by = $1, approved_at = $2,
           notes = COALESCE($3, notes), updated_at = $2 WHERE id = $4`,
      [ctx.user.id, timestamp, comments, id],
    )
    await notifyUsers(tx, [round.createdBy], {
      type: 'asset_verification',
      title: `Verification ${round.reference} locked`,
      body: `${round.scopeLabel} was approved and locked by the Approving Authority. ${comments}`,
      entityType: 'verification_round',
      entityId: id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'VERIFICATION_LOCKED',
        entityType: 'verification_round',
        entityId: id,
        oldValue: { status: round.status },
        newValue: { status: 'locked', comments },
      },
      tx.query,
    )
    return round
  })
}
