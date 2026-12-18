import 'server-only'
import type { AssetDisposal, DisposalMethod } from '@/lib/types'
import { can } from './access'
import { writeAudit } from './audit'
import { assertAssetBranchAccess } from './queries-assets'
import { newId, now, sql, sqlOne, transaction } from './db'
import { notifyUsers } from './notifications'
import { usersWithPermission } from './roles'
import type { SessionContext } from './session'

function branchScope(ctx: SessionContext, column: string, params: unknown[]) {
  if (can(ctx, 'scope.all_branches')) return 'TRUE'
  params.push(ctx.user.branchId)
  return `${column} = $${params.length}`
}

const DISPOSAL_COLS = (t = 'd') =>
  `${t}.id, ${t}.reference, ${t}.asset_id AS \`assetId\`, a.asset_code AS \`assetCode\`, a.name AS \`assetName\`,
   ${t}.return_id AS \`returnId\`, ir.reference AS \`returnReference\`,
   ${t}.reason, ${t}.condition_notes AS \`conditionNotes\`, ${t}.inspection_results AS \`inspectionResults\`,
   ${t}.proposed_method AS \`proposedMethod\`, ${t}.method, ${t}.status,
   ${t}.requested_by AS \`requestedBy\`, ru.full_name AS \`requestedByName\`, ${t}.requested_at AS \`requestedAt\`,
   ${t}.decided_by AS \`decidedBy\`, du.full_name AS \`decidedByName\`, ${t}.decided_at AS \`decidedAt\`,
   ${t}.decision_comments AS \`decisionComments\`,
   ${t}.disposed_by AS \`disposedBy\`, xu.full_name AS \`disposedByName\`, ${t}.disposed_at AS \`disposedAt\`,
   ${t}.evidence_reference AS \`evidenceReference\`, ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\``

const DISPOSAL_JOINS = `
  JOIN fixed_assets a ON a.id = d.asset_id
  JOIN users ru ON ru.id = d.requested_by
  LEFT JOIN users du ON du.id = d.decided_by
  LEFT JOIN users xu ON xu.id = d.disposed_by
  LEFT JOIN item_returns ir ON ir.id = d.return_id`

export async function listAssetDisposals(ctx: SessionContext, filters: { status?: string; search?: string } = {}) {
  const params: unknown[] = []
  const clauses = ['d.return_id IS NULL', branchScope(ctx, 'a.branch_id', params)]
  if (filters.status) {
    params.push(filters.status)
    clauses.push(`d.status = $${params.length}`)
  }
  if (filters.search) {
    params.push(`%${filters.search}%`)
    const n = params.length
    clauses.push(`(d.reference LIKE $${n} OR a.asset_code LIKE $${n} OR a.name LIKE $${n})`)
  }
  return sql<AssetDisposal>(
    `SELECT ${DISPOSAL_COLS()} FROM asset_disposals d ${DISPOSAL_JOINS}
     WHERE ${clauses.join(' AND ')} ORDER BY d.requested_at DESC`,
    params,
  )
}

export function findAssetDisposal(id: string) {
  return sqlOne<AssetDisposal>(
    `SELECT ${DISPOSAL_COLS()} FROM asset_disposals d ${DISPOSAL_JOINS}
     WHERE d.id = $1 AND d.return_id IS NULL`,
    [id],
  )
}

export class DisposalError extends Error {}

export async function requestAssetDisposal(
  ctx: SessionContext,
  input: {
    assetId: string
    reason: string
    conditionNotes: string | null
    inspectionResults: string | null
    proposedMethod: DisposalMethod
  },
) {
  return transaction(async (tx) => {
    const asset = await tx.queryOne<{ id: string; asset_code: string; name: string; status: string }>(
      `SELECT id, asset_code, name, status FROM fixed_assets WHERE id = $1 FOR UPDATE`,
      [input.assetId],
    )
    if (!asset) throw new DisposalError('Asset not found.')
    if (['reported_missing', 'written_off_lost', 'disposed', 'pending_acknowledgement'].includes(asset.status)) {
      throw new DisposalError('This asset cannot be disposed in its current state.')
    }
    const open = await tx.queryOne<{ id: string }>(
      `SELECT id FROM asset_disposals WHERE asset_id = $1 AND status IN ('pending','approved') LIMIT 1`,
      [asset.id],
    )
    if (open) throw new DisposalError('This asset already has an open disposal request.')
    await assertAssetBranchAccess(tx, ctx, asset.id)

    const id = newId('dsp')
    let reference: string
    do {
      reference = `DSP-${new Date().getFullYear()}-${newId('dsp').slice(-6).toUpperCase()}`
    } while (await tx.queryOne<{ id: string }>(`SELECT id FROM asset_disposals WHERE reference = $1`, [reference]))
    const timestamp = now()
    await tx.query(
      `INSERT INTO asset_disposals
        (id, reference, asset_id, reason, condition_notes, inspection_results, proposed_method, status,
         requested_by, requested_at, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9,$9,$9)`,
      [id, reference, asset.id, input.reason, input.conditionNotes, input.inspectionResults, input.proposedMethod, ctx.user.id, timestamp],
    )
    await tx.query(
      `INSERT INTO asset_events
        (asset_id, event_type, reference_type, reference_id, details, performed_by, performed_at)
       VALUES ($1,'disposal_requested','asset_disposal',$2,$3,$4,$5)`,
      [asset.id, id, input.reason, ctx.user.id, timestamp],
    )
    const approvers = await usersWithPermission('assets.disposal.approve', {}, tx)
    await notifyUsers(tx, approvers.map((row) => row.id), {
      type: 'asset_disposal',
      title: `Disposal request ${reference} awaiting approval`,
      body: `${asset.asset_code} ${asset.name}: ${input.reason}`,
      entityType: 'asset_disposal',
      entityId: id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'ASSET_DISPOSAL_REQUESTED',
        entityType: 'asset_disposal',
        entityId: id,
        newValue: { reference, assetCode: asset.asset_code, proposedMethod: input.proposedMethod },
      },
      tx.query,
    )
    return { id, reference, assetCode: asset.asset_code }
  })
}

export async function decideAssetDisposal(
  ctx: SessionContext,
  id: string,
  input: { decision: 'approved' | 'rejected'; comments: string },
) {
  return transaction(async (tx) => {
    const record = await tx.queryOne<AssetDisposal>(
      `SELECT ${DISPOSAL_COLS()} FROM asset_disposals d ${DISPOSAL_JOINS}
       WHERE d.id = $1 AND d.return_id IS NULL FOR UPDATE`,
      [id],
    )
    if (!record) throw new DisposalError('Disposal request not found.')
    if (record.status !== 'pending') throw new DisposalError('This disposal request has already been decided.')
    if (record.requestedBy === ctx.user.id) throw new DisposalError('You cannot approve a disposal that you requested.')
    await assertAssetBranchAccess(tx, ctx, record.assetId)
    const timestamp = now()
    await tx.query(
      `UPDATE asset_disposals SET status = $1, decided_by = $2, decided_at = $3, decision_comments = $4,
         updated_at = $3 WHERE id = $5`,
      [input.decision, ctx.user.id, timestamp, input.comments, record.id],
    )
    await tx.query(
      `INSERT INTO asset_events
        (asset_id, event_type, reference_type, reference_id, details, performed_by, performed_at)
       VALUES ($1,$2,'asset_disposal',$3,$4,$5,$6)`,
      [
        record.assetId,
        input.decision === 'approved' ? 'disposal_approved' : 'disposal_rejected',
        record.id,
        input.comments || `Disposal ${input.decision}.`,
        ctx.user.id,
        timestamp,
      ],
    )
    await notifyUsers(tx, [record.requestedBy], {
      type: 'asset_disposal',
      title: `Disposal ${record.reference} ${input.decision}`,
      body: `${record.assetCode} ${record.assetName}: ${input.decision} by the Approving Authority.`,
      entityType: 'asset_disposal',
      entityId: record.id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: input.decision === 'approved' ? 'ASSET_DISPOSAL_APPROVED' : 'ASSET_DISPOSAL_REJECTED',
        entityType: 'asset_disposal',
        entityId: record.id,
        newValue: { decision: input.decision, comments: input.comments },
      },
      tx.query,
    )
    return record
  })
}

export async function completeAssetDisposal(
  ctx: SessionContext,
  id: string,
  input: { method: DisposalMethod; evidenceReference: string; notes: string | null },
) {
  return transaction(async (tx) => {
    const record = await tx.queryOne<AssetDisposal>(
      `SELECT ${DISPOSAL_COLS()} FROM asset_disposals d ${DISPOSAL_JOINS}
       WHERE d.id = $1 AND d.return_id IS NULL FOR UPDATE`,
      [id],
    )
    if (!record) throw new DisposalError('Disposal request not found.')
    if (record.status !== 'approved') throw new DisposalError('The disposal must be approved before it can be completed.')
    if (!input.evidenceReference.trim()) throw new DisposalError('Record the supporting document reference.')
    await assertAssetBranchAccess(tx, ctx, record.assetId)
    const timestamp = now()
    await tx.query(
      `UPDATE asset_disposals
       SET status = 'completed', method = $1, disposed_by = $2, disposed_at = $3,
           evidence_reference = $4, updated_at = $3 WHERE id = $5`,
      [input.method, ctx.user.id, timestamp, input.evidenceReference, record.id],
    )
    await tx.query(
      `UPDATE fixed_assets
       SET status = 'disposed', custodian_user_id = NULL, custodian_name = NULL, updated_at = $1,
           notes = COALESCE($2, notes)
       WHERE id = $3`,
      [timestamp, input.notes, record.assetId],
    )
    await tx.query(
      `INSERT INTO asset_events
        (asset_id, event_type, condition_status, reference_type, reference_id, details, performed_by, performed_at)
       VALUES ($1,'disposed',NULL,'asset_disposal',$2,$3,$4,$5)`,
      [record.assetId, record.id, `${input.method}: ${input.evidenceReference}`, ctx.user.id, timestamp],
    )
    await notifyUsers(tx, [record.requestedBy, record.decidedBy], {
      type: 'asset_disposal',
      title: `Disposal ${record.reference} completed`,
      body: `${record.assetCode} ${record.assetName} was disposed by ${input.method}.`,
      entityType: 'asset_disposal',
      entityId: record.id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'ASSET_DISPOSAL_COMPLETED',
        entityType: 'asset_disposal',
        entityId: record.id,
        newValue: { method: input.method, evidenceReference: input.evidenceReference },
      },
      tx.query,
    )
    return record
  })
}
