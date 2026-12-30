import 'server-only'
import type { ReturnStatus } from '@/lib/types'
import { writeAudit } from './audit'
import { newId, now, transaction, type SqlRunner } from './db'
import { postAcceptedReturnStock, refreshClearanceForReturn } from './queries-return-lifecycle'
import type { SessionContext } from './session'

export class ReturnResolutionError extends Error {}

async function recordReturnTransition(
  tx: SqlRunner,
  input: { id: string; from: ReturnStatus; to: ReturnStatus; action: string; userId: string; notes: string | null },
) {
  await tx.query(
    `INSERT INTO return_status_history
     (return_id,from_status,to_status,action,actor_user_id,notes,created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [input.id, input.from, input.to, input.action, input.userId, input.notes, now()],
  )
}

export async function startReturnRepair(ctx: SessionContext, id: string, input: {
  vendor: string | null
  description: string
  expectedCompletion: string | null
  cost: number
}) {
  return transaction(async (tx) => {
    const row = await tx.queryOne<{
      status: ReturnStatus
      repairQuantity: number
      disposalQuantity: number
      awaitingQuantity: number
      requestedBy: string
      itemId: string
      assetId: string | null
      givItemId: number | null
    }>(
      `SELECT status,repair_quantity AS \`repairQuantity\`,disposal_quantity AS \`disposalQuantity\`,
              awaiting_quantity AS \`awaitingQuantity\`,requested_by AS \`requestedBy\`,
              item_id AS \`itemId\`,asset_id AS \`assetId\`,giv_item_id AS \`givItemId\`
       FROM item_returns WHERE id=$1 FOR UPDATE`,
      [id],
    )
    if (!row) throw new ReturnResolutionError('Return not found.')
    if (Number(row.repairQuantity) <= 0) throw new ReturnResolutionError('There are no quantities awaiting repair.')
    if (row.requestedBy === ctx.user.id) throw new ReturnResolutionError('The return requester cannot manage its repair.')
    const currentRepair = await tx.queryOne<{ id: string; status: string }>(
      `SELECT id,status FROM return_repairs WHERE return_id=$1
       AND status NOT IN ('returned_from_repair','failed','cancelled') LIMIT 1 FOR UPDATE`,
      [id],
    )
    if (currentRepair) throw new ReturnResolutionError('A repair is already in progress for this return.')
    if (!Number.isFinite(input.cost) || input.cost < 0) throw new ReturnResolutionError('Repair cost must be zero or greater.')
    const timestamp = now()
    let reference: string
    do reference = `RPR-${new Date().getFullYear()}-${newId('rpr').slice(-6).toUpperCase()}`
    while (await tx.queryOne<{ id: string }>(`SELECT id FROM return_repairs WHERE reference=$1`, [reference]))
    const repairId = newId('rpr')
    await tx.query(
      `INSERT INTO return_repairs
       (id,reference,return_id,item_id,asset_id,vendor,description,start_date,expected_completion,cost,
        status,created_by,created_at,updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'sent_for_repair',$11,$12,$12)`,
      [repairId, reference, id, row.itemId, row.assetId, input.vendor, input.description,
       timestamp.slice(0, 10), input.expectedCompletion, input.cost, ctx.user.id, timestamp],
    )
    await tx.query(
      `INSERT INTO return_repair_history (repair_id,from_status,to_status,actor_user_id,notes,created_at)
       VALUES ($1,NULL,'sent_for_repair',$2,$3,$4)`,
      [repairId, ctx.user.id, input.description, timestamp],
    )
    const next: ReturnStatus = Number(row.disposalQuantity) > 0 ? 'awaiting_disposal_approval'
      : Number(row.awaitingQuantity) > 0 ? 'partially_resolved' : 'under_repair'
    await tx.query(`UPDATE item_returns SET repair_id=$1,status=$2,updated_at=$3 WHERE id=$4`,
      [repairId, next, timestamp, id])
    await recordReturnTransition(tx, { id, from: row.status, to: next, action: 'repair_started',
      userId: ctx.user.id, notes: reference })
    await refreshClearanceForReturn(tx, { id, assetId: row.assetId, givItemId: row.givItemId })
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'RETURN_REPAIR_STARTED',
      entityType: 'item_return', entityId: id, newValue: { repairId, reference, cost: input.cost } }, tx.query)
    return { repairId, reference, status: next }
  })
}

export async function completeReturnRepair(ctx: SessionContext, id: string, input: {
  repairId: string
  evidenceReference: string
  notes: string | null
}) {
  return transaction(async (tx) => {
    const row = await tx.queryOne<{
      status: ReturnStatus
      repairId: string | null
      requestedBy: string
      assetId: string | null
      givItemId: number | null
    }>(
      `SELECT status,repair_id AS \`repairId\`,requested_by AS \`requestedBy\`,
              asset_id AS \`assetId\`,giv_item_id AS \`givItemId\`
       FROM item_returns WHERE id=$1 FOR UPDATE`,
      [id],
    )
    if (!row) throw new ReturnResolutionError('Return not found.')
    if (!row.repairId || row.repairId !== input.repairId) throw new ReturnResolutionError('Repair record does not belong to this return.')
    if (row.requestedBy === ctx.user.id) throw new ReturnResolutionError('The return requester cannot complete its repair.')
    const repair = await tx.queryOne<{ status: string }>(
      `SELECT status FROM return_repairs WHERE id=$1 AND return_id=$2 FOR UPDATE`,
      [input.repairId, id],
    )
    if (!repair || !['sent_for_repair','under_repair'].includes(repair.status)) {
      throw new ReturnResolutionError('This repair is not awaiting completion.')
    }
    const timestamp = now()
    await tx.query(
      `UPDATE return_repairs SET status='re_inspection_required',actual_completion=$1,
       completion_notes=$2,evidence_reference=$3,updated_at=$4 WHERE id=$5`,
      [timestamp.slice(0, 10), input.notes, input.evidenceReference, timestamp, input.repairId],
    )
    await tx.query(
      `INSERT INTO return_repair_history (repair_id,from_status,to_status,actor_user_id,notes,created_at)
       VALUES ($1,$2,'re_inspection_required',$3,$4,$5)`,
      [input.repairId, repair.status, ctx.user.id, input.notes, timestamp],
    )
    const next: ReturnStatus = 'repaired_pending_inspection'
    await tx.query(`UPDATE item_returns SET status=$1,updated_at=$2 WHERE id=$3`, [next, timestamp, id])
    await recordReturnTransition(tx, { id, from: row.status, to: next, action: 'repair_completed',
      userId: ctx.user.id, notes: input.notes })
    await refreshClearanceForReturn(tx, { id, assetId: row.assetId, givItemId: row.givItemId })
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'RETURN_REPAIR_COMPLETED',
      entityType: 'item_return', entityId: id, newValue: { repairId: input.repairId, evidenceReference: input.evidenceReference } }, tx.query)
    return { status: next }
  })
}

export async function completeRepairAndReinspect(ctx: SessionContext, id: string, input: {
  repairId: string
  acceptedQuantity: number
  failedQuantity: number
  evidenceReference: string | null
  notes: string | null
}) {
  return transaction(async (tx) => {
    const row = await tx.queryOne<{
      status: ReturnStatus
      repairId: string | null
      repairQuantity: number
      disposalQuantity: number
      awaitingQuantity: number
      itemId: string
      locationId: string
      assetId: string | null
      givItemId: number | null
      returnType: 'consumable' | 'fixed_asset'
      requestedBy: string
      branchId: string
    }>(
      `SELECT status,repair_id AS \`repairId\`,repair_quantity AS \`repairQuantity\`,
              disposal_quantity AS \`disposalQuantity\`,awaiting_quantity AS \`awaitingQuantity\`,
              item_id AS \`itemId\`,location_id AS \`locationId\`,asset_id AS \`assetId\`,
              giv_item_id AS \`givItemId\`,return_type AS \`returnType\`,
              requested_by AS \`requestedBy\`,branch_id AS \`branchId\`
       FROM item_returns WHERE id=$1 FOR UPDATE`,
      [id],
    )
    if (!row) throw new ReturnResolutionError('Return not found.')
    if (row.status !== 'repaired_pending_inspection') throw new ReturnResolutionError('The repaired items must be returned before reinspection.')
    if (!row.repairId || row.repairId !== input.repairId) throw new ReturnResolutionError('Repair record does not belong to this return.')
    if (row.requestedBy === ctx.user.id) throw new ReturnResolutionError('The return requester cannot reinspect its repair.')
    if (!Number.isInteger(input.acceptedQuantity) || !Number.isInteger(input.failedQuantity) ||
        input.acceptedQuantity < 0 || input.failedQuantity < 0 ||
        input.acceptedQuantity + input.failedQuantity !== Number(row.repairQuantity)) {
      throw new ReturnResolutionError('Reinspection quantities must be non-negative whole numbers equal to the repair quantity.')
    }
    const repair = await tx.queryOne<{ status: string }>(
      `SELECT status FROM return_repairs WHERE id=$1 AND return_id=$2 FOR UPDATE`,
      [input.repairId, id],
    )
    if (!repair || repair.status !== 're_inspection_required') throw new ReturnResolutionError('Repair completion must be recorded before reinspection.')
    if (input.acceptedQuantity > 0) {
      if (row.returnType === 'consumable') {
        await postAcceptedReturnStock(tx, ctx, {
          itemId: row.itemId, locationId: row.locationId, quantity: input.acceptedQuantity,
          returnId: id, note: `Repair reinspection accepted return ${id}.`,
        })
      } else if (row.assetId) {
        await tx.query(
          `UPDATE fixed_assets SET status='in_stock',custodian_user_id=NULL,custodian_name=NULL,
           condition_status='good',updated_at=$1 WHERE id=$2`,
          [now(), row.assetId],
        )
        await tx.query(
          `INSERT INTO asset_events
           (asset_id,event_type,condition_status,reference_type,reference_id,details,performed_by,performed_at)
           VALUES ($1,'returned','good','item_return',$2,$3,$4,$5)`,
          [row.assetId, id, `Repaired asset accepted after reinspection ${id}.`, ctx.user.id, now()],
        )
      }
    }
    const remainingDisposal = Number(row.disposalQuantity) + input.failedQuantity
    const next: ReturnStatus = remainingDisposal > 0 ? 'awaiting_disposal_approval'
      : Number(row.awaitingQuantity) > 0 ? 'partially_resolved' : 'closed'
    const timestamp = now()
    await tx.query(
      `UPDATE item_returns SET restocked_quantity=restocked_quantity+$1,accepted_quantity=accepted_quantity+$1,
       repair_quantity=repair_quantity-$1-$2,disposal_quantity=disposal_quantity+$2,
       status=$3,resolution=CASE WHEN $3='closed' THEN 'closed' ELSE 'mixed' END,updated_at=$4 WHERE id=$5`,
      [input.acceptedQuantity, input.failedQuantity, next, timestamp, id],
    )
    await tx.query(
      `UPDATE return_repairs SET status='returned_from_repair',completion_notes=$1,
       evidence_reference=COALESCE($2,evidence_reference),updated_at=$3 WHERE id=$4`,
      [input.notes, input.evidenceReference, timestamp, input.repairId],
    )
    await tx.query(
      `INSERT INTO return_repair_history (repair_id,from_status,to_status,actor_user_id,notes,created_at)
       VALUES ($1,'re_inspection_required','returned_from_repair',$2,$3,$4)`,
      [input.repairId, ctx.user.id, input.notes, timestamp],
    )
    await recordReturnTransition(tx, { id, from: row.status, to: next, action: 'reinspected',
      userId: ctx.user.id, notes: input.notes })
    await refreshClearanceForReturn(tx, { id, assetId: row.assetId, givItemId: row.givItemId })
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'RETURN_REPAIR_REINSPECTED',
      entityType: 'item_return', entityId: id,
      newValue: { repairId: input.repairId, acceptedQuantity: input.acceptedQuantity,
        failedQuantity: input.failedQuantity, status: next } }, tx.query)
    return { status: next }
  })
}

export async function recommendReturnForDisposal(ctx: SessionContext, id: string, input: {
  evidenceReference: string
  notes: string | null
}) {
  return transaction(async (tx) => {
    const row = await tx.queryOne<{
      status: ReturnStatus
      disposalQuantity: number
      returnType: 'consumable' | 'fixed_asset'
      itemId: string
      locationId: string
      assetId: string | null
      requestedBy: string
    }>(
      `SELECT status,disposal_quantity AS \`disposalQuantity\`,return_type AS \`returnType\`,
              item_id AS \`itemId\`,location_id AS \`locationId\`,asset_id AS \`assetId\`,
              requested_by AS \`requestedBy\`
       FROM item_returns WHERE id=$1 FOR UPDATE`,
      [id],
    )
    if (!row) throw new ReturnResolutionError('Return not found.')
    if (Number(row.disposalQuantity) <= 0) throw new ReturnResolutionError('No quantity is proposed for disposal.')
    if (row.requestedBy === ctx.user.id) throw new ReturnResolutionError('The return requester cannot recommend its own disposal.')
    const timestamp = now()
    if (row.returnType === 'fixed_asset' && row.assetId) {
      const existing = await tx.queryOne<{ id: string; status: string }>(
        `SELECT id,status FROM asset_disposals WHERE return_id=$1 FOR UPDATE`,
        [id],
      )
      if (existing && existing.status !== 'rejected') throw new ReturnResolutionError('A disposal request already exists for this return.')
      if (existing) {
        await tx.query(
          `UPDATE asset_disposals SET reason=$1,condition_notes=$2,evidence_reference=$3,
           status='pending',requested_by=$4,requested_at=$5,decided_by=NULL,decided_at=NULL,
           decision_comments='',disposed_by=NULL,disposed_at=NULL,updated_at=$5 WHERE id=$6`,
          [input.notes ?? 'Returned asset proposed for disposal.', input.notes, input.evidenceReference,
           ctx.user.id, timestamp, existing.id],
        )
      } else {
        let reference: string
        do reference = `ADP-${new Date().getFullYear()}-${newId('adp').slice(-8).toUpperCase()}`
        while (await tx.queryOne<{ id: string }>(`SELECT id FROM asset_disposals WHERE reference=$1`, [reference]))
        await tx.query(
          `INSERT INTO asset_disposals
           (id,reference,asset_id,reason,condition_notes,proposed_method,status,requested_by,requested_at,
            evidence_reference,return_id,created_at,updated_at)
           VALUES ($1,$2,$3,$4,$5,'scrap','pending',$6,$7,$8,$9,$7,$7)`,
          [newId('adis'), reference, row.assetId, input.notes ?? 'Returned asset proposed for disposal.',
           input.notes, ctx.user.id, timestamp, input.evidenceReference, id],
        )
      }
    } else {
      const existing = await tx.queryOne<{ id: string; status: string }>(
        `SELECT id,status FROM stock_adjustments WHERE return_id=$1 AND reason='disposal' FOR UPDATE`,
        [id],
      )
      if (existing && existing.status !== 'rejected') throw new ReturnResolutionError('A disposal request already exists for this return.')
      if (existing) {
        await tx.query(
          `UPDATE stock_adjustments SET quantity=$1,explanation=$2,evidence_reference=$3,status='pending',
           requested_by=$4,requested_at=$5,decided_by=NULL,decided_at=NULL,decision_comments='',
           executed_by=NULL,executed_at=NULL,transaction_reference=NULL,updated_at=$5 WHERE id=$6`,
          [row.disposalQuantity, input.notes ?? 'Damaged returned quantity proposed for disposal.',
           input.evidenceReference, ctx.user.id, timestamp, existing.id],
        )
      } else {
        let reference: string
        do reference = `ADJ-${new Date().getFullYear()}-${newId('adj').slice(-8).toUpperCase()}`
        while (await tx.queryOne<{ id: string }>(`SELECT id FROM stock_adjustments WHERE reference=$1`, [reference]))
        await tx.query(
          `INSERT INTO stock_adjustments
           (id,reference,item_id,location_id,return_id,direction,reason,quantity,explanation,evidence_reference,
            status,requested_by,requested_at,created_at,updated_at)
           VALUES ($1,$2,$3,$4,$5,'decrease','disposal',$6,$7,$8,'pending',$9,$10,$10,$10)`,
          [newId('adj'), reference, row.itemId, row.locationId, id, row.disposalQuantity,
           input.notes ?? 'Damaged returned quantity proposed for disposal.', input.evidenceReference,
           ctx.user.id, timestamp],
        )
      }
    }
    await tx.query(`UPDATE item_returns SET status='awaiting_disposal_approval',updated_at=$1 WHERE id=$2`, [timestamp, id])
    await recordReturnTransition(tx, { id, from: row.status, to: 'awaiting_disposal_approval',
      action: 'disposal_submitted', userId: ctx.user.id, notes: input.notes })
    await refreshClearanceForReturn(tx, { id, assetId: row.assetId, givItemId: null })
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'RETURN_DISPOSAL_RECOMMENDED',
      entityType: 'item_return', entityId: id,
      newValue: { quantity: row.disposalQuantity, evidenceReference: input.evidenceReference } }, tx.query)
    return { status: 'awaiting_disposal_approval' as const }
  })
}

export async function decideReturnDisposal(ctx: SessionContext, id: string, input: {
  decision: 'approved' | 'rejected'
  comments: string
}) {
  return transaction(async (tx) => {
    const row = await tx.queryOne<{
      status: ReturnStatus
      returnType: 'consumable' | 'fixed_asset'
      disposalQuantity: number
      repairQuantity: number
      awaitingQuantity: number
      requestedBy: string
      assetId: string | null
      givItemId: number | null
      branchId: string
    }>(
      `SELECT status,return_type AS \`returnType\`,disposal_quantity AS \`disposalQuantity\`,
              repair_quantity AS \`repairQuantity\`,awaiting_quantity AS \`awaitingQuantity\`,
              requested_by AS \`requestedBy\`,asset_id AS \`assetId\`,giv_item_id AS \`givItemId\`,
              branch_id AS \`branchId\` FROM item_returns WHERE id=$1 FOR UPDATE`,
      [id],
    )
    if (!row) throw new ReturnResolutionError('Return not found.')
    if (Number(row.disposalQuantity) <= 0) throw new ReturnResolutionError('This return has no quantities awaiting disposal approval.')
    if (row.requestedBy === ctx.user.id) throw new ReturnResolutionError('The disposal approver must be independent from the Asset Management Officer recommendation.')
    const timestamp = now()
    let requestedBy: string | null = null
    if (row.returnType === 'fixed_asset') {
      const disposal = await tx.queryOne<{ id: string; status: string; requestedBy: string }>(
        `SELECT id,status,requested_by AS \`requestedBy\` FROM asset_disposals WHERE return_id=$1 FOR UPDATE`,
        [id],
      )
      if (!disposal || disposal.status !== 'pending') throw new ReturnResolutionError('No pending asset disposal recommendation exists.')
      if (disposal.requestedBy === ctx.user.id) throw new ReturnResolutionError('The Approving Authority cannot approve its own recommendation.')
      requestedBy = disposal.requestedBy
      await tx.query(
        `UPDATE asset_disposals SET status=$1,decided_by=$2,decided_at=$3,decision_comments=$4,updated_at=$3 WHERE id=$5`,
        [input.decision, ctx.user.id, timestamp, input.comments, disposal.id],
      )
    } else {
      const disposal = await tx.queryOne<{ id: string; status: string; requestedBy: string }>(
        `SELECT id,status,requested_by AS \`requestedBy\` FROM stock_adjustments WHERE return_id=$1 AND reason='disposal' FOR UPDATE`,
        [id],
      )
      if (!disposal || disposal.status !== 'pending') throw new ReturnResolutionError('No pending stock disposal recommendation exists.')
      if (disposal.requestedBy === ctx.user.id) throw new ReturnResolutionError('The Approving Authority cannot approve its own recommendation.')
      requestedBy = disposal.requestedBy
      await tx.query(
        `UPDATE stock_adjustments SET status=$1,decided_by=$2,decided_at=$3,decision_comments=$4,updated_at=$3 WHERE id=$5`,
        [input.decision, ctx.user.id, timestamp, input.comments, disposal.id],
      )
    }
    const next: ReturnStatus = input.decision === 'approved' ? 'awaiting_disposal_execution'
      : Number(row.repairQuantity) > 0 ? 'under_repair' : 'partially_resolved'
    await tx.query(`UPDATE item_returns SET status=$1,updated_at=$2 WHERE id=$3`, [next, timestamp, id])
    await recordReturnTransition(tx, { id, from: row.status, to: next,
      action: input.decision === 'approved' ? 'disposal_approved' : 'disposal_rejected',
      userId: ctx.user.id, notes: input.comments })
    await refreshClearanceForReturn(tx, { id, assetId: row.assetId, givItemId: row.givItemId })
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username,
      action: input.decision === 'approved' ? 'RETURN_DISPOSAL_APPROVED' : 'RETURN_DISPOSAL_REJECTED',
      entityType: 'item_return', entityId: id, newValue: { decision: input.decision, comments: input.comments } }, tx.query)
    return { status: next, requestedBy }
  })
}

export async function executeReturnDisposal(ctx: SessionContext, id: string, input: {
  method: 'sale' | 'donation' | 'scrap' | 'recycling' | 'other'
  evidenceReference: string
  proceedsAmount: number
  disposalCosts: number
  notes: string | null
}) {
  return transaction(async (tx) => {
    const row = await tx.queryOne<{
      status: ReturnStatus
      returnType: 'consumable' | 'fixed_asset'
      disposalQuantity: number
      repairQuantity: number
      awaitingQuantity: number
      itemId: string
      locationId: string
      assetId: string | null
      givItemId: number | null
    }>(
      `SELECT status,return_type AS \`returnType\`,disposal_quantity AS \`disposalQuantity\`,
              repair_quantity AS \`repairQuantity\`,awaiting_quantity AS \`awaitingQuantity\`,
              item_id AS \`itemId\`,location_id AS \`locationId\`,asset_id AS \`assetId\`,
              giv_item_id AS \`givItemId\` FROM item_returns WHERE id=$1 FOR UPDATE`,
      [id],
    )
    if (!row) throw new ReturnResolutionError('Return not found.')
    if (Number(row.disposalQuantity) <= 0) throw new ReturnResolutionError('This return has no quantities ready for disposal.')
    if (!input.evidenceReference.trim()) throw new ReturnResolutionError('Supporting disposal evidence is required.')
    if (![input.proceedsAmount, input.disposalCosts].every((amount) => Number.isFinite(amount) && amount >= 0)) {
      throw new ReturnResolutionError('Proceeds and costs must be valid non-negative ETB amounts.')
    }
    const timestamp = now()
    if (row.returnType === 'fixed_asset' && row.assetId) {
      const disposal = await tx.queryOne<{ id: string; status: string; decidedBy: string | null }>(
        `SELECT id,status,decided_by AS \`decidedBy\` FROM asset_disposals WHERE return_id=$1 FOR UPDATE`,
        [id],
      )
      if (!disposal || disposal.status !== 'approved') throw new ReturnResolutionError('No approved asset disposal is ready for execution.')
      if (disposal.decidedBy === ctx.user.id) throw new ReturnResolutionError('The Approving Authority cannot execute the disposal it approved.')
      const profile = await tx.queryOne<{ assetId: string }>(
        `SELECT asset_id AS \`assetId\` FROM asset_financial_profiles WHERE asset_id=$1`,
        [row.assetId],
      )
      await tx.query(
        `UPDATE asset_disposals SET status='completed',method=$1,disposed_by=$2,disposed_at=$3,
         evidence_reference=$4,proceeds_amount=$5,disposal_costs=$6,
         financial_status=$7,updated_at=$3 WHERE id=$8 AND status='approved'`,
        [input.method, ctx.user.id, timestamp, input.evidenceReference, input.proceedsAmount,
         input.disposalCosts, profile ? 'pending' : 'not_capitalized', disposal.id],
      )
      const asset = await tx.queryOne<{ status: string }>(
        `SELECT status FROM fixed_assets WHERE id=$1 FOR UPDATE`, [row.assetId],
      )
      if (!asset || asset.status === 'disposed') throw new ReturnResolutionError('The fixed asset has already been disposed.')
      await tx.query(
        `UPDATE fixed_assets SET status='disposed',custodian_user_id=NULL,custodian_name=NULL,
         updated_at=$1,notes=COALESCE($2,notes) WHERE id=$3`,
        [timestamp, input.notes, row.assetId],
      )
      await tx.query(
        `INSERT INTO asset_events
         (asset_id,event_type,reference_type,reference_id,details,performed_by,performed_at)
         VALUES ($1,'disposed','asset_disposal',$2,$3,$4,$5)`,
        [row.assetId, disposal.id, `${input.method}: ${input.evidenceReference}`, ctx.user.id, timestamp],
      )
    } else {
      const adjustment = await tx.queryOne<{
        id: string
        status: string
        executedBy: string | null
        decidedBy: string | null
      }>(
        `SELECT id,status,executed_by AS \`executedBy\`,decided_by AS \`decidedBy\`
         FROM stock_adjustments WHERE return_id=$1 AND reason='disposal' FOR UPDATE`,
        [id],
      )
      if (!adjustment || adjustment.status !== 'approved') throw new ReturnResolutionError('No approved stock disposal is ready for execution.')
      if (adjustment.executedBy) throw new ReturnResolutionError('This stock disposal has already been executed.')
      if (adjustment.decidedBy === ctx.user.id) throw new ReturnResolutionError('The Approving Authority cannot execute the disposal it approved.')
      const balance = await tx.queryOne<{ onHandQuantity: number; reservedQuantity: number }>(
        `SELECT on_hand_quantity AS \`onHandQuantity\`,reserved_quantity AS \`reservedQuantity\`
         FROM stock_balances WHERE item_id=$1 AND location_id=$2 FOR UPDATE`,
        [row.itemId, row.locationId],
      )
      const reference = `STX-${new Date().getFullYear()}-${newId('stx').slice(-8).toUpperCase()}`
      await tx.query(
        `INSERT INTO stock_transactions
         (reference,transaction_type,direction,item_id,location_id,quantity,balance_after,performed_by,performed_at,note)
         VALUES ($1,'ADJUSTMENT','out',$2,$3,$4,$5,$6,$7,$8)`,
        [reference, row.itemId, row.locationId, row.disposalQuantity,
         Number(balance?.onHandQuantity ?? 0) - Number(balance?.reservedQuantity ?? 0), ctx.user.id, timestamp,
         `Approved returned quantity disposed; it was excluded from available stock. ${input.evidenceReference}`],
      )
      await tx.query(
        `UPDATE stock_adjustments SET executed_by=$1,executed_at=$2,transaction_reference=$3,updated_at=$2
         WHERE id=$4 AND status='approved' AND executed_by IS NULL`,
        [ctx.user.id, timestamp, reference, adjustment.id],
      )
    }
    const next: ReturnStatus = Number(row.repairQuantity) > 0 ? 'under_repair'
      : Number(row.awaitingQuantity) > 0 ? 'partially_resolved' : 'closed'
    await tx.query(
      `UPDATE item_returns SET disposed_quantity=disposed_quantity+disposal_quantity,
       disposal_quantity=0,status=$1,resolution=CASE WHEN $1='closed' THEN 'closed' ELSE 'mixed' END,
       closed_by=CASE WHEN $1='closed' THEN $2 ELSE closed_by END,
       closed_at=CASE WHEN $1='closed' THEN $3 ELSE closed_at END,updated_at=$3 WHERE id=$4`,
      [next, ctx.user.id, timestamp, id],
    )
    await recordReturnTransition(tx, { id, from: 'awaiting_disposal_execution', to: next,
      action: next === 'closed' ? 'closed' : 'disposal_executed', userId: ctx.user.id, notes: input.notes })
    await refreshClearanceForReturn(tx, { id, assetId: row.assetId, givItemId: row.givItemId })
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'RETURN_DISPOSAL_EXECUTED',
      entityType: 'item_return', entityId: id,
      newValue: { quantity: row.disposalQuantity, method: input.method, proceedsAmount: input.proceedsAmount,
        disposalCosts: input.disposalCosts, evidenceReference: input.evidenceReference } }, tx.query)
    return { status: next }
  })
}
