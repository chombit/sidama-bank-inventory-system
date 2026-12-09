import 'server-only'
import type { AssetCondition, AssetEvent, AssetStatus, FixedAsset } from '@/lib/types'
import { can } from './access'
import { writeAudit } from './audit'
import { newId, now, sql, sqlOne, transaction, type SqlRunner } from './db'
import type { SessionContext } from './session'

function branchScope(ctx: SessionContext, column: string, params: unknown[]) {
  if (can(ctx, 'scope.all_branches')) return 'TRUE'
  params.push(ctx.user.branchId)
  return `${column} = $${params.length}`
}

/** Department heads only see assets belonging to their department. */
function assetScope(ctx: SessionContext, alias: string, params: unknown[]) {
  if (!can(ctx, 'scope.all_branches') && ctx.user.roleId === 'department_head' && ctx.user.departmentId) {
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
   ${t}.notes, ${t}.created_by AS \`createdBy\`, creator.full_name AS \`createdByName\`,
   ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\``

const ASSET_JOINS = `
  LEFT JOIN items i ON i.id = a.item_id
  LEFT JOIN goods_receiving_vouchers grv ON grv.id = a.grv_id
  JOIN branches b ON b.id = a.branch_id
  LEFT JOIN departments d ON d.id = a.department_id
  LEFT JOIN locations l ON l.id = a.location_id
  JOIN users creator ON creator.id = a.created_by`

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
    return { id, assetCode }
  })
}

export async function assignAsset(
  ctx: SessionContext,
  input: {
    assetId: string
    toUserId: string
    toName: string
    employeeNumber: string | null
    departmentId: string
    locationId: string | null
    conditionStatus: AssetCondition
    acknowledgementReference: string | null
    notes: string | null
  },
) {
  return transaction(async (tx) => {
    const asset = await tx.queryOne<FixedAsset>(
      `SELECT ${ASSET_COLS()} FROM fixed_assets a ${ASSET_JOINS} WHERE a.id = $1 FOR UPDATE`,
      [input.assetId],
    )
    if (!asset) throw new AssetError('Asset not found.')
    if (asset.status !== 'in_stock') {
      throw new AssetError('Only assets held in store can be assigned. Use a transfer for assets already in custody.')
    }
    const timestamp = now()
    await tx.query(
      `UPDATE fixed_assets
       SET status = 'assigned', custodian_user_id = $1, custodian_name = $2, department_id = $3,
           location_id = $4, condition_status = $5, notes = COALESCE($6, notes), updated_at = $7
       WHERE id = $8`,
      [
        input.toUserId,
        input.toName,
        input.departmentId,
        input.locationId,
        input.conditionStatus,
        input.notes,
        timestamp,
        asset.id,
      ],
    )
    await tx.query(
      `INSERT INTO asset_events
        (asset_id, event_type, to_user_id, to_name, to_employee_number, department_id, location_id,
         condition_status, acknowledgement_reference, details, performed_by, performed_at)
       VALUES ($1,'assigned',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        asset.id,
        input.toUserId,
        input.toName,
        input.employeeNumber,
        input.departmentId,
        input.locationId,
        input.conditionStatus,
        input.acknowledgementReference,
        input.notes ?? 'Asset assigned to custodian.',
        ctx.user.id,
        timestamp,
      ],
    )
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'UPDATE',
        entityType: 'fixed_asset',
        entityId: asset.id,
        oldValue: { status: asset.status, custodian: asset.custodianName },
        newValue: { status: 'assigned', custodian: input.toName, acknowledgement: input.acknowledgementReference },
      },
      tx.query,
    )
    return { assetCode: asset.assetCode }
  })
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
