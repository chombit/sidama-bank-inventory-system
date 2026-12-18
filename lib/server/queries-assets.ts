import 'server-only'
import type { AssetCondition, AssetEvent, AssetStatus, FixedAsset } from '@/lib/types'
import { can } from './access'
import { writeAudit } from './audit'
import { newId, now, sql, sqlOne, transaction, type SqlRunner } from './db'
import type { SessionContext } from './session'
import { capitalizeFixedAsset } from './queries-finance'
import { notifyUsers } from './notifications'

function branchScope(ctx: SessionContext, column: string, params: unknown[]) {
  if (can(ctx, 'scope.all_branches')) return 'TRUE'
  params.push(ctx.user.branchId)
  return `${column} = $${params.length}`
}

/** Department heads only see assets belonging to their department. */
function assetScope(ctx: SessionContext, alias: string, params: unknown[]) {
  if (!can(ctx, 'scope.all_branches') && can(ctx, 'scope.department') && ctx.user.departmentId) {
    params.push(ctx.user.departmentId)
    return `${alias}.department_id = $${params.length}`
  }
  return branchScope(ctx, `${alias}.branch_id`, params)
}

const ASSET_COLS = (t = 'a') =>
  `${t}.id, ${t}.asset_code AS \`assetCode\`, ${t}.item_id AS \`itemId\`, i.item_code AS \`itemCode\`,
   ${t}.grv_id AS \`grvId\`, grv.grv_number AS \`grvNumber\`, ${t}.name, ${t}.description,
   ${t}.category, ${t}.make_model AS \`makeModel\`, ${t}.serial_number AS \`serialNumber\`,
   ${t}.acquisition_date AS \`acquisitionDate\`, ${t}.acquisition_cost AS \`acquisitionCost\`,
   ${t}.condition_status AS \`conditionStatus\`, ${t}.status,
   ${t}.branch_id AS \`branchId\`, b.name AS \`branchName\`,
   ${t}.department_id AS \`departmentId\`, d.name AS \`departmentName\`,
   ${t}.location_id AS \`locationId\`, l.name AS \`locationName\`,
   ${t}.custodian_user_id AS \`custodianUserId\`, ${t}.custodian_name AS \`custodianName\`,
   ${t}.custody_assigned_by AS \`custodyAssignedBy\`, assigner.full_name AS \`custodyAssignedByName\`,
   ${t}.custody_assigned_at AS \`custodyAssignedAt\`,
   ${t}.custody_assignment_reason AS \`custodyAssignmentReason\`,
   ${t}.custody_assignment_reference AS \`custodyAssignmentReference\`,
   ${t}.custody_acknowledged_by AS \`custodyAcknowledgedBy\`, acknowledger.full_name AS \`custodyAcknowledgedByName\`,
   ${t}.custody_acknowledged_at AS \`custodyAcknowledgedAt\`,
   ${t}.custody_acknowledgement_reference AS \`custodyAcknowledgementReference\`,
   ${t}.notes, ${t}.created_by AS \`createdBy\`, creator.full_name AS \`createdByName\`,
   ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\``

const ASSET_JOINS = `
  LEFT JOIN items i ON i.id = a.item_id
  LEFT JOIN goods_receiving_vouchers grv ON grv.id = a.grv_id
  JOIN branches b ON b.id = a.branch_id
  LEFT JOIN departments d ON d.id = a.department_id
  LEFT JOIN locations l ON l.id = a.location_id
  JOIN users creator ON creator.id = a.created_by
  LEFT JOIN users assigner ON assigner.id = a.custody_assigned_by
  LEFT JOIN users acknowledger ON acknowledger.id = a.custody_acknowledged_by`

export async function listAssets(
  ctx: SessionContext,
  filters: { status?: string; search?: string; category?: string; custodian?: string } = {},
) {
  const params: unknown[] = []
  const clauses = [assetScope(ctx, 'a', params)]
  if (filters.status) {
    params.push(filters.status)
    clauses.push(`a.status = $${params.length}`)
  }
  if (filters.category) {
    params.push(filters.category)
    clauses.push(`a.category = $${params.length}`)
  }
  if (filters.custodian) {
    params.push(`%${filters.custodian}%`)
    clauses.push(`(a.custodian_name LIKE $${params.length} OR a.custodian_user_id = $${params.length})`)
  }
  if (filters.search) {
    params.push(`%${filters.search}%`)
    const n = params.length
    clauses.push(
      `(a.asset_code LIKE $${n} OR a.name LIKE $${n} OR a.serial_number LIKE $${n} OR a.category LIKE $${n}
        OR a.custodian_name LIKE $${n} OR a.make_model LIKE $${n})`,
    )
  }

  return sql<FixedAsset>(
    `SELECT ${ASSET_COLS()} FROM fixed_assets a ${ASSET_JOINS}
     WHERE ${clauses.join(' AND ')}
     ORDER BY a.asset_code DESC`,
    params,
  )
}

export async function findAsset(id: string) {
  return sqlOne<FixedAsset>(`SELECT ${ASSET_COLS()} FROM fixed_assets a ${ASSET_JOINS} WHERE a.id = $1`, [id])
}

export async function assetHistory(assetId: string) {
  return sql<AssetEvent>(
    `SELECT e.id, e.asset_id AS \`assetId\`, e.event_type AS \`eventType\`,
            e.from_user_id AS \`fromUserId\`, fu.full_name AS \`fromName\`,
            e.to_user_id AS \`toUserId\`, e.to_name AS \`toName\`,
            e.to_employee_number AS \`toEmployeeNumber\`,
            e.department_id AS \`departmentId\`, d.name AS \`departmentName\`,
            e.location_id AS \`locationId\`, l.name AS \`locationName\`,
            e.condition_status AS \`conditionStatus\`,
            e.acknowledgement_reference AS \`acknowledgementReference\`,
            e.reference_type AS \`referenceType\`, e.reference_id AS \`referenceId\`,
            e.details, e.performed_by AS \`performedBy\`, u.full_name AS \`performedByName\`,
            e.performed_at AS \`performedAt\`
     FROM asset_events e
     LEFT JOIN users fu ON fu.id = e.from_user_id
     LEFT JOIN users u ON u.id = e.performed_by
     LEFT JOIN departments d ON d.id = e.department_id
     LEFT JOIN locations l ON l.id = e.location_id
     WHERE e.asset_id = $1
     ORDER BY e.performed_at DESC, e.id DESC`,
    [assetId],
  )
}

export function assetCategories() {
  return sql<{ category: string }>(
    `SELECT DISTINCT category FROM fixed_assets WHERE category <> '' ORDER BY category`,
  )
}

export async function assetStatusCounts(ctx: SessionContext) {
  const params: unknown[] = []
  const rows = await sql<{ status: AssetStatus; n: number }>(
    `SELECT a.status, count(*)::int AS n FROM fixed_assets a
     WHERE ${assetScope(ctx, 'a', params)} GROUP BY a.status`,
    params,
  )
  return Object.fromEntries(rows.map((row) => [row.status, row.n])) as Partial<Record<AssetStatus, number>>
}

/** Active users who can take custody of an asset. */
export function assetCustodianOptions(ctx: SessionContext) {
  const params: unknown[] = []
  return sql<{ id: string; fullName: string; branchId: string; departmentId: string | null }>(
    `SELECT u.id, u.full_name AS \`fullName\`, u.branch_id AS \`branchId\`, u.department_id AS \`departmentId\`
     FROM users u WHERE u.status = 'active' AND ${branchScope(ctx, 'u.branch_id', params)}
     ORDER BY u.full_name`,
    params,
  )
}

export function assetLocationOptions(ctx: SessionContext) {
  const params: unknown[] = []
  return sql<{ id: string; name: string; branchId: string }>(
    `SELECT l.id, l.name, l.branch_id AS \`branchId\` FROM locations l
     WHERE l.status = 'active' AND ${branchScope(ctx, 'l.branch_id', params)} ORDER BY l.name`,
    params,
  )
}

async function nextAssetCode(tx: SqlRunner) {
  const year = new Date().getFullYear()
  const prefix = `AST-${year}-`
  const row = await tx.queryOne<{ lastCode: string | null }>(
    `SELECT asset_code AS \`lastCode\` FROM fixed_assets
     WHERE asset_code LIKE $1 ORDER BY asset_code DESC LIMIT 1`,
    [`${prefix}%`],
  )
  const match = row?.lastCode?.match(/AST-\d{4}-(\d+)$/)
  const next = match ? Number.parseInt(match[1], 10) + 1 : 1
  return `${prefix}${String(next).padStart(5, '0')}`
}

export class AssetError extends Error {}

export interface CreateAssetInput {
  name: string
  description: string | null
  category: string
  makeModel: string | null
  serialNumber: string | null
  acquisitionDate: string | null
  acquisitionCost: number
  conditionStatus: AssetCondition
  branchId: string
  departmentId: string | null
  locationId: string | null
  itemId: string | null
  grvId: string | null
  notes: string | null
  custodianUserId?: string | null
  custodianName?: string | null
  acknowledgementReference?: string | null
}

export async function createFixedAsset(ctx: SessionContext, input: CreateAssetInput) {
  return transaction(async (tx) => {
    const id = newId('ast')
    const assetCode = await nextAssetCode(tx)
    const timestamp = now()
    const assigned = Boolean(input.custodianUserId || input.custodianName)
    await tx.query(
      `INSERT INTO fixed_assets
        (id, asset_code, item_id, grv_id, name, description, category, make_model, serial_number,
         acquisition_date, acquisition_cost, condition_status, status, branch_id, department_id,
         location_id, custodian_user_id, custodian_name, notes, created_by, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$21)`,
      [
        id,
        assetCode,
        input.itemId,
        input.grvId,
        input.name,
        input.description,
        input.category,
        input.makeModel,
        input.serialNumber,
        input.acquisitionDate,
        input.acquisitionCost,
        input.conditionStatus,
        assigned ? 'assigned' : 'in_stock',
        input.branchId,
        input.departmentId,
        input.locationId,
        input.custodianUserId ?? null,
        input.custodianName ?? null,
        input.notes,
        ctx.user.id,
        timestamp,
      ],
    )
    await tx.query(
      `INSERT INTO asset_events
        (asset_id, event_type, to_user_id, to_name, department_id, location_id, condition_status,
         acknowledgement_reference, details, performed_by, performed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        id,
        assigned ? 'assigned' : 'registered',
        input.custodianUserId ?? null,
        input.custodianName ?? null,
        input.departmentId,
        input.locationId,
        input.conditionStatus,
        input.acknowledgementReference ?? null,
        assigned ? 'Asset registered and assigned on receipt.' : 'Asset registered in the fixed asset register.',
        ctx.user.id,
        timestamp,
      ],
    )
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'CREATE',
        entityType: 'fixed_asset',
        entityId: id,
        newValue: { assetCode, name: input.name, category: input.category, status: assigned ? 'assigned' : 'in_stock' },
      },
      tx.query,
    )
    await capitalizeFixedAsset(tx, ctx, {
      assetId: id,
      grvId: input.grvId,
      grvItemId: null,
      acquisitionCost: Number(input.acquisitionCost),
      acquisitionDate: input.acquisitionDate,
      category: input.category,
      sourceType: input.grvId ? 'grv' : 'asset_registration',
      sourceId: input.grvId ? `${input.grvId}:${id}` : id,
    })
    return { id, assetCode }
  })
}

/**
 * Place an in-stock asset into the intended employee's custody as PENDING.
 * Custody is not final until the employee personally acknowledges receipt.
 */
export async function assignAsset(
  ctx: SessionContext,
  input: {
    assetId: string
    toUserId: string
    toName: string
    employeeNumber: string | null
    departmentId: string
    locationId: string
    conditionStatus: AssetCondition
    assignmentReason: string
    assignmentReference: string | null
    notes: string | null
  },
) {
  return transaction(async (tx) => {
    const asset = await tx.queryOne<{
      id: string
      assetCode: string
      status: AssetStatus
      branchId: string
      locationId: string | null
      custodianUserId: string | null
    }>(
      `SELECT id, asset_code AS \`assetCode\`, status, branch_id AS \`branchId\`,
              location_id AS \`locationId\`, custodian_user_id AS \`custodianUserId\`
       FROM fixed_assets WHERE id = $1 FOR UPDATE`,
      [input.assetId],
    )
    if (!asset) throw new AssetError('Asset not found.')
    if (asset.status !== 'in_stock' || asset.custodianUserId) {
      throw new AssetError('Only available assets held in store can be assigned. Use a transfer for assets already in custody.')
    }
    if (!can(ctx, 'scope.all_branches') && asset.branchId !== ctx.user.branchId) {
      throw new AssetError('This asset belongs to another branch.')
    }

    const target = await tx.queryOne<{ id: string; fullName: string; branchId: string; status: string }>(
      `SELECT id, full_name AS \`fullName\`, branch_id AS \`branchId\`, status FROM users WHERE id = $1`,
      [input.toUserId],
    )
    if (!target || target.status !== 'active') throw new AssetError('Select an active employee.')
    if (target.branchId !== asset.branchId) {
      throw new AssetError('The employee must belong to the asset’s branch.')
    }

    const department = await tx.queryOne<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS \`branchId\` FROM departments WHERE id = $1`,
      [input.departmentId],
    )
    if (!department || department.branchId !== asset.branchId) {
      throw new AssetError('Select a department in the asset’s branch.')
    }

    const location = await tx.queryOne<{ id: string; branchId: string; custodianUserId: string | null; status: string }>(
      `SELECT id, branch_id AS \`branchId\`, custodian_user_id AS \`custodianUserId\`, status
       FROM locations WHERE id = $1`,
      [input.locationId],
    )
    if (!location || location.status !== 'active' || location.branchId !== asset.branchId) {
      throw new AssetError('Select an active location in the asset’s branch.')
    }
    if (can(ctx, 'scope.own_locations') && location.custodianUserId !== ctx.user.id) {
      throw new AssetError('You can only assign assets from locations in your custody.')
    }

    const timestamp = now()
    await tx.query(
      `UPDATE fixed_assets
       SET status = 'pending_acknowledgement', custodian_user_id = $1, custodian_name = $2,
           department_id = $3, location_id = $4, condition_status = $5,
           custody_assigned_by = $6, custody_assigned_at = $7, custody_assignment_reason = $8,
           custody_assignment_reference = $9, custody_acknowledged_by = NULL,
           custody_acknowledged_at = NULL, custody_acknowledgement_reference = NULL,
           notes = COALESCE($10, notes), updated_at = $7
       WHERE id = $11`,
      [
        target.id,
        target.fullName,
        input.departmentId,
        input.locationId,
        input.conditionStatus,
        ctx.user.id,
        timestamp,
        input.assignmentReason,
        input.assignmentReference,
        input.notes,
        asset.id,
      ],
    )
    await tx.query(
      `INSERT INTO asset_events
        (asset_id, event_type, to_user_id, to_name, to_employee_number, department_id, location_id,
         condition_status, reference_type, reference_id, details, performed_by, performed_at)
       VALUES ($1,'assignment_pending_acknowledgement',$2,$3,$4,$5,$6,$7,'asset_assignment',$8,$9,$10,$11)`,
      [
        asset.id,
        target.id,
        target.fullName,
        input.employeeNumber,
        input.departmentId,
        input.locationId,
        input.conditionStatus,
        asset.id,
        `${input.assignmentReason}${input.assignmentReference ? ` (Ref: ${input.assignmentReference})` : ''}`,
        ctx.user.id,
        timestamp,
      ],
    )
    await notifyUsers(tx, [target.id], {
      type: 'asset_assignment',
      title: `Asset ${asset.assetCode} awaiting your acknowledgement`,
      body: 'A fixed asset has been assigned to you. Open My assets and confirm receipt before it is treated as your custody.',
      entityType: 'fixed_asset',
      entityId: asset.id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'ASSET_ASSIGNED',
        entityType: 'fixed_asset',
        entityId: asset.id,
        oldValue: { status: asset.status, custodian: null },
        newValue: {
          status: 'pending_acknowledgement',
          intendedCustodian: target.fullName,
          intendedCustodianId: target.id,
          acknowledgementPending: true,
          reason: input.assignmentReason,
          reference: input.assignmentReference,
        },
      },
      tx.query,
    )
    return { assetCode: asset.assetCode }
  })
}

/** Employee-only acknowledgement of a pending direct assignment. */
export async function acknowledgeAssetAssignment(
  ctx: SessionContext,
  input: { assetId: string; reference: string | null; comments: string | null },
) {
  return transaction(async (tx) => {
    const asset = await tx.queryOne<{
      id: string
      assetCode: string
      name: string
      itemId: string | null
      serialNumber: string | null
      status: AssetStatus
      custodianUserId: string | null
      custodianName: string | null
      departmentId: string | null
      locationId: string | null
      custodyAcknowledgedAt: string | null
    }>(
      `SELECT id, asset_code AS \`assetCode\`, name, item_id AS \`itemId\`,
              serial_number AS \`serialNumber\`, status,
              custodian_user_id AS \`custodianUserId\`, custodian_name AS \`custodianName\`,
              department_id AS \`departmentId\`, location_id AS \`locationId\`,
              custody_acknowledged_at AS \`custodyAcknowledgedAt\`
       FROM fixed_assets WHERE id = $1 FOR UPDATE`,
      [input.assetId],
    )
    if (!asset) throw new AssetError('Asset not found.')
    if (asset.custodyAcknowledgedAt) throw new AssetError('This assignment has already been acknowledged.')
    if (asset.status !== 'pending_acknowledgement') {
      throw new AssetError('This asset is not awaiting employee acknowledgement.')
    }
    if (asset.custodianUserId !== ctx.user.id) {
      throw new AssetError('Only the employee named as the intended custodian can acknowledge this assignment.')
    }

    const timestamp = now()
    await tx.query(
      `UPDATE fixed_assets
       SET status = 'assigned', custody_acknowledged_by = $1, custody_acknowledged_at = $2,
           custody_acknowledgement_reference = $3, updated_at = $2
       WHERE id = $4 AND status = 'pending_acknowledgement' AND custody_acknowledged_at IS NULL`,
      [ctx.user.id, timestamp, input.reference, asset.id],
    )

    await tx.query(
      `INSERT INTO asset_events
        (asset_id, event_type, to_user_id, to_name, department_id, location_id, acknowledgement_reference,
         reference_type, reference_id, details, performed_by, performed_at)
       VALUES ($1,'assignment_acknowledged',$2,$3,$4,$5,$6,'asset_assignment',$7,$8,$2,$9)`,
      [
        asset.id,
        ctx.user.id,
        ctx.user.fullName,
        asset.departmentId,
        asset.locationId,
        input.reference,
        asset.id,
        input.comments ?? 'Employee acknowledged receipt of the assigned fixed asset.',
        timestamp,
      ],
    )

    if (asset.serialNumber) {
      await tx.query(
        `UPDATE item_serial_numbers
         SET status = 'issued', current_user_id = $1, current_location_id = NULL,
             issue_date = $2, updated_at = $3
         WHERE item_id = $4 AND serial_number = $5`,
        [ctx.user.id, timestamp.slice(0, 10), timestamp, asset.itemId, asset.serialNumber],
      )
    }

    await tx.query(
      `UPDATE notifications SET read_at = $1
       WHERE user_id = $2 AND type = 'asset_assignment' AND entity_type = 'fixed_asset'
         AND entity_id = $3 AND read_at IS NULL`,
      [timestamp, ctx.user.id, asset.id],
    )
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'ACKNOWLEDGEMENT_RECORDED',
        entityType: 'fixed_asset',
        entityId: asset.id,
        oldValue: { status: 'pending_acknowledgement', custodyAcknowledgedAt: null },
        newValue: {
          status: 'assigned',
          acknowledgedBy: ctx.user.id,
          acknowledgedByName: ctx.user.fullName,
          acknowledgedAt: timestamp,
          acknowledgementReference: input.reference,
          comments: input.comments,
          serialNumber: asset.serialNumber,
        },
      },
      tx.query,
    )
    return { assetCode: asset.assetCode, custodianName: asset.custodianName }
  })
}

export function listMyAssets(userId: string) {
  return sql<FixedAsset>(
    `SELECT ${ASSET_COLS()} FROM fixed_assets a ${ASSET_JOINS}
     WHERE a.custodian_user_id = $1
       AND a.status IN ('pending_acknowledgement', 'assigned')
     ORDER BY a.status = 'pending_acknowledgement' DESC, a.updated_at DESC`,
    [userId],
  )
}

export async function pendingAssetAcknowledgementCount(userId: string) {
  const row = await sqlOne<{ count: number }>(
    `SELECT count(*) AS count FROM fixed_assets
     WHERE custodian_user_id = $1 AND status = 'pending_acknowledgement'`,
    [userId],
  )
  return Number(row?.count ?? 0)
}

/** Return an asset from a clearance to store custody. */
export async function returnAssetToStore(
  tx: SqlRunner,
  input: {
    assetId: string
    conditionStatus: AssetCondition
    acknowledgementReference: string | null
    notes: string | null
    performedBy: string
    referenceId: string | null
  },
) {
  const asset = await tx.queryOne<{ id: string; asset_code: string; custodian_user_id: string | null; custodian_name: string | null }>(
    `SELECT id, asset_code, custodian_user_id, custodian_name FROM fixed_assets WHERE id = $1 FOR UPDATE`,
    [input.assetId],
  )
  if (!asset) throw new AssetError('Asset not found.')
  const timestamp = now()
  await tx.query(
    `UPDATE fixed_assets
     SET status = 'in_stock', custodian_user_id = NULL, custodian_name = NULL, department_id = NULL,
         condition_status = $1, notes = COALESCE($2, notes), updated_at = $3
     WHERE id = $4`,
    [input.conditionStatus, input.notes, timestamp, asset.id],
  )
  await tx.query(
    `INSERT INTO asset_events
      (asset_id, event_type, from_user_id, from_name, to_name, condition_status,
       acknowledgement_reference, reference_type, reference_id, details, performed_by, performed_at)
     VALUES ($1,'returned',$2,$3,'Store custody',$4,$5,'clearance',$6,$7,$8,$9)`,
    [
      asset.id,
      asset.custodian_user_id,
      asset.custodian_name,
      input.conditionStatus,
      input.acknowledgementReference,
      input.referenceId,
      input.notes ?? 'Asset returned to store during clearance.',
      input.performedBy,
      timestamp,
    ],
  )
  return asset
}

/** Shared validation used by actions: asset must remain in a state that allows the operation. */
export const ASSET_BLOCKED_STATUSES: AssetStatus[] = ['reported_missing', 'written_off_lost', 'disposed']

/** Reject mutations on assets outside the caller's branch scope. */
export async function assertAssetBranchAccess(tx: SqlRunner, ctx: SessionContext, assetId: string) {
  if (can(ctx, 'scope.all_branches')) return
  const row = await tx.queryOne<{ branchId: string }>(
    `SELECT branch_id AS \`branchId\` FROM fixed_assets WHERE id = $1`,
    [assetId],
  )
  if (!row) throw new AssetError('Asset not found.')
  if (row.branchId !== ctx.user.branchId) throw new AssetError('This asset belongs to another branch.')
}
