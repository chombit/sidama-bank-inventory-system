import 'server-only'
import type { AssetCondition, AssetTransfer, AssetTransferStatus } from '@/lib/types'
import { can } from './access'
import { writeAudit } from './audit'
import { assertAssetBranchAccess } from './queries-assets'
import { newId, now, sql, sqlOne, transaction } from './db'
import { notifyUsers } from './notifications'
import type { SessionContext } from './session'

function branchScope(ctx: SessionContext, column: string, params: unknown[]) {
  if (can(ctx, 'scope.all_branches')) return 'TRUE'
  params.push(ctx.user.branchId)
  return `${column} = $${params.length}`
}

const TRANSFER_COLS = (t = 't') =>
  `${t}.id, ${t}.reference, ${t}.asset_id AS \`assetId\`, a.asset_code AS \`assetCode\`, a.name AS \`assetName\`,
   ${t}.from_user_id AS \`fromUserId\`, ${t}.from_name AS \`fromName\`,
   ${t}.from_department_id AS \`fromDepartmentId\`, fd.name AS \`fromDepartmentName\`,
   ${t}.to_user_id AS \`toUserId\`, ${t}.to_name AS \`toName\`,
   ${t}.to_employee_number AS \`toEmployeeNumber\`,
   ${t}.to_department_id AS \`toDepartmentId\`, td.name AS \`toDepartmentName\`,
   ${t}.to_location_id AS \`toLocationId\`, tl.name AS \`toLocationName\`,
   ${t}.reason, ${t}.condition_before AS \`conditionBefore\`,
   ${t}.condition_on_receipt AS \`conditionOnReceipt\`, ${t}.status,
   ${t}.initiated_by AS \`initiatedBy\`, iu.full_name AS \`initiatedByName\`,
   ${t}.initiated_at AS \`initiatedAt\`,
   ${t}.receiving_approved_by AS \`receivingApprovedBy\`, ra.full_name AS \`receivingApprovedByName\`,
   ${t}.receiving_approved_at AS \`receivingApprovedAt\`,
   ${t}.executed_by AS \`executedBy\`, eu.full_name AS \`executedByName\`, ${t}.executed_at AS \`executedAt\`,
   ${t}.received_by AS \`receivedBy\`, ru.full_name AS \`receivedByName\`, ${t}.received_at AS \`receivedAt\`,
   ${t}.acknowledgement_reference AS \`acknowledgementReference\`, ${t}.notes,
   ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\``

const TRANSFER_JOINS = `
  JOIN fixed_assets a ON a.id = t.asset_id
  LEFT JOIN departments fd ON fd.id = t.from_department_id
  JOIN departments td ON td.id = t.to_department_id
  LEFT JOIN locations tl ON tl.id = t.to_location_id
  JOIN users iu ON iu.id = t.initiated_by
  LEFT JOIN users ra ON ra.id = t.receiving_approved_by
  LEFT JOIN users eu ON eu.id = t.executed_by
  LEFT JOIN users ru ON ru.id = t.received_by`

export async function listAssetTransfers(
  ctx: SessionContext,
  filters: { status?: string; search?: string } = {},
) {
  const params: unknown[] = []
  const clauses = [branchScope(ctx, 'a.branch_id', params)]
  if (filters.status) {
    params.push(filters.status)
    clauses.push(`t.status = $${params.length}`)
  }
  if (filters.search) {
    params.push(`%${filters.search}%`)
    const n = params.length
    clauses.push(`(t.reference LIKE $${n} OR a.asset_code LIKE $${n} OR a.name LIKE $${n} OR t.to_name LIKE $${n})`)
  }
  return sql<AssetTransfer>(
    `SELECT ${TRANSFER_COLS()} FROM asset_transfers t ${TRANSFER_JOINS}
     WHERE ${clauses.join(' AND ')} ORDER BY t.initiated_at DESC`,
    params,
  )
}

export function findAssetTransfer(id: string) {
  return sqlOne<AssetTransfer>(`SELECT ${TRANSFER_COLS()} FROM asset_transfers t ${TRANSFER_JOINS} WHERE t.id = $1`, [id])
}

export class TransferError extends Error {}

export async function createAssetTransfer(
  ctx: SessionContext,
  input: {
    assetId: string
    toUserId: string
    toName: string
    toEmployeeNumber: string | null
    toDepartmentId: string
    toLocationId: string | null
    reason: string
    conditionBefore: AssetCondition
    notes: string | null
  },
) {
  return transaction(async (tx) => {
    const asset = await tx.queryOne<{
      id: string
      asset_code: string
      name: string
      status: string
      branch_id: string
      custodian_user_id: string | null
      custodian_name: string | null
      department_id: string | null
    }>(
      `SELECT id, asset_code, name, status, branch_id, custodian_user_id, custodian_name, department_id
       FROM fixed_assets WHERE id = $1 FOR UPDATE`,
      [input.assetId],
    )
    if (!asset) throw new TransferError('Asset not found.')
    if (['reported_missing', 'written_off_lost', 'disposed'].includes(asset.status)) {
      throw new TransferError('This asset cannot be transferred in its current state.')
    }
    const alreadyPending = await tx.queryOne<{ id: string }>(
      `SELECT id FROM asset_transfers WHERE asset_id = $1 AND status IN ('pending_receiving_approval','approved') LIMIT 1`,
      [asset.id],
    )
    if (alreadyPending) throw new TransferError('This asset already has a transfer awaiting completion.')
    await assertAssetBranchAccess(tx, ctx, asset.id)

    const id = newId('atr')
    let reference: string
    do {
      reference = `ATR-${new Date().getFullYear()}-${newId('atr').slice(-6).toUpperCase()}`
    } while (await tx.queryOne<{ id: string }>(`SELECT id FROM asset_transfers WHERE reference = $1`, [reference]))

    const timestamp = now()
    const targetDepartment = await tx.queryOne<{ id: string; branch_id: string }>(
      `SELECT id, branch_id FROM departments WHERE id = $1`,
      [input.toDepartmentId],
    )
    if (!targetDepartment) throw new TransferError('Receiving department not found.')
    if (targetDepartment.branch_id !== asset.branch_id) {
      throw new TransferError('Cross-branch transfers are not enabled in Release 1.')
    }
    const toUser = await tx.queryOne<{ id: string; full_name: string; branch_id: string }>(
      `SELECT id, full_name, branch_id FROM users WHERE id = $1 AND status = 'active'`,
      [input.toUserId],
    )
    if (!toUser) throw new TransferError('Receiving employee not found.')
    if (toUser.branch_id !== targetDepartment.branch_id) {
      throw new TransferError('The receiving employee must belong to the receiving department’s branch.')
    }

    await tx.query(
      `INSERT INTO asset_transfers
        (id, reference, asset_id, from_user_id, from_name, from_department_id, to_user_id, to_name,
         to_employee_number, to_department_id, to_location_id, reason, condition_before, status,
         initiated_by, initiated_at, notes, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'pending_receiving_approval',$14,$15,$16,$15,$15)`,
      [
        id,
        reference,
        asset.id,
        asset.custodian_user_id,
        asset.custodian_name,
        asset.department_id,
        toUser.id,
        input.toName || toUser.full_name,
        input.toEmployeeNumber,
        input.toDepartmentId,
        input.toLocationId,
        input.reason,
        input.conditionBefore,
        ctx.user.id,
        timestamp,
        input.notes,
      ],
    )
    await tx.query(`UPDATE fixed_assets SET status = 'transfer_pending', updated_at = $1 WHERE id = $2`, [
      timestamp,
      asset.id,
    ])
    await tx.query(
      `INSERT INTO asset_events
        (asset_id, event_type, from_user_id, from_name, to_user_id, to_name, to_employee_number,
         department_id, location_id, condition_status, reference_type, reference_id, details, performed_by, performed_at)
       VALUES ($1,'transfer_requested',$2,$3,$4,$5,$6,$7,$8,$9,'asset_transfer',$10,$11,$12,$13)`,
      [
        asset.id,
        asset.custodian_user_id,
        asset.custodian_name,
        toUser.id,
        input.toName || toUser.full_name,
        input.toEmployeeNumber,
        input.toDepartmentId,
        input.toLocationId,
        input.conditionBefore,
        id,
        `Transfer requested: ${input.reason}`,
        ctx.user.id,
        timestamp,
      ],
    )
    await notifyUsers(
      tx,
      [toUser.id],
      {
        type: 'asset_transfer',
        title: `Asset transfer ${reference} awaiting approval`,
        body: `${asset.asset_code} ${asset.name} is being transferred to ${input.toName || toUser.full_name}. The receiving department head must approve it.`,
        entityType: 'asset_transfer',
        entityId: id,
      },
    )
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'ASSET_TRANSFER_REQUESTED',
        entityType: 'asset_transfer',
        entityId: id,
        newValue: { reference, assetCode: asset.asset_code, to: input.toName || toUser.full_name },
      },
      tx.query,
    )
    return { id, reference, assetCode: asset.asset_code }
  })
}

export async function decideAssetTransfer(
  ctx: SessionContext,
  id: string,
  input: { decision: 'approved' | 'rejected'; comments: string },
) {
  return transaction(async (tx) => {
    const transfer = await tx.queryOne<AssetTransfer>(
      `SELECT ${TRANSFER_COLS()} FROM asset_transfers t ${TRANSFER_JOINS} WHERE t.id = $1 FOR UPDATE`,
      [id],
    )
    if (!transfer) throw new TransferError('Transfer not found.')
    if (transfer.status !== 'pending_receiving_approval') {
      throw new TransferError('This transfer is no longer awaiting receiving approval.')
    }
    await assertAssetBranchAccess(tx, ctx, transfer.assetId)
    const isReceivingHead =
      ctx.user.departmentId === transfer.toDepartmentId &&
      (ctx.user.roleId === 'department_head' || ctx.user.roleId === 'branch_manager')
    if (!isReceivingHead && !can(ctx, 'assets.transfer')) {
      throw new TransferError('Only the receiving department head or an Asset Management Officer can approve this transfer.')
    }
    const timestamp = now()
    if (input.decision === 'rejected') {
      await tx.query(
        `UPDATE asset_transfers SET status = 'rejected', receiving_approved_by = $1, receiving_approved_at = $2,
           decision_comments = $3, updated_at = $2 WHERE id = $4`,
        [ctx.user.id, timestamp, input.comments, transfer.id],
      )
      const restored = transfer.fromUserId ? 'assigned' : 'in_stock'
      await tx.query(`UPDATE fixed_assets SET status = $1, updated_at = $2 WHERE id = $3`, [
        restored,
        timestamp,
        transfer.assetId,
      ])
      await tx.query(
        `INSERT INTO asset_events
          (asset_id, event_type, condition_status, reference_type, reference_id, details, performed_by, performed_at)
         VALUES ($1,'transfer_rejected',$2,'asset_transfer',$3,$4,$5,$6)`,
        [transfer.assetId, transfer.conditionBefore, transfer.id, input.comments || 'Transfer rejected.', ctx.user.id, timestamp],
      )
    } else {
      await tx.query(
        `UPDATE asset_transfers SET status = 'approved', receiving_approved_by = $1, receiving_approved_at = $2,
           updated_at = $2 WHERE id = $3`,
        [ctx.user.id, timestamp, transfer.id],
      )
      await tx.query(
        `INSERT INTO asset_events
          (asset_id, event_type, condition_status, reference_type, reference_id, details, performed_by, performed_at)
         VALUES ($1,'transfer_approved',$2,'asset_transfer',$3,$4,$5,$6)`,
        [transfer.assetId, transfer.conditionBefore, transfer.id, input.comments || 'Receiving department approved.', ctx.user.id, timestamp],
      )
    }
    await notifyUsers(tx, [transfer.initiatedBy, transfer.fromUserId], {
      type: 'asset_transfer',
      title: `Asset transfer ${transfer.reference} ${input.decision}`,
      body: `${transfer.assetCode} ${transfer.assetName}: ${input.decision} by the receiving department.`,
      entityType: 'asset_transfer',
      entityId: transfer.id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: input.decision === 'approved' ? 'ASSET_TRANSFER_APPROVED' : 'ASSET_TRANSFER_REJECTED',
        entityType: 'asset_transfer',
        entityId: transfer.id,
        newValue: { reference: transfer.reference, decision: input.decision, comments: input.comments },
      },
      tx.query,
    )
    return transfer
  })
}

/**
 * Complete a transfer. Custody only moves when the receiving condition and the
 * signed acknowledgement are both recorded (3.9).
 */
export async function receiveAssetTransfer(
  ctx: SessionContext,
  id: string,
  input: { conditionOnReceipt: AssetCondition; acknowledgementReference: string; notes: string | null },
) {
  return transaction(async (tx) => {
    const transfer = await tx.queryOne<AssetTransfer>(
      `SELECT ${TRANSFER_COLS()} FROM asset_transfers t ${TRANSFER_JOINS} WHERE t.id = $1 FOR UPDATE`,
      [id],
    )
    if (!transfer) throw new TransferError('Transfer not found.')
    if (transfer.status !== 'approved') {
      throw new TransferError('The transfer must be approved before it can be received.')
    }
    await assertAssetBranchAccess(tx, ctx, transfer.assetId)
    if (!input.acknowledgementReference.trim()) {
      throw new TransferError('Record the signed acknowledgement reference before completing the transfer.')
    }
    const isReceivingUser = ctx.user.id === transfer.toUserId
    const isReceivingHead =
      ctx.user.departmentId === transfer.toDepartmentId &&
      (ctx.user.roleId === 'department_head' || ctx.user.roleId === 'branch_manager')
    if (!isReceivingUser && !isReceivingHead && !can(ctx, 'assets.transfer')) {
      throw new TransferError('Only the receiving employee or an Asset Management Officer can complete this transfer.')
    }
    const timestamp = now()
    await tx.query(
      `UPDATE asset_transfers
       SET status = 'completed', condition_on_receipt = $1, executed_by = $2, executed_at = $3,
           received_by = $2, received_at = $3, acknowledgement_reference = $4,
           notes = COALESCE($5, notes), updated_at = $3
       WHERE id = $6`,
      [input.conditionOnReceipt, ctx.user.id, timestamp, input.acknowledgementReference, input.notes, transfer.id],
    )
    await tx.query(
      `UPDATE fixed_assets
       SET status = 'assigned', custodian_user_id = $1, custodian_name = $2, department_id = $3,
           location_id = COALESCE($4, location_id), condition_status = $5, updated_at = $6
       WHERE id = $7`,
      [
        transfer.toUserId,
        transfer.toName,
        transfer.toDepartmentId,
        transfer.toLocationId,
        input.conditionOnReceipt,
        timestamp,
        transfer.assetId,
      ],
    )
    await tx.query(
      `INSERT INTO asset_events
        (asset_id, event_type, from_user_id, from_name, to_user_id, to_name, to_employee_number,
         department_id, location_id, condition_status, acknowledgement_reference, reference_type, reference_id,
         details, performed_by, performed_at)
       VALUES ($1,'transfer_completed',$2,$3,$4,$5,$6,$7,$8,$9,$10,'asset_transfer',$11,$12,$13,$14)`,
      [
        transfer.assetId,
        transfer.fromUserId,
        transfer.fromName,
        transfer.toUserId,
        transfer.toName,
        transfer.toEmployeeNumber,
        transfer.toDepartmentId,
        transfer.toLocationId,
        input.conditionOnReceipt,
        input.acknowledgementReference,
        transfer.id,
        input.notes ?? `Transfer ${transfer.reference} completed.`,
        ctx.user.id,
        timestamp,
      ],
    )
    await notifyUsers(tx, [transfer.fromUserId, transfer.initiatedBy], {
      type: 'asset_transfer',
      title: `Asset transfer ${transfer.reference} completed`,
      body: `${transfer.assetCode} ${transfer.assetName} is now in the custody of ${transfer.toName}.`,
      entityType: 'asset_transfer',
      entityId: transfer.id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'ASSET_TRANSFER_COMPLETED',
        entityType: 'asset_transfer',
        entityId: transfer.id,
        newValue: {
          reference: transfer.reference,
          to: transfer.toName,
          conditionOnReceipt: input.conditionOnReceipt,
          acknowledgement: input.acknowledgementReference,
        },
      },
      tx.query,
    )
    return transfer
  })
}

export type { AssetTransferStatus }
