import 'server-only'
import type {
  AssetCondition,
  Clearance,
  ClearanceItem,
  ClearanceKind,
  ClearanceStatus,
  ClearanceWithItems,
} from '@/lib/types'
import { can } from './access'
import { writeAudit } from './audit'
import { newId, now, sql, sqlOne, transaction, type SqlRunner } from './db'
import { notifyUsers } from './notifications'
import { returnAssetToStore } from './queries-assets'
import type { SessionContext } from './session'

function branchScope(ctx: SessionContext, column: string, params: unknown[]) {
  if (can(ctx, 'scope.all_branches')) return 'TRUE'
  params.push(ctx.user.branchId)
  return `${column} = $${params.length}`
}

const CLEARANCE_COLS = (t = 'c') =>
  `${t}.id, ${t}.reference, ${t}.kind, ${t}.employee_user_id AS \`employeeUserId\`, ${t}.employee_name AS \`employeeName\`,
   ${t}.employee_number AS \`employeeNumber\`, ${t}.department_id AS \`departmentId\`, d.name AS \`departmentName\`,
   ${t}.new_department_id AS \`newDepartmentId\`, nd.name AS \`newDepartmentName\`, ${t}.status,
   ${t}.initiated_by AS \`initiatedBy\`, iu.full_name AS \`initiatedByName\`, ${t}.initiated_at AS \`initiatedAt\`,
   ${t}.completed_by AS \`completedBy\`, cu.full_name AS \`completedByName\`, ${t}.completed_at AS \`completedAt\`,
   ${t}.new_department_approved_by AS \`newDepartmentApprovedBy\`, au.full_name AS \`newDepartmentApprovedByName\`,
   ${t}.new_department_approved_at AS \`newDepartmentApprovedAt\`,
   ${t}.evidence_reference AS \`evidenceReference\`, ${t}.notes,
   ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\``

const CLEARANCE_JOINS = `
  JOIN departments d ON d.id = c.department_id
  LEFT JOIN departments nd ON nd.id = c.new_department_id
  JOIN users iu ON iu.id = c.initiated_by
  LEFT JOIN users cu ON cu.id = c.completed_by
  LEFT JOIN users au ON au.id = c.new_department_approved_by`

export async function listClearances(ctx: SessionContext, filters: { status?: string; kind?: string; search?: string } = {}) {
  const params: unknown[] = []
  const clauses = [branchScope(ctx, 'd.branch_id', params)]
  if (filters.status) {
    params.push(filters.status)
    clauses.push(`c.status = $${params.length}`)
  }
  if (filters.kind) {
    params.push(filters.kind)
    clauses.push(`c.kind = $${params.length}`)
  }
  if (filters.search) {
    params.push(`%${filters.search}%`)
    const n = params.length
    clauses.push(`(c.reference LIKE $${n} OR c.employee_name LIKE $${n} OR c.employee_number LIKE $${n})`)
  }
  return sql<Clearance>(
    `SELECT ${CLEARANCE_COLS()} FROM clearances c ${CLEARANCE_JOINS}
     WHERE ${clauses.join(' AND ')} ORDER BY c.initiated_at DESC`,
    params,
  )
}

export function findClearance(id: string) {
  return sqlOne<Clearance>(`SELECT ${CLEARANCE_COLS()} FROM clearances c ${CLEARANCE_JOINS} WHERE c.id = $1`, [id])
}

export async function findClearanceWithItems(id: string): Promise<ClearanceWithItems | null> {
  const clearance = await findClearance(id)
  if (!clearance) return null
  const items = await sql<ClearanceItem>(
    `SELECT ci.id, ci.clearance_id AS \`clearanceId\`, ci.asset_id AS \`assetId\`, a.asset_code AS \`assetCode\`,
            a.name AS \`assetName\`, ci.item_id AS \`itemId\`, i.item_code AS \`itemCode\`, i.name AS \`itemName\`,
            ci.expected_quantity AS \`expectedQuantity\`, ci.returned_quantity AS \`returnedQuantity\`,
            ci.decision, ci.status, ci.return_id AS \`returnId\`, ci.notes, ci.updated_at AS \`updatedAt\`
     FROM clearance_items ci
     LEFT JOIN fixed_assets a ON a.id = ci.asset_id
     LEFT JOIN items i ON i.id = ci.item_id
     WHERE ci.clearance_id = $1
     ORDER BY a.asset_code, i.item_code`,
    [id],
  )
  return { ...clearance, items }
}

export class ClearanceError extends Error {}

export function clearanceUserOptions(ctx: SessionContext) {
  const params: unknown[] = []
  return sql<{ id: string; fullName: string; departmentId: string | null; branchId: string }>(
    `SELECT id, full_name AS \`fullName\`, department_id AS \`departmentId\`, branch_id AS \`branchId\`
     FROM users WHERE status = 'active' AND ${branchScope(ctx, 'branch_id', params)}
     ORDER BY full_name`,
    params,
  )
}

async function recomputeClearanceStatus(tx: SqlRunner, clearanceId: string) {
  const row = await tx.queryOne<{ outstanding: number; kind: ClearanceKind; status: ClearanceStatus }>(
    `SELECT (SELECT count(*) FROM clearance_items WHERE clearance_id = $1 AND status = 'outstanding') AS outstanding,
            kind, status
     FROM clearances WHERE id = $1`,
    [clearanceId],
  )
  if (!row) return
  if (row.status === 'completed' || row.status === 'not_cleared') return
  const next: ClearanceStatus = Number(row.outstanding) > 0 ? 'items_outstanding' : 'cleared'
  await tx.query(`UPDATE clearances SET status = $1, updated_at = $2 WHERE id = $3`, [next, now(), clearanceId])
}

export async function createClearance(
  ctx: SessionContext,
  input: {
    kind: ClearanceKind
    employeeUserId: string | null
    employeeName: string
    employeeNumber: string | null
    departmentId: string
    newDepartmentId: string | null
    notes: string | null
  },
) {
  return transaction(async (tx) => {
    if (input.kind === 'department_transfer' && !input.newDepartmentId) {
      throw new ClearanceError('Select the employee’s new department.')
    }
    if (input.kind === 'department_transfer' && input.newDepartmentId === input.departmentId) {
      throw new ClearanceError('The new department must differ from the current department.')
    }
    const department = await tx.queryOne<{ id: string; name: string }>(
      `SELECT id, name FROM departments WHERE id = $1 AND status = 'active'`,
      [input.departmentId],
    )
    if (!department) throw new ClearanceError('Current department not found.')

    let employeeName = input.employeeName
    if (input.employeeUserId) {
      const employee = await tx.queryOne<{ fullName: string }>(
        `SELECT full_name AS \`fullName\` FROM users WHERE id = $1`,
        [input.employeeUserId],
      )
      if (!employee) throw new ClearanceError('Employee not found.')
      employeeName = employee.fullName
    }
    if (!employeeName.trim()) throw new ClearanceError('Enter the employee name.')

    let reference: string
    do {
      reference = `CLR-${new Date().getFullYear()}-${newId('clr').slice(-6).toUpperCase()}`
    } while (await tx.queryOne<{ id: string }>(`SELECT id FROM clearances WHERE reference = $1`, [reference]))

    const id = newId('clr')
    const timestamp = now()
    await tx.query(
      `INSERT INTO clearances
        (id, reference, kind, employee_user_id, employee_name, employee_number, department_id,
         new_department_id, status, initiated_by, initiated_at, notes, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'open',$9,$10,$11,$10,$10)`,
      [
        id,
        reference,
        input.kind,
        input.employeeUserId,
        employeeName,
        input.employeeNumber,
        input.departmentId,
        input.newDepartmentId,
        ctx.user.id,
        timestamp,
        input.notes,
      ],
    )

    let itemCount = 0
    if (input.employeeUserId) {
      const assets = await tx.query<{ id: string }>(
        `SELECT id FROM fixed_assets
         WHERE custodian_user_id = $1 AND status IN ('assigned','transfer_pending','under_maintenance','reported_missing')`,
        [input.employeeUserId],
      )
      for (const asset of assets) {
        await tx.query(
          `INSERT INTO clearance_items
            (id, clearance_id, asset_id, expected_quantity, returned_quantity, decision, status, updated_at)
           VALUES ($1,$2,$3,1,0,'pending','outstanding',$4)`,
          [newId('cli'), id, asset.id, timestamp],
        )
        itemCount += 1
      }
    }

    if (itemCount > 0) {
      await tx.query(`UPDATE clearances SET status = 'items_outstanding', updated_at = $1 WHERE id = $2`, [timestamp, id])
    }

    const officers = await tx.query<{ id: string }>(
      `SELECT id FROM users WHERE status = 'active' AND role_id IN ('asset_management_officer','hr_officer')`,
    )
    await notifyUsers(tx, officers.map((row) => row.id), {
      type: 'clearance',
      title: `Clearance ${reference} opened for ${employeeName}`,
      body: `${itemCount} outstanding item(s). Record returns or retention decisions before closing the case.`,
      entityType: 'clearance',
      entityId: id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'CLEARANCE_OPENED',
        entityType: 'clearance',
        entityId: id,
        newValue: { reference, kind: input.kind, employeeName, departmentId: input.departmentId, itemCount },
      },
      tx.query,
    )
    return { id, reference, itemCount }
  })
}

export async function updateClearanceItem(
  ctx: SessionContext,
  itemId: string,
  input: {
    decision: 'returned' | 'retained'
    condition: AssetCondition | null
    acknowledgementReference: string | null
    returnedQuantity: number | null
    notes: string | null
  },
) {
  return transaction(async (tx) => {
    const item = await tx.queryOne<{
      id: string
      clearanceId: string
      kind: ClearanceKind
      assetId: string | null
      itemId: string | null
      expectedQuantity: number
      returnedQuantity: number
      status: string
    }>(
      `SELECT ci.id, ci.clearance_id AS \`clearanceId\`, c.kind, ci.asset_id AS \`assetId\`,
              ci.item_id AS \`itemId\`, ci.expected_quantity AS \`expectedQuantity\`,
              ci.returned_quantity AS \`returnedQuantity\`, ci.status
       FROM clearance_items ci JOIN clearances c ON c.id = ci.clearance_id
       WHERE ci.id = $1 FOR UPDATE`,
      [itemId],
    )
    if (!item) throw new ClearanceError('Clearance item not found.')
    if (item.status !== 'outstanding') throw new ClearanceError('This item has already been cleared.')
    if (input.decision === 'retained' && item.kind !== 'department_transfer') {
      throw new ClearanceError('Exit clearance requires every asset to be returned.')
    }

    const timestamp = now()
    if (input.decision === 'returned') {
      if (item.assetId) {
        if (!input.condition) throw new ClearanceError('Record the condition of the returned asset.')
        if (!input.acknowledgementReference?.trim()) {
          throw new ClearanceError('Record the signed acknowledgement before closing the item.')
        }
        await returnAssetToStore(tx, {
          assetId: item.assetId,
          conditionStatus: input.condition,
          acknowledgementReference: input.acknowledgementReference,
          notes: input.notes,
          performedBy: ctx.user.id,
          referenceId: item.clearanceId,
        })
        await tx.query(
          `UPDATE clearance_items SET decision = 'returned', status = 'returned', returned_quantity = expected_quantity,
             notes = COALESCE($1, notes), updated_at = $2 WHERE id = $3`,
          [input.notes, timestamp, item.id],
        )
      } else {
        const returned = input.returnedQuantity ?? item.expectedQuantity
        if (returned > item.expectedQuantity) throw new ClearanceError('Returned quantity exceeds the outstanding quantity.')
        const complete = returned >= item.expectedQuantity
        await tx.query(
          `UPDATE clearance_items SET decision = 'returned', status = $1, returned_quantity = $2,
             notes = COALESCE($3, notes), updated_at = $4 WHERE id = $5`,
          [complete ? 'returned' : 'outstanding', returned, input.notes, timestamp, item.id],
        )
      }
    } else {
      await tx.query(
        `UPDATE clearance_items SET decision = 'retained', status = 'retained',
           notes = COALESCE($1, notes), updated_at = $2 WHERE id = $3`,
        [input.notes, timestamp, item.id],
      )
    }

    await recomputeClearanceStatus(tx, item.clearanceId)
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'CLEARANCE_ITEM_UPDATED',
        entityType: 'clearance_item',
        entityId: item.id,
        newValue: { decision: input.decision, condition: input.condition, acknowledgement: input.acknowledgementReference },
      },
      tx.query,
    )
    return { clearanceId: item.clearanceId }
  })
}

export async function completeClearance(
  ctx: SessionContext,
  id: string,
  input: { evidenceReference: string; notes: string | null; notCleared: boolean },
) {
  return transaction(async (tx) => {
    const clearance = await tx.queryOne<Clearance>(
      `SELECT ${CLEARANCE_COLS()} FROM clearances c ${CLEARANCE_JOINS} WHERE c.id = $1 FOR UPDATE`,
      [id],
    )
    if (!clearance) throw new ClearanceError('Clearance case not found.')
    if (['completed', 'not_cleared'].includes(clearance.status)) throw new ClearanceError('This clearance is already closed.')
    const outstanding = await tx.queryOne<{ n: number }>(
      `SELECT count(*) AS n FROM clearance_items WHERE clearance_id = $1 AND status = 'outstanding'`,
      [id],
    )
    const exitWithOutstanding = clearance.kind === 'exit' && Number(outstanding?.n ?? 0) > 0
    if (input.notCleared || exitWithOutstanding) {
      await tx.query(
        `UPDATE clearances SET status = 'not_cleared', completed_by = $1, completed_at = $2,
           evidence_reference = COALESCE($3, evidence_reference), notes = COALESCE($4, notes), updated_at = $2
         WHERE id = $5`,
        [ctx.user.id, now(), input.evidenceReference, input.notes, id],
      )
    } else {
      await tx.query(
        `UPDATE clearances SET status = $1, completed_by = $2, completed_at = $3,
           evidence_reference = COALESCE($4, evidence_reference), notes = COALESCE($5, notes), updated_at = $3
         WHERE id = $6`,
        [clearance.kind === 'department_transfer' ? 'cleared' : 'cleared', ctx.user.id, now(), input.evidenceReference, input.notes, id],
      )
    }
    const finalStatus = input.notCleared || exitWithOutstanding ? 'not_cleared' : 'cleared'
    await notifyUsers(tx, [clearance.employeeUserId, clearance.initiatedBy], {
      type: 'clearance',
      title: `Clearance ${clearance.reference} ${finalStatus.replaceAll('_', ' ')}`,
      body: `${clearance.employeeName}: ${finalStatus === 'cleared' ? 'all items returned or retained.' : 'outstanding items remain.'}`,
      entityType: 'clearance',
      entityId: clearance.id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'CLEARANCE_COMPLETED',
        entityType: 'clearance',
        entityId: clearance.id,
        oldValue: { status: clearance.status },
        newValue: { status: finalStatus, evidenceReference: input.evidenceReference, notes: input.notes },
      },
      tx.query,
    )
    return { status: finalStatus }
  })
}

/**
 * New Department Head approval for assets retained during a department transfer.
 * Retained assets move to the new department with the same custodian.
 */
export async function approveDepartmentTransfer(ctx: SessionContext, id: string, comments: string) {
  return transaction(async (tx) => {
    const clearance = await tx.queryOne<Clearance>(
      `SELECT ${CLEARANCE_COLS()} FROM clearances c ${CLEARANCE_JOINS} WHERE c.id = $1 FOR UPDATE`,
      [id],
    )
    if (!clearance) throw new ClearanceError('Clearance case not found.')
    if (clearance.kind !== 'department_transfer') throw new ClearanceError('Only department transfers need this approval.')
    if (!clearance.newDepartmentId) throw new ClearanceError('No new department is recorded.')
    if (clearance.newDepartmentApprovedBy) throw new ClearanceError('The new department has already approved this transfer.')
    const isNewHead =
      ctx.user.departmentId === clearance.newDepartmentId &&
      (ctx.user.roleId === 'department_head' || ctx.user.roleId === 'branch_manager')
    if (!isNewHead && !can(ctx, 'scope.all_branches')) {
      throw new ClearanceError('Only the new Department Head can approve retained assets.')
    }

    const timestamp = now()
    const items = await tx.query<{ id: string; assetId: string }>(
      `SELECT id, asset_id AS \`assetId\` FROM clearance_items
       WHERE clearance_id = $1 AND decision = 'retained'`,
      [id],
    )
    for (const item of items) {
      if (!item.assetId) continue
      const asset = await tx.queryOne<{ assetCode: string; custodianUserId: string | null; custodianName: string | null }>(
        `SELECT asset_code AS \`assetCode\`, custodian_user_id AS \`custodianUserId\`, custodian_name AS \`custodianName\`
         FROM fixed_assets WHERE id = $1 FOR UPDATE`,
        [item.assetId],
      )
      if (!asset) continue
      await tx.query(
        `UPDATE fixed_assets SET department_id = $1, status = 'assigned', updated_at = $2 WHERE id = $3`,
        [clearance.newDepartmentId, timestamp, item.assetId],
      )
      await tx.query(
        `INSERT INTO asset_events
          (asset_id, event_type, from_user_id, from_name, to_user_id, to_name, department_id,
           reference_type, reference_id, details, performed_by, performed_at)
         VALUES ($1,'department_transfer',$2,$3,$2,$3,$4,'clearance',$5,$6,$7,$8)`,
        [
          item.assetId,
          clearance.employeeUserId,
          clearance.employeeName,
          clearance.newDepartmentId,
          clearance.id,
          `Retained through department transfer ${clearance.reference}. ${comments}`.trim(),
          ctx.user.id,
          timestamp,
        ],
      )
    }

    await tx.query(
      `UPDATE clearances SET status = 'completed', new_department_approved_by = $1, new_department_approved_at = $2,
         completed_by = $1, completed_at = $2, notes = COALESCE($3, notes), updated_at = $2 WHERE id = $4`,
      [ctx.user.id, timestamp, comments, id],
    )
    await notifyUsers(tx, [clearance.initiatedBy, clearance.employeeUserId], {
      type: 'clearance',
      title: `Department transfer ${clearance.reference} approved`,
      body: `${clearance.employeeName}: ${items.length} retained asset(s) moved to ${clearance.newDepartmentName}.`,
      entityType: 'clearance',
      entityId: clearance.id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'CLEARANCE_COMPLETED',
        entityType: 'clearance',
        entityId: clearance.id,
        oldValue: { status: clearance.status },
        newValue: { status: 'completed', retainedAssets: items.length, comments },
      },
      tx.query,
    )
    return { retainedAssets: items.length }
  })
}
