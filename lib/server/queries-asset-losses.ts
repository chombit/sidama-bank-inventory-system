import 'server-only'
import type { AssetLoss, AssetLossType } from '@/lib/types'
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

const LOSS_COLS = (t = 'l') =>
  `${t}.id, ${t}.reference, ${t}.asset_id AS \`assetId\`, a.asset_code AS \`assetCode\`, a.name AS \`assetName\`,
   ${t}.loss_type AS \`lossType\`, ${t}.reported_by AS \`reportedBy\`, ru.full_name AS \`reportedByName\`,
   ${t}.reported_at AS \`reportedAt\`, ${t}.circumstances, ${t}.evidence_reference AS \`evidenceReference\`,
   ${t}.status, ${t}.investigation_findings AS \`investigationFindings\`,
   ${t}.responsible_party AS \`responsibleParty\`, ${t}.previous_status AS \`previousStatus\`,
   ${t}.recovered_at AS \`recoveredAt\`, ${t}.decided_by AS \`decidedBy\`, du.full_name AS \`decidedByName\`,
   ${t}.decided_at AS \`decidedAt\`, ${t}.decision_reference AS \`decisionReference\`,
   ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\``

const LOSS_JOINS = `
  JOIN fixed_assets a ON a.id = l.asset_id
  JOIN users ru ON ru.id = l.reported_by
  LEFT JOIN users du ON du.id = l.decided_by`

export async function listAssetLosses(ctx: SessionContext, filters: { status?: string; search?: string } = {}) {
  const params: unknown[] = []
  const clauses = [branchScope(ctx, 'a.branch_id', params)]
  if (filters.status) {
    params.push(filters.status)
    clauses.push(`l.status = $${params.length}`)
  }
  if (filters.search) {
    params.push(`%${filters.search}%`)
    const n = params.length
    clauses.push(`(l.reference LIKE $${n} OR a.asset_code LIKE $${n} OR a.name LIKE $${n} OR ru.full_name LIKE $${n})`)
  }
  return sql<AssetLoss>(
    `SELECT ${LOSS_COLS()} FROM asset_losses l ${LOSS_JOINS}
     WHERE ${clauses.join(' AND ')} ORDER BY l.reported_at DESC`,
    params,
  )
}

export function findAssetLoss(id: string) {
  return sqlOne<AssetLoss>(`SELECT ${LOSS_COLS()} FROM asset_losses l ${LOSS_JOINS} WHERE l.id = $1`, [id])
}

export class AssetLossError extends Error {}

export async function reportAssetLoss(
  ctx: SessionContext,
  input: {
    assetId: string
    lossType: AssetLossType
    circumstances: string
    evidenceReference: string | null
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
    }>(
      `SELECT id, asset_code, name, status, branch_id, custodian_user_id FROM fixed_assets WHERE id = $1 FOR UPDATE`,
      [input.assetId],
    )
    if (!asset) throw new AssetLossError('Asset not found.')
    if (['reported_missing', 'written_off_lost', 'disposed'].includes(asset.status)) {
      throw new AssetLossError('This asset is already reported missing, written off or disposed.')
    }
    const open = await tx.queryOne<{ id: string }>(
      `SELECT id FROM asset_losses WHERE asset_id = $1 AND status IN ('reported','investigating') LIMIT 1`,
      [asset.id],
    )
    if (open) throw new AssetLossError('An open loss case already exists for this asset.')
    await assertAssetBranchAccess(tx, ctx, asset.id)

    const id = newId('als')
    let reference: string
    do {
      reference = `LOSS-${new Date().getFullYear()}-${newId('als').slice(-6).toUpperCase()}`
    } while (await tx.queryOne<{ id: string }>(`SELECT id FROM asset_losses WHERE reference = $1`, [reference]))
    const timestamp = now()
    await tx.query(
      `INSERT INTO asset_losses
        (id, reference, asset_id, loss_type, reported_by, reported_at, circumstances, evidence_reference,
         status, previous_status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'reported',$9,$6,$6)`,
      [id, reference, asset.id, input.lossType, ctx.user.id, timestamp, input.circumstances, input.evidenceReference, asset.status],
    )
    await tx.query(`UPDATE fixed_assets SET status = 'reported_missing', updated_at = $1 WHERE id = $2`, [
      timestamp,
      asset.id,
    ])
    await tx.query(
      `INSERT INTO asset_events
        (asset_id, event_type, from_user_id, reference_type, reference_id, details, performed_by, performed_at)
       VALUES ($1,'reported_missing',$2,'asset_loss',$3,$4,$5,$6)`,
      [asset.id, asset.custodian_user_id, id, input.circumstances, ctx.user.id, timestamp],
    )
    const officers = await tx.query<{ id: string }>(
      `SELECT id FROM users WHERE status = 'active' AND role_id IN ('asset_management_officer','internal_auditor','facility_management_officer')`,
    )
    await notifyUsers(tx, officers.map((row) => row.id), {
      type: 'asset_loss',
      title: `Asset ${asset.asset_code} reported ${input.lossType}`,
      body: `${asset.name}: ${input.circumstances}`,
      entityType: 'asset_loss',
      entityId: id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'ASSET_LOSS_REPORTED',
        entityType: 'asset_loss',
        entityId: id,
        newValue: { reference, assetCode: asset.asset_code, lossType: input.lossType },
      },
      tx.query,
    )
    return { id, reference, assetCode: asset.asset_code }
  })
}

export async function investigateAssetLoss(
  ctx: SessionContext,
  id: string,
  input: {
    findings: string
    responsibleParty: string | null
    recovered: boolean
    notes: string | null
  },
) {
  return transaction(async (tx) => {
    const record = await tx.queryOne<AssetLoss>(
      `SELECT ${LOSS_COLS()} FROM asset_losses l ${LOSS_JOINS} WHERE l.id = $1 FOR UPDATE`,
      [id],
    )
    if (!record) throw new AssetLossError('Loss case not found.')
    if (record.status !== 'reported' && record.status !== 'investigating') {
      throw new AssetLossError('This loss case is already closed.')
    }
    await assertAssetBranchAccess(tx, ctx, record.assetId)
    const timestamp = now()
    await tx.query(
      `UPDATE asset_losses
       SET investigation_findings = $1, responsible_party = $2, status = $3, recovered_at = $4,
           updated_at = $5 WHERE id = $6`,
      [input.findings, input.responsibleParty, input.recovered ? 'recovered' : 'investigating', input.recovered ? timestamp : null, timestamp, record.id],
    )
    if (input.recovered) {
      await tx.query(`UPDATE fixed_assets SET status = $1, updated_at = $2 WHERE id = $3`, [
        record.previousStatus ?? 'in_stock',
        timestamp,
        record.assetId,
      ])
      await tx.query(
        `INSERT INTO asset_events
          (asset_id, event_type, reference_type, reference_id, details, performed_by, performed_at)
         VALUES ($1,'recovered','asset_loss',$2,$3,$4,$5)`,
        [record.assetId, record.id, input.findings, ctx.user.id, timestamp],
      )
    } else {
      await tx.query(
        `INSERT INTO asset_events
          (asset_id, event_type, reference_type, reference_id, details, performed_by, performed_at)
         VALUES ($1,'loss_investigation','asset_loss',$2,$3,$4,$5)`,
        [record.assetId, record.id, input.findings, ctx.user.id, timestamp],
      )
    }
    await notifyUsers(tx, [record.reportedBy], {
      type: 'asset_loss',
      title: `Loss case ${record.reference} updated`,
      body: `${record.assetCode} ${record.assetName}: ${input.recovered ? 'asset recovered' : 'investigation recorded'}.`,
      entityType: 'asset_loss',
      entityId: record.id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'ASSET_LOSS_INVESTIGATED',
        entityType: 'asset_loss',
        entityId: record.id,
        newValue: { recovered: input.recovered, findings: input.findings },
      },
      tx.query,
    )
    return record
  })
}

export async function decideAssetLoss(
  ctx: SessionContext,
  id: string,
  input: { decision: 'written_off' | 'recovered'; decisionReference: string; comments: string },
) {
  return transaction(async (tx) => {
    const record = await tx.queryOne<AssetLoss>(
      `SELECT ${LOSS_COLS()} FROM asset_losses l ${LOSS_JOINS} WHERE l.id = $1 FOR UPDATE`,
      [id],
    )
    if (!record) throw new AssetLossError('Loss case not found.')
    if (record.status === 'written_off' || record.status === 'recovered') {
      throw new AssetLossError('This loss case is already closed.')
    }
    if (record.reportedBy === ctx.user.id) {
      throw new AssetLossError('You cannot decide a loss case that you reported.')
    }
    if (input.decision === 'written_off' && !input.decisionReference.trim()) {
      throw new AssetLossError('Record the policy decision reference before writing the asset off.')
    }
    await assertAssetBranchAccess(tx, ctx, record.assetId)
    const timestamp = now()
    await tx.query(
      `UPDATE asset_losses
       SET status = $1, decided_by = $2, decided_at = $3, decision_reference = $4,
           recovered_at = CASE WHEN $1 = 'recovered' THEN $3 ELSE recovered_at END,
           investigation_findings = COALESCE(NULLIF($5, ''), investigation_findings), updated_at = $3
       WHERE id = $6`,
      [input.decision, ctx.user.id, timestamp, input.decisionReference, input.comments, record.id],
    )
    if (input.decision === 'written_off') {
      await tx.query(`UPDATE fixed_assets SET status = 'written_off_lost', updated_at = $1 WHERE id = $2`, [
        timestamp,
        record.assetId,
      ])
      await tx.query(
        `INSERT INTO asset_events
          (asset_id, event_type, reference_type, reference_id, details, performed_by, performed_at)
         VALUES ($1,'written_off_lost','asset_loss',$2,$3,$4,$5)`,
        [record.assetId, record.id, input.decisionReference, ctx.user.id, timestamp],
      )
    } else {
      await tx.query(`UPDATE fixed_assets SET status = $1, updated_at = $2 WHERE id = $3`, [
        record.previousStatus ?? 'in_stock',
        timestamp,
        record.assetId,
      ])
      await tx.query(
        `INSERT INTO asset_events
          (asset_id, event_type, reference_type, reference_id, details, performed_by, performed_at)
         VALUES ($1,'recovered','asset_loss',$2,$3,$4,$5)`,
        [record.assetId, record.id, input.comments || 'Recovery decision recorded.', ctx.user.id, timestamp],
      )
    }
    await notifyUsers(tx, [record.reportedBy], {
      type: 'asset_loss',
      title: `Loss case ${record.reference} closed`,
      body: `${record.assetCode} ${record.assetName}: ${input.decision.replaceAll('_', ' ')}.`,
      entityType: 'asset_loss',
      entityId: record.id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'ASSET_LOSS_DECIDED',
        entityType: 'asset_loss',
        entityId: record.id,
        newValue: { decision: input.decision, decisionReference: input.decisionReference },
      },
      tx.query,
    )
    return record
  })
}
