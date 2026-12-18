import 'server-only'
import type { AssetCondition, AssetMaintenance, MaintenanceRoute, MaintenanceStatus } from '@/lib/types'
import { can } from './access'
import { writeAudit } from './audit'
import { assertAssetBranchAccess } from './queries-assets'
import { newId, now, sql, sqlOne, transaction, type SqlRunner } from './db'
import { notifyUsers } from './notifications'
import { usersWithPermission } from './roles'
import type { SessionContext } from './session'

/** Repairs above this cost need Approving Authority clearance (3.10). */
export const MAINTENANCE_APPROVAL_THRESHOLD = Number(process.env.MAINTENANCE_APPROVAL_THRESHOLD ?? 10_000)

function branchScope(ctx: SessionContext, column: string, params: unknown[]) {
  if (can(ctx, 'scope.all_branches')) return 'TRUE'
  params.push(ctx.user.branchId)
  return `${column} = $${params.length}`
}

const MAINTENANCE_COLS = (t = 'm') =>
  `${t}.id, ${t}.reference, ${t}.asset_id AS \`assetId\`, a.asset_code AS \`assetCode\`, a.name AS \`assetName\`,
   ${t}.reported_by AS \`reportedBy\`, ru.full_name AS \`reportedByName\`, ${t}.reported_at AS \`reportedAt\`,
   ${t}.fault_description AS \`faultDescription\`, ${t}.diagnosis, ${t}.route,
   ${t}.vendor, ${t}.estimated_cost AS \`estimatedCost\`, ${t}.repair_cost AS \`repairCost\`,
   ${t}.approved_by AS \`approvedBy\`, au.full_name AS \`approvedByName\`, ${t}.approved_at AS \`approvedAt\`,
   ${t}.status, ${t}.final_condition AS \`finalCondition\`, ${t}.scheduled_for AS \`scheduledFor\`,
   ${t}.completed_by AS \`completedBy\`, cu.full_name AS \`completedByName\`, ${t}.completed_at AS \`completedAt\`,
   ${t}.acknowledgement_reference AS \`acknowledgementReference\`, ${t}.notes,
   ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\``

const MAINTENANCE_JOINS = `
  JOIN fixed_assets a ON a.id = m.asset_id
  JOIN users ru ON ru.id = m.reported_by
  LEFT JOIN users au ON au.id = m.approved_by
  LEFT JOIN users cu ON cu.id = m.completed_by`

export async function listAssetMaintenance(
  ctx: SessionContext,
  filters: { status?: string; search?: string } = {},
) {
  const params: unknown[] = []
  const clauses = [branchScope(ctx, 'a.branch_id', params)]
  if (filters.status) {
    params.push(filters.status)
    clauses.push(`m.status = $${params.length}`)
  }
  if (filters.search) {
    params.push(`%${filters.search}%`)
    const n = params.length
    clauses.push(`(m.reference LIKE $${n} OR a.asset_code LIKE $${n} OR a.name LIKE $${n} OR ru.full_name LIKE $${n})`)
  }
  return sql<AssetMaintenance>(
    `SELECT ${MAINTENANCE_COLS()} FROM asset_maintenance m ${MAINTENANCE_JOINS}
     WHERE ${clauses.join(' AND ')} ORDER BY m.reported_at DESC`,
    params,
  )
}

export function findAssetMaintenance(id: string) {
  return sqlOne<AssetMaintenance>(
    `SELECT ${MAINTENANCE_COLS()} FROM asset_maintenance m ${MAINTENANCE_JOINS} WHERE m.id = $1`,
    [id],
  )
}

export class MaintenanceError extends Error {}

async function nextMaintenanceReference(tx: SqlRunner) {
  let reference: string
  do {
    reference = `MNT-${new Date().getFullYear()}-${newId('mnt').slice(-6).toUpperCase()}`
  } while (await tx.queryOne<{ id: string }>(`SELECT id FROM asset_maintenance WHERE reference = $1`, [reference]))
  return reference
}

export async function createMaintenanceRequest(
  ctx: SessionContext,
  input: { assetId: string; faultDescription: string; notes: string | null; evidenceReference: string | null },
) {
  return transaction(async (tx) => {
    const asset = await tx.queryOne<{ id: string; asset_code: string; name: string; status: string; custodian_user_id: string | null; department_id: string | null }>(
      `SELECT id, asset_code, name, status, custodian_user_id, department_id FROM fixed_assets WHERE id = $1 FOR UPDATE`,
      [input.assetId],
    )
    if (!asset) throw new MaintenanceError('Asset not found.')
    if (['reported_missing', 'written_off_lost', 'disposed', 'under_maintenance', 'pending_acknowledgement'].includes(asset.status)) {
      throw new MaintenanceError('This asset cannot be sent for maintenance in its current state.')
    }    const pending = await tx.queryOne<{ id: string }>(
      `SELECT id FROM asset_maintenance WHERE asset_id = $1 AND status IN ('requested','pending_authority','approved','in_repair','repaired') LIMIT 1`,
      [asset.id],
    )
    if (pending) throw new MaintenanceError('This asset already has an open maintenance record.')
    await assertAssetBranchAccess(tx, ctx, asset.id)

    const id = newId('mnt')
    const reference = await nextMaintenanceReference(tx)
    const timestamp = now()
    await tx.query(
      `INSERT INTO asset_maintenance
        (id, reference, asset_id, reported_by, reported_at, fault_description, status, notes, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,'requested',$7,$5,$5)`,
      [id, reference, asset.id, ctx.user.id, timestamp, input.faultDescription, input.notes],
    )
    await tx.query(
      `INSERT INTO asset_events
        (asset_id, event_type, reference_type, reference_id, details, performed_by, performed_at)
       VALUES ($1,'maintenance_requested','asset_maintenance',$2,$3,$4,$5)`,
      [asset.id, id, input.faultDescription, ctx.user.id, timestamp],
    )
    await notifyUsers(tx, [asset.custodian_user_id], {
      type: 'asset_maintenance',
      title: `Maintenance requested for ${asset.asset_code}`,
      body: `${asset.name}: ${input.faultDescription}`,
      entityType: 'asset_maintenance',
      entityId: id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'ASSET_MAINTENANCE_REQUESTED',
        entityType: 'asset_maintenance',
        entityId: id,
        newValue: { reference, assetCode: asset.asset_code, fault: input.faultDescription },
      },
      tx.query,
    )
    return { id, reference, assetCode: asset.asset_code }
  })
}

export async function reviewMaintenance(
  ctx: SessionContext,
  id: string,
  input: {
    diagnosis: string
    route: MaintenanceRoute
    vendor: string | null
    estimatedCost: number
    scheduledFor: string | null
  },
) {
  return transaction(async (tx) => {
    const record = await tx.queryOne<AssetMaintenance>(
      `SELECT ${MAINTENANCE_COLS()} FROM asset_maintenance m ${MAINTENANCE_JOINS} WHERE m.id = $1 FOR UPDATE`,
      [id],
    )
    if (!record) throw new MaintenanceError('Maintenance request not found.')
    if (record.status !== 'requested') throw new MaintenanceError('Only newly reported faults can be reviewed.')
    await assertAssetBranchAccess(tx, ctx, record.assetId)
    const needsAuthority = input.estimatedCost > MAINTENANCE_APPROVAL_THRESHOLD && input.route !== 'disposal'
    const status: MaintenanceStatus = needsAuthority ? 'pending_authority' : 'approved'
    const timestamp = now()
    await tx.query(
      `UPDATE asset_maintenance
       SET diagnosis = $1, route = $2, vendor = $3, estimated_cost = $4, scheduled_for = $5,
           status = $6, approved_by = $7, approved_at = $8, updated_at = $8
       WHERE id = $9`,
      [input.diagnosis, input.route, input.vendor, input.estimatedCost, input.scheduledFor, status, needsAuthority ? null : ctx.user.id, timestamp, record.id],
    )
    await tx.query(
      `INSERT INTO asset_events
        (asset_id, event_type, condition_status, reference_type, reference_id, details, performed_by, performed_at)
       VALUES ($1,'maintenance_reviewed',NULL,'asset_maintenance',$2,$3,$4,$5)`,
      [record.assetId, record.id, `${input.route} route selected: ${input.diagnosis}`, ctx.user.id, timestamp],
    )
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: needsAuthority ? 'ASSET_MAINTENANCE_ESCALATED' : 'ASSET_MAINTENANCE_APPROVED',
        entityType: 'asset_maintenance',
        entityId: record.id,
        newValue: { reference: record.reference, route: input.route, estimatedCost: input.estimatedCost, status },
      },
      tx.query,
    )
    return { reference: record.reference, needsAuthority }
  })
}

export async function decideMaintenance(
  ctx: SessionContext,
  id: string,
  input: { decision: 'approved' | 'rejected'; comments: string },
) {
  return transaction(async (tx) => {
    const record = await tx.queryOne<AssetMaintenance>(
      `SELECT ${MAINTENANCE_COLS()} FROM asset_maintenance m ${MAINTENANCE_JOINS} WHERE m.id = $1 FOR UPDATE`,
      [id],
    )
    if (!record) throw new MaintenanceError('Maintenance request not found.')
    if (record.status !== 'pending_authority') throw new MaintenanceError('This repair is not awaiting authority approval.')
    if (record.reportedBy === ctx.user.id) throw new MaintenanceError('You cannot approve a repair you reported.')
    await assertAssetBranchAccess(tx, ctx, record.assetId)
    const timestamp = now()
    await tx.query(
      `UPDATE asset_maintenance SET status = $1, approved_by = $2, approved_at = $3, notes = COALESCE($4, notes),
         updated_at = $3 WHERE id = $5`,
      [input.decision, ctx.user.id, timestamp, input.comments, record.id],
    )
    await tx.query(
      `INSERT INTO asset_events
        (asset_id, event_type, reference_type, reference_id, details, performed_by, performed_at)
       VALUES ($1,$2,'asset_maintenance',$3,$4,$5,$6)`,
      [
        record.assetId,
        input.decision === 'approved' ? 'maintenance_approved' : 'maintenance_rejected',
        record.id,
        input.comments || `Repair ${input.decision}.`,
        ctx.user.id,
        timestamp,
      ],
    )
    await notifyUsers(tx, [record.reportedBy], {
      type: 'asset_maintenance',
      title: `Repair ${record.reference} ${input.decision}`,
      body: `${record.assetCode} ${record.assetName}: ${input.decision} by the Approving Authority.`,
      entityType: 'asset_maintenance',
      entityId: record.id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: input.decision === 'approved' ? 'ASSET_MAINTENANCE_APPROVED' : 'ASSET_MAINTENANCE_REJECTED',
        entityType: 'asset_maintenance',
        entityId: record.id,
        newValue: { decision: input.decision, comments: input.comments },
      },
      tx.query,
    )
    return record
  })
}

export async function advanceMaintenance(
  ctx: SessionContext,
  id: string,
  input: {
    status: 'in_repair' | 'repaired' | 'returned' | 'unrepairable'
    finalCondition?: AssetCondition | null
    repairCost?: number
    acknowledgementReference?: string | null
    notes?: string | null
  },
) {
  return transaction(async (tx) => {
    const record = await tx.queryOne<AssetMaintenance>(
      `SELECT ${MAINTENANCE_COLS()} FROM asset_maintenance m ${MAINTENANCE_JOINS} WHERE m.id = $1 FOR UPDATE`,
      [id],
    )
    if (!record) throw new MaintenanceError('Maintenance request not found.')
    const allowed: Record<string, MaintenanceStatus[]> = {
      in_repair: ['approved'],
      repaired: ['in_repair'],
      returned: ['repaired'],
      unrepairable: ['approved', 'in_repair'],
    }
    if (!allowed[input.status]?.includes(record.status)) {
      throw new MaintenanceError(`Cannot move ${record.reference} from ${record.status.replaceAll('_', ' ')} to ${input.status}.`)
    }
    await assertAssetBranchAccess(tx, ctx, record.assetId)
    if (input.status === 'returned' && !input.acknowledgementReference?.trim()) {
      throw new MaintenanceError('Record the custodian acknowledgement before returning the asset.')
    }
    const timestamp = now()
    await tx.query(
      `UPDATE asset_maintenance
       SET status = $1, final_condition = COALESCE($2, final_condition),
           repair_cost = COALESCE($3, repair_cost), acknowledgement_reference = COALESCE($4, acknowledgement_reference),
           completed_by = CASE WHEN $1 IN ('returned','unrepairable') THEN $5 ELSE completed_by END,
           completed_at = CASE WHEN $1 IN ('returned','unrepairable') THEN $6 ELSE completed_at END,
           notes = COALESCE($7, notes), updated_at = $6
       WHERE id = $8`,
      [input.status, input.finalCondition ?? null, input.repairCost ?? null, input.acknowledgementReference ?? null, ctx.user.id, timestamp, input.notes ?? null, record.id],
    )

    if (input.status === 'in_repair') {
      await tx.query(`UPDATE fixed_assets SET status = 'under_maintenance', updated_at = $1 WHERE id = $2`, [
        timestamp,
        record.assetId,
      ])
    }
    if (input.status === 'returned' || input.status === 'unrepairable') {
      const asset = await tx.queryOne<{ custodian_user_id: string | null }>(
        `SELECT custodian_user_id FROM fixed_assets WHERE id = $1`,
        [record.assetId],
      )
      const restored = asset?.custodian_user_id ? 'assigned' : 'in_stock'
      await tx.query(
        `UPDATE fixed_assets SET status = $1, condition_status = COALESCE($2, condition_status),
           notes = COALESCE($3, notes), updated_at = $4 WHERE id = $5`,
        [restored, input.finalCondition ?? null, input.notes ?? null, timestamp, record.assetId],
      )
    }
    await tx.query(
      `INSERT INTO asset_events
        (asset_id, event_type, condition_status, acknowledgement_reference, reference_type, reference_id,
         details, performed_by, performed_at)
       VALUES ($1,$2,$3,$4,'asset_maintenance',$5,$6,$7,$8)`,
      [
        record.assetId,
        `maintenance_${input.status}`,
        input.finalCondition ?? null,
        input.acknowledgementReference ?? null,
        record.id,
        input.notes ?? `Maintenance ${input.status.replaceAll('_', ' ')}.`,
        ctx.user.id,
        timestamp,
      ],
    )
    if (input.status === 'unrepairable') {
      const existing = await tx.queryOne<{ id: string }>(
        `SELECT id FROM asset_disposals WHERE asset_id = $1 AND status IN ('pending','approved') LIMIT 1`,
        [record.assetId],
      )
      if (!existing) {
        const disposalId = newId('dsp')
        let reference: string
        do {
          reference = `DSP-${new Date().getFullYear()}-${newId('dsp').slice(-6).toUpperCase()}`
        } while (await tx.queryOne<{ id: string }>(`SELECT id FROM asset_disposals WHERE reference = $1`, [reference]))
        await tx.query(
          `INSERT INTO asset_disposals
            (id, reference, asset_id, reason, condition_notes, proposed_method, status,
             requested_by, requested_at, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,'scrap','pending',$6,$7,$7,$7)`,
          [
            disposalId,
            reference,
            record.assetId,
            `Asset reported unrepairable under maintenance ${record.reference}.`,
            input.notes ?? record.diagnosis,
            ctx.user.id,
            timestamp,
          ],
        )
        await tx.query(
          `INSERT INTO asset_events
            (asset_id, event_type, reference_type, reference_id, details, performed_by, performed_at)
           VALUES ($1,'disposal_requested','asset_disposal',$2,$3,$4,$5)`,
          [record.assetId, disposalId, `Unrepairable: ${input.notes ?? record.diagnosis ?? ''}`.trim(), ctx.user.id, timestamp],
        )
        const approvers = await usersWithPermission('assets.maintenance.approve', {}, tx)
        await notifyUsers(tx, approvers.map((row) => row.id), {
          type: 'asset_disposal',
          title: `Disposal request ${reference} awaiting approval`,
          body: `${record.assetCode} ${record.assetName} was reported unrepairable under ${record.reference}.`,
          entityType: 'asset_disposal',
          entityId: disposalId,
        })
        await writeAudit(
          {
            userId: ctx.user.id,
            username: ctx.user.username,
            action: 'ASSET_DISPOSAL_REQUESTED',
            entityType: 'asset_disposal',
            entityId: disposalId,
            newValue: { reference, assetCode: record.assetCode, source: 'unrepairable' },
          },
          tx.query,
        )
      }
    }
    await notifyUsers(tx, [record.reportedBy], {
      type: 'asset_maintenance',
      title: `Repair ${record.reference} ${input.status.replaceAll('_', ' ')}`,
      body: `${record.assetCode} ${record.assetName} moved to ${input.status.replaceAll('_', ' ')}.`,
      entityType: 'asset_maintenance',
      entityId: record.id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'ASSET_MAINTENANCE_UPDATED',
        entityType: 'asset_maintenance',
        entityId: record.id,
        oldValue: { status: record.status },
        newValue: { status: input.status, finalCondition: input.finalCondition ?? null, repairCost: input.repairCost ?? null },
      },
      tx.query,
    )
    return record
  })
}
