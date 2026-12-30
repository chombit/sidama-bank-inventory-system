import 'server-only'
import type { ReturnReason, ReturnStatus } from '@/lib/types'
import { writeAudit } from './audit'
import { newId, now, sql, transaction, type SqlRunner } from './db'
import { can, canAccessBranch } from './access'
import type { SessionContext } from './session'

export class ReturnLifecycleError extends Error {}

export interface EmployeeReturnSource {
  id: string
  sourceType: 'giv' | 'asset'
  sourceId: number | string
  label: string
  outstandingQuantity: number
}

export async function postAcceptedReturnStock(
  tx: SqlRunner,
  ctx: SessionContext,
  input: { itemId: string; locationId: string; quantity: number; returnId: string; note: string },
) {
  if (!Number.isInteger(input.quantity) || input.quantity <= 0) {
    throw new ReturnLifecycleError('Only a positive serviceable quantity can be posted to stock.')
  }
  const timestamp = now()
  await tx.query(
    `INSERT INTO stock_balances (id,item_id,location_id,on_hand_quantity,reserved_quantity,updated_at)
     VALUES ($1,$2,$3,$4,0,$5)
     ON DUPLICATE KEY UPDATE on_hand_quantity=on_hand_quantity+$4,updated_at=$5`,
    [newId('sb'), input.itemId, input.locationId, input.quantity, timestamp],
  )
  const balance = await tx.queryOne<{ onHandQuantity: number; reservedQuantity: number }>(
    `SELECT on_hand_quantity AS \`onHandQuantity\`,reserved_quantity AS \`reservedQuantity\`
     FROM stock_balances WHERE item_id=$1 AND location_id=$2 FOR UPDATE`,
    [input.itemId, input.locationId],
  )
  if (!balance) throw new ReturnLifecycleError('Unable to verify the updated stock balance.')
  await tx.query(
    `INSERT INTO stock_transactions
     (reference,transaction_type,direction,item_id,location_id,quantity,balance_after,performed_by,performed_at,note)
     VALUES ($1,'RETURN','in',$2,$3,$4,$5,$6,$7,$8)`,
    [`STX-${new Date().getFullYear()}-${newId('stx').slice(-8).toUpperCase()}`,
     input.itemId, input.locationId, input.quantity,
     Number(balance.onHandQuantity) - Number(balance.reservedQuantity), ctx.user.id, timestamp, input.note],
  )
}

export async function refreshClearanceForReturn(
  tx: SqlRunner,
  input: { id: string; assetId: string | null; givItemId: number | null; clearanceId?: string },
) {
  const timestamp = now()
  if (input.assetId) {
    const asset = await tx.queryOne<{ status: string }>(
      `SELECT status FROM fixed_assets WHERE id=$1`,
      [input.assetId],
    )
    const returnState = await tx.queryOne<{ status: ReturnStatus }>(
      `SELECT status FROM item_returns WHERE id=$1`,
      [input.id],
    )
    const resolved = (asset?.status === 'in_stock' || asset?.status === 'disposed') &&
      ['closed','restocked','disposed'].includes(returnState?.status ?? '')
    const inProgress = Boolean(returnState && !['closed','cancelled','rejected','restocked','disposed'].includes(returnState.status))
    await tx.query(
      `UPDATE clearance_items SET return_id=$1,
       returned_quantity=CASE WHEN $2 THEN expected_quantity ELSE 0 END,
       decision=CASE WHEN $2 THEN 'returned' ELSE 'pending' END,
       status=CASE WHEN $2 THEN 'returned' ELSE 'outstanding' END,
       resolution_status=CASE WHEN $2 THEN 'resolved' WHEN $3 THEN 'in_progress' ELSE 'outstanding' END,
       blocked_reason=CASE WHEN $2 THEN NULL WHEN $3 THEN 'The asset return is not at a final accepted resolution.'
         ELSE 'The asset remains outstanding.' END,updated_at=$4
       WHERE asset_id=$5 AND ($6 IS NULL OR clearance_id=$6)`,
      [input.id, resolved ? 1 : 0, inProgress ? 1 : 0, timestamp, input.assetId, input.clearanceId ?? null],
    )
    return
  }
  if (!input.givItemId) return
  const rows = await tx.query<{
    id: string
    expectedQuantity: number
  }>(
    `SELECT id,expected_quantity AS \`expectedQuantity\`
     FROM clearance_items WHERE giv_item_id=$1 AND ($2 IS NULL OR clearance_id=$2)`,
    [input.givItemId, input.clearanceId ?? null],
  )
  if (!rows.length) return
  const totals = await tx.queryOne<{ resolvedQuantity: number; inProgress: number }>(
    `SELECT COALESCE(SUM(CASE WHEN status IN ('closed','restocked','disposed')
                    THEN requested_quantity ELSE 0 END),0) AS \`resolvedQuantity\`,
            COALESCE(SUM(CASE WHEN status NOT IN ('cancelled','rejected','closed','restocked','disposed')
                    THEN 1 ELSE 0 END),0) AS \`inProgress\`
     FROM item_returns WHERE giv_item_id=$1`,
    [input.givItemId],
  )
  for (const row of rows) {
    const resolvedQuantity = Math.min(Number(row.expectedQuantity), Number(totals?.resolvedQuantity ?? 0))
    const complete = resolvedQuantity >= Number(row.expectedQuantity)
    const inProgress = Number(totals?.inProgress ?? 0) > 0
    await tx.query(
      `UPDATE clearance_items SET return_id=$1,returned_quantity=$2,
       decision=CASE WHEN $3 THEN 'returned' ELSE 'pending' END,
       status=CASE WHEN $3 THEN 'returned' ELSE 'outstanding' END,
       resolution_status=CASE WHEN $3 THEN 'resolved' WHEN $4 THEN 'in_progress' ELSE 'outstanding' END,
       blocked_reason=CASE WHEN $3 THEN NULL WHEN $4 THEN 'Return inspection, repair, or disposal remains unresolved.'
         ELSE 'Issued quantities remain outstanding.' END,updated_at=$5 WHERE id=$6`,
      [input.id, resolvedQuantity, complete ? 1 : 0, inProgress ? 1 : 0, timestamp, row.id],
    )
  }
}

export async function createEmployeeReturn(ctx: SessionContext, input: {
  givItemId: number | null
  assetId: string | null
  quantity: number
  reason: ReturnReason
  evidenceReference: string | null
  notes: string | null
}) {
  return transaction(async (tx) => {
    if (!input.givItemId && !input.assetId) throw new ReturnLifecycleError('Reference an original GIV line or fixed asset.')
    if (!Number.isInteger(input.quantity) || input.quantity <= 0) throw new ReturnLifecycleError('Quantity must be a positive whole number.')
    let givId: string | null = null
    let itemId: string | null = null
    let locationId: string | null = null
    let branchId: string | null = null
    let departmentId: string | null = ctx.user.departmentId
    if (input.givItemId) {
      const line = await tx.queryOne<{
        givId: string; itemId: string; quantity: number; locationId: string; branchId: string
        departmentId: string | null; issuedToUser: string | null
      }>(
        `SELECT gi.giv_id AS \`givId\`,gi.item_id AS \`itemId\`,gi.quantity,g.location_id AS \`locationId\`,
                l.branch_id AS \`branchId\`,g.department_id AS \`departmentId\`,g.issued_to_user AS \`issuedToUser\`
         FROM giv_items gi JOIN goods_issue_vouchers g ON g.id=gi.giv_id
         JOIN locations l ON l.id=g.location_id WHERE gi.id=$1 FOR UPDATE`,
        [input.givItemId],
      )
      if (!line) throw new ReturnLifecycleError('Original GIV line not found.')
      if (line.issuedToUser !== ctx.user.id) throw new ReturnLifecycleError('This GIV line was not issued to the current employee.')
      const used = await tx.queryOne<{ used: number }>(
        `SELECT COALESCE(SUM(requested_quantity),0) AS used FROM item_returns
         WHERE giv_item_id=$1 AND status NOT IN ('cancelled','rejected')`,
        [input.givItemId],
      )
      const outstanding = Number(line.quantity) - Number(used?.used ?? 0)
      if (input.quantity > outstanding) throw new ReturnLifecycleError(`Quantity exceeds the outstanding GIV quantity (${outstanding}).`)
      givId = line.givId
      itemId = line.itemId
      locationId = line.locationId
      branchId = line.branchId
      departmentId = line.departmentId
    } else {
      const asset = await tx.queryOne<{
        itemId: string | null; branchId: string; departmentId: string | null
        locationId: string | null; custodianUserId: string | null; status: string
      }>(
        `SELECT item_id AS \`itemId\`,branch_id AS \`branchId\`,department_id AS \`departmentId\`,
                location_id AS \`locationId\`,custodian_user_id AS \`custodianUserId\`,status
         FROM fixed_assets WHERE id=$1 FOR UPDATE`,
        [input.assetId],
      )
      if (!asset) throw new ReturnLifecycleError('Fixed asset not found.')
      if (asset.custodianUserId !== ctx.user.id) throw new ReturnLifecycleError('The current employee is not the asset custodian.')
      if (asset.status === 'pending_acknowledgement') {
        throw new ReturnLifecycleError('Acknowledge receipt of this asset before raising a return.')
      }
      if (['disposed','written_off_lost','reported_missing'].includes(asset.status)) throw new ReturnLifecycleError('The asset cannot be returned in its current state.')
      if (input.quantity !== 1) throw new ReturnLifecycleError('A fixed asset return quantity must be 1.')
      const open = await tx.queryOne<{ id: string }>(
        `SELECT id FROM item_returns WHERE asset_id=$1 AND status NOT IN ('closed','cancelled','restocked','disposed') LIMIT 1`,
        [input.assetId],
      )
      if (open) throw new ReturnLifecycleError('This fixed asset already has an open return.')
      itemId = asset.itemId
      locationId = asset.locationId
      branchId = asset.branchId
      departmentId = asset.departmentId
    }
    if (!itemId || !locationId || !branchId) {
      throw new ReturnLifecycleError(input.assetId
        ? 'This fixed asset is not linked to a catalogue item or location; link it to an item before returning it.'
        : 'The source has no stock/location reference.')
    }
    let reference: string
    do reference = `RET-${new Date().getFullYear()}-${newId('ret').slice(-6).toUpperCase()}`
    while (await tx.queryOne<{ id: string }>(`SELECT id FROM item_returns WHERE reference=$1 LIMIT 1`, [reference]))
    const id = newId('ret')
    const timestamp = now()
    await tx.query(
      `INSERT INTO item_returns
       (id,reference,return_type,giv_id,giv_item_id,asset_id,branch_id,department_id,requested_by,
        requested_at,item_id,location_id,quantity,requested_quantity,received_quantity,accepted_quantity,
        restocked_quantity,repair_quantity,disposal_quantity,disposed_quantity,awaiting_quantity,
        reason,item_condition,outcome,status,resolution,returning_user_id,returning_name,
        evidence_reference,inspection_notes,returned_at,legacy_record)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13,0,0,0,0,0,0,$13,$14,'serviceable',
               'inspection','pending_department_approval','pending',$9,$15,$16,$17,$10,0)`,
      [id, reference, input.assetId ? 'fixed_asset' : 'consumable', givId, input.givItemId, input.assetId,
       branchId, departmentId, ctx.user.id, timestamp, itemId, locationId, input.quantity, input.reason,
       ctx.user.fullName, input.evidenceReference, input.notes],
    )
    await tx.query(
      `INSERT INTO return_status_history
      (return_id,from_status,to_status,action,actor_user_id,reason,notes,created_at)
      VALUES ($1,NULL,'pending_department_approval','submitted',$2,$3,$4,$5)`,
      [id, ctx.user.id, input.reason, input.notes, timestamp],
    )
    await refreshClearanceForReturn(tx, { id, assetId: input.assetId, givItemId: input.givItemId })
    await writeAudit({
      userId: ctx.user.id, username: ctx.user.username, action: 'RETURN_REQUESTED',
      entityType: 'item_return', entityId: id,
      newValue: { reference, givItemId: input.givItemId, assetId: input.assetId, quantity: input.quantity },
    }, tx.query)
    return { id, reference }
  })
}

export async function listEmployeeReturnSources(ctx: SessionContext): Promise<EmployeeReturnSource[]> {
  const givLines = await sql<{
    id: number
    itemCode: string
    itemName: string
    unit: string
    quantity: number
    outstanding: number
  }>(
    `SELECT gi.id,i.item_code AS \`itemCode\`,i.name AS \`itemName\`,
            i.unit_of_measurement AS \`unit\`,gi.quantity,
            gi.quantity-COALESCE((SELECT SUM(r.requested_quantity) FROM item_returns r
            WHERE r.giv_item_id=gi.id AND r.status NOT IN ('cancelled','rejected')),0) AS outstanding
     FROM giv_items gi
     JOIN goods_issue_vouchers g ON g.id=gi.giv_id
     JOIN items i ON i.id=gi.item_id
     WHERE g.issued_to_user=$1
     ORDER BY g.issue_date DESC,gi.id`,
    [ctx.user.id],
  )
  const assets = await sql<{
    id: string
    assetCode: string
    name: string
  }>(
    `SELECT a.id,a.asset_code AS \`assetCode\`,a.name
     FROM fixed_assets a
     WHERE a.custodian_user_id=$1 AND a.status NOT IN ('disposed','written_off_lost','reported_missing','pending_acknowledgement')
       AND NOT EXISTS (SELECT 1 FROM item_returns r WHERE r.asset_id=a.id
         AND r.status NOT IN ('closed','cancelled','restocked','disposed'))
     ORDER BY a.asset_code`,
    [ctx.user.id],
  )
  return [
    ...givLines
      .filter((line) => Number(line.outstanding) > 0)
      .map((line) => ({
        id: `giv:${line.id}`,
        sourceType: 'giv' as const,
        sourceId: Number(line.id),
        label: `${line.itemCode} — ${line.itemName}; ${line.outstanding} of ${line.quantity} ${line.unit} outstanding`,
        outstandingQuantity: Number(line.outstanding),
      })),
    ...assets.map((asset) => ({
      id: `asset:${asset.id}`,
      sourceType: 'asset' as const,
      sourceId: asset.id,
      label: `${asset.assetCode} — ${asset.name}`,
      outstandingQuantity: 1,
    })),
  ]
}

export async function listLifecycleReturns(ctx: SessionContext) {
  const params: unknown[] = []
  let scope = 'TRUE'
  if (!can(ctx, 'scope.all_branches')) {
    if (can(ctx, 'returns.review') && can(ctx, 'scope.department')) {
      if (!ctx.user.departmentId) return []
      params.push(ctx.user.departmentId)
      scope = `r.department_id=$${params.length}`
    } else if (can(ctx, 'returns.create') && !can(ctx, 'returns.inspect') && !can(ctx, 'returns.review')) {
      params.push(ctx.user.id)
      scope = `r.requested_by=$${params.length}`
    } else {
      params.push(ctx.user.branchId)
      scope = `r.branch_id=$${params.length}`
    }
  }
  return sql<{
    id: string
    reference: string
    returnType: 'consumable' | 'fixed_asset'
    itemCode: string
    itemName: string
    requestedBy: string
    requestedByName: string
    requestedQuantity: number
    receivedQuantity: number
    acceptedQuantity: number
    repairQuantity: number
    disposalQuantity: number
    disposedQuantity: number
    awaitingQuantity: number
    status: ReturnStatus
    repairId: string | null
    repairStatus: string | null
    disposalStatus: string | null
    reason: ReturnReason
    createdAt: string
    departmentComments: string | null
    evidenceReference: string | null
  }>(
    `SELECT r.id,r.reference,r.return_type AS \`returnType\`,i.item_code AS \`itemCode\`,i.name AS \`itemName\`,
            r.requested_by AS \`requestedBy\`,u.full_name AS \`requestedByName\`,
            r.requested_quantity AS \`requestedQuantity\`,r.received_quantity AS \`receivedQuantity\`,
            r.accepted_quantity AS \`acceptedQuantity\`,r.repair_quantity AS \`repairQuantity\`,
            r.disposal_quantity AS \`disposalQuantity\`,r.disposed_quantity AS \`disposedQuantity\`,
            r.awaiting_quantity AS \`awaitingQuantity\`,r.status,r.repair_id AS \`repairId\`,
            (SELECT rr.status FROM return_repairs rr WHERE rr.return_id=r.id ORDER BY rr.created_at DESC LIMIT 1) AS \`repairStatus\`,
            COALESCE(
              (SELECT ad.status FROM asset_disposals ad WHERE ad.return_id=r.id ORDER BY ad.requested_at DESC LIMIT 1),
              (SELECT sa.status FROM stock_adjustments sa WHERE sa.return_id=r.id AND sa.reason='disposal' ORDER BY sa.requested_at DESC LIMIT 1)
            ) AS \`disposalStatus\`,
            r.reason,r.requested_at AS \`createdAt\`,r.department_comments AS \`departmentComments\`,
            r.evidence_reference AS \`evidenceReference\`
     FROM item_returns r
     JOIN items i ON i.id=r.item_id
     LEFT JOIN users u ON u.id=r.requested_by
     WHERE ${scope}
     ORDER BY r.requested_at DESC,r.created_at DESC`,
    params,
  )
}

export async function reviewEmployeeReturn(ctx: SessionContext, id: string,
  decision: 'approved' | 'returned_for_correction' | 'rejected', comments: string | null) {
  return transaction(async (tx) => {
    const row = await tx.queryOne<{
      status: ReturnStatus
      requestedBy: string
      branchId: string
      departmentId: string | null
      assetId: string | null
      givItemId: number | null
    }>(
      `SELECT status,requested_by AS \`requestedBy\`,branch_id AS \`branchId\`,
              department_id AS \`departmentId\`,asset_id AS \`assetId\`,
              giv_item_id AS \`givItemId\`
       FROM item_returns WHERE id=$1 FOR UPDATE`, [id],
    )
    if (!row) throw new ReturnLifecycleError('Return not found.')
    if (row.status !== 'pending_department_approval' && row.status !== 'returned_for_correction') {
      throw new ReturnLifecycleError('Return is not awaiting Department Head review.')
    }
    if (row.requestedBy === ctx.user.id) throw new ReturnLifecycleError('You cannot review your own return request.')
    if (can(ctx, 'scope.department') && row.departmentId !== ctx.user.departmentId) {
      throw new ReturnLifecycleError('This return is outside your department.')
    }
    if (!can(ctx, 'scope.all_branches') && row.branchId !== ctx.user.branchId) {
      throw new ReturnLifecycleError('This return is outside your branch.')
    }
    if (decision !== 'approved' && !comments?.trim()) throw new ReturnLifecycleError('Record a reason for rejection or correction.')
    const next: ReturnStatus = decision === 'approved' ? 'approved'
      : decision === 'returned_for_correction' ? 'returned_for_correction' : 'rejected'
    const from = row.status
    const timestamp = now()
    await tx.query(
      `UPDATE item_returns SET status=$1,department_approved_by=$2,department_approved_at=$3,
       department_comments=$4,updated_at=$3 WHERE id=$5`,
      [next, ctx.user.id, timestamp, comments, id],
    )
    await tx.query(
      `INSERT INTO return_status_history
       (return_id,from_status,to_status,action,actor_user_id,reason,notes,created_at)
       VALUES ($1,$2,$3,'department_review',$4,$5,$5,$6)`,
      [id, from, next, ctx.user.id, comments, timestamp],
    )
    await refreshClearanceForReturn(tx, { id, assetId: row.assetId, givItemId: row.givItemId })
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'RETURN_DEPARTMENT_REVIEW',
      entityType: 'item_return', entityId: id, newValue: { decision, comments } }, tx.query)
    return { status: next }
  })
}

export async function resubmitEmployeeReturn(ctx: SessionContext, id: string, input: {
  reason: ReturnReason
  evidenceReference: string | null
  notes: string | null
}) {
  return transaction(async (tx) => {
    const row = await tx.queryOne<{
      status: ReturnStatus
      requestedBy: string
      assetId: string | null
      givItemId: number | null
    }>(
      `SELECT status,requested_by AS \`requestedBy\`,asset_id AS \`assetId\`,
              giv_item_id AS \`givItemId\` FROM item_returns WHERE id=$1 FOR UPDATE`,
      [id],
    )
    if (!row) throw new ReturnLifecycleError('Return not found.')
    if (row.requestedBy !== ctx.user.id) throw new ReturnLifecycleError('Only the requesting employee can correct this return.')
    if (row.status !== 'returned_for_correction') throw new ReturnLifecycleError('This return is not awaiting correction.')
    const timestamp = now()
    await tx.query(
      `UPDATE item_returns SET reason=$1,evidence_reference=$2,inspection_notes=$3,status='pending_department_approval',
       department_approved_by=NULL,department_approved_at=NULL,department_comments=NULL,updated_at=$4 WHERE id=$5`,
      [input.reason, input.evidenceReference, input.notes, timestamp, id],
    )
    await tx.query(
      `INSERT INTO return_status_history
       (return_id,from_status,to_status,action,actor_user_id,reason,notes,created_at)
       VALUES ($1,'returned_for_correction','pending_department_approval','submitted',$2,$3,$4,$5)`,
      [id, ctx.user.id, input.reason, input.notes, timestamp],
    )
    await refreshClearanceForReturn(tx, { id, assetId: row.assetId, givItemId: row.givItemId })
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'RETURN_RESUBMITTED',
      entityType: 'item_return', entityId: id, newValue: { reason: input.reason } }, tx.query)
    return { status: 'pending_department_approval' as const }
  })
}

export interface MixedInspectionInput {
  receivedQuantity: number
  acceptedQuantity: number
  repairQuantity: number
  disposalQuantity: number
  awaitingQuantity: number
  condition: 'new' | 'good' | 'fair' | 'poor' | 'damaged'
  notes: string | null
  evidenceReference: string | null
}

export async function receiveAndInspectReturn(ctx: SessionContext, id: string, input: MixedInspectionInput) {
  return transaction(async (tx) => {
    const row = await tx.queryOne<{
      status: ReturnStatus; requestedQuantity: number; itemId: string; locationId: string
      returnType: 'consumable' | 'fixed_asset'; assetId: string | null; givItemId: number | null
      branchId: string; custodianUserId: string | null; requestedBy: string
    }>(
      `SELECT status,requested_quantity AS \`requestedQuantity\`,item_id AS \`itemId\`,
              location_id AS \`locationId\`,return_type AS \`returnType\`,asset_id AS \`assetId\`,
              giv_item_id AS \`givItemId\`,branch_id AS \`branchId\`,requested_by AS \`requestedBy\`,
              (SELECT custodian_user_id FROM locations WHERE id=item_returns.location_id) AS \`custodianUserId\`
       FROM item_returns WHERE id=$1 FOR UPDATE`,
      [id],
    )
    if (!row) throw new ReturnLifecycleError('Return not found.')
    if (row.status !== 'approved' && row.status !== 'received') throw new ReturnLifecycleError('Return is not approved for receipt.')
    if (!canAccessBranch(ctx, row.branchId)) throw new ReturnLifecycleError('This return is outside your branch.')
    if (can(ctx, 'scope.own_locations') && row.custodianUserId !== ctx.user.id) {
      throw new ReturnLifecycleError('You can only inspect returns at a location in your custody.')
    }
    if (row.requestedBy === ctx.user.id) throw new ReturnLifecycleError('The return requester cannot perform the Asset Management Officer inspection.')
    const quantities = [input.acceptedQuantity, input.repairQuantity, input.disposalQuantity, input.awaitingQuantity]
    if (quantities.some((n) => !Number.isInteger(n) || n < 0)) throw new ReturnLifecycleError('Resolution quantities must be whole numbers.')
    if (input.receivedQuantity !== Number(row.requestedQuantity) || quantities.reduce((a, b) => a + b, 0) !== input.receivedQuantity) {
      throw new ReturnLifecycleError('Received and resolved quantities must equal the requested quantity.')
    }
    await tx.query(
      `INSERT INTO return_inspections
       (id,return_id,inspection_date,inspector_user_id,condition_status,damage_description,notes,
        recommended_action,serviceable_quantity,repair_quantity,disposal_quantity,awaiting_quantity,
        resolved_quantity,evidence_reference,created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [newId('rin'), id, now().slice(0, 10), ctx.user.id, input.condition, input.notes, input.notes,
       input.awaitingQuantity > 0 ? 'mixed' : input.repairQuantity > 0 ? 'repair' : input.disposalQuantity > 0 ? 'disposal' : 'restock',
       input.acceptedQuantity, input.repairQuantity, input.disposalQuantity, input.awaitingQuantity,
       input.acceptedQuantity + input.repairQuantity + input.disposalQuantity, input.evidenceReference, now()],
    )
    if (row.returnType === 'fixed_asset' && input.acceptedQuantity > 1) {
      throw new ReturnLifecycleError('A fixed asset return can accept at most one asset.')
    }
    if (input.acceptedQuantity > 0) {
      if (row.returnType === 'consumable') {
        await postAcceptedReturnStock(tx, ctx, {
          itemId: row.itemId, locationId: row.locationId, quantity: input.acceptedQuantity,
          returnId: id, note: `Serviceable quantities from return ${id}.`,
        })
      } else if (row.assetId) {
        await tx.query(
          `UPDATE fixed_assets SET status='in_stock',custodian_user_id=NULL,custodian_name=NULL,
           condition_status=$1,updated_at=$2 WHERE id=$3 AND status NOT IN ('disposed','written_off_lost','reported_missing')`,
          [input.condition, now(), row.assetId],
        )
        await tx.query(
          `INSERT INTO asset_events
           (asset_id,event_type,condition_status,reference_type,reference_id,details,performed_by,performed_at)
           VALUES ($1,'returned', $2,'item_return',$3,$4,$5,$6)`,
          [row.assetId, input.condition, id, `Serviceable asset returned under ${id}.`, ctx.user.id, now()],
        )
      }
    }
    const status: ReturnStatus =
      input.awaitingQuantity > 0 ? 'partially_resolved'
      : input.repairQuantity > 0 ? 'under_repair'
      : input.disposalQuantity > 0 ? 'awaiting_disposal_approval'
      : 'closed'
    await tx.query(
      `UPDATE item_returns SET received_by=$1,received_at=$2,received_quantity=$3,
       accepted_quantity=$4,restocked_quantity=$4,repair_quantity=$5,disposal_quantity=$6,
       disposed_quantity=0,awaiting_quantity=$7,status=$8,resolution=$9,inspector_user_id=$1,
       inspection_date=$10,damage_description=$11,inspection_evidence_reference=$12,updated_at=$2
       WHERE id=$13`,
      [ctx.user.id, now(), input.receivedQuantity, input.acceptedQuantity, input.repairQuantity,
       input.disposalQuantity, input.awaitingQuantity, status,
       status === 'closed' ? 'closed' : input.awaitingQuantity > 0 ? 'mixed' : input.repairQuantity > 0 ? 'repair' : 'disposal',
       now().slice(0, 10), input.notes, input.evidenceReference, id],
    )
    await tx.query(
      `INSERT INTO return_status_history
       (return_id,from_status,to_status,action,actor_user_id,reason,notes,created_at)
       VALUES ($1,$2,$3,'inspected',$4,$5,$6,$7)`,
      [id, row.status, status, ctx.user.id, null, input.notes, now()],
    )
    await refreshClearanceForReturn(tx, { id, assetId: row.assetId, givItemId: row.givItemId })
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'RETURN_INSPECTED',
      entityType: 'item_return', entityId: id,
      newValue: { receivedQuantity: input.receivedQuantity, acceptedQuantity: input.acceptedQuantity,
        repairQuantity: input.repairQuantity, disposalQuantity: input.disposalQuantity,
        awaitingQuantity: input.awaitingQuantity, status } }, tx.query)
    return { status }
  })
}

export async function resolveAwaitingReturnQuantity(ctx: SessionContext, id: string, input: {
  acceptedQuantity: number
  repairQuantity: number
  disposalQuantity: number
  awaitingQuantity: number
  condition: 'new' | 'good' | 'fair' | 'poor' | 'damaged'
  notes: string | null
  evidenceReference: string | null
}) {
  return transaction(async (tx) => {
    const row = await tx.queryOne<{
      status: ReturnStatus
      requestedQuantity: number
      acceptedQuantity: number
      repairQuantity: number
      disposalQuantity: number
      awaitingQuantity: number
      itemId: string
      locationId: string
      returnType: 'consumable' | 'fixed_asset'
      assetId: string | null
      givItemId: number | null
      branchId: string
    }>(
      `SELECT status,requested_quantity AS \`requestedQuantity\`,accepted_quantity AS \`acceptedQuantity\`,
              repair_quantity AS \`repairQuantity\`,disposal_quantity AS \`disposalQuantity\`,
              awaiting_quantity AS \`awaitingQuantity\`,item_id AS \`itemId\`,location_id AS \`locationId\`,
              return_type AS \`returnType\`,asset_id AS \`assetId\`,giv_item_id AS \`givItemId\`,
              branch_id AS \`branchId\` FROM item_returns WHERE id=$1 FOR UPDATE`,
      [id],
    )
    if (!row) throw new ReturnLifecycleError('Return not found.')
    if (Number(row.awaitingQuantity) <= 0) throw new ReturnLifecycleError('This return has no quantities awaiting a decision.')
    if (!canAccessBranch(ctx, row.branchId)) throw new ReturnLifecycleError('This return is outside your branch.')
    const quantities = [input.acceptedQuantity, input.repairQuantity, input.disposalQuantity, input.awaitingQuantity]
    if (quantities.some((quantity) => !Number.isInteger(quantity) || quantity < 0)) {
      throw new ReturnLifecycleError('Resolution quantities must be whole numbers.')
    }
    if (quantities.reduce((total, quantity) => total + quantity, 0) !== Number(row.awaitingQuantity)) {
      throw new ReturnLifecycleError('New resolutions must account for exactly the quantities still awaiting a decision.')
    }
    if (row.returnType === 'fixed_asset' && input.acceptedQuantity > 1) {
      throw new ReturnLifecycleError('A fixed asset return can accept at most one asset.')
    }
    if (input.acceptedQuantity > 0) {
      if (row.returnType === 'consumable') {
        await postAcceptedReturnStock(tx, ctx, {
          itemId: row.itemId, locationId: row.locationId, quantity: input.acceptedQuantity,
          returnId: id, note: `Accepted quantities from return ${id} after inspection.`,
        })
      } else if (row.assetId) {
        await tx.query(
          `UPDATE fixed_assets SET status='in_stock',custodian_user_id=NULL,custodian_name=NULL,
           condition_status=$1,updated_at=$2 WHERE id=$3`,
          [input.condition, now(), row.assetId],
        )
        await tx.query(
          `INSERT INTO asset_events
           (asset_id,event_type,condition_status,reference_type,reference_id,details,performed_by,performed_at)
           VALUES ($1,'returned',$2,'item_return',$3,$4,$5,$6)`,
          [row.assetId, input.condition, id, `Asset accepted after return inspection ${id}.`, ctx.user.id, now()],
        )
      }
    }
    const totalRepair = Number(row.repairQuantity) + input.repairQuantity
    const totalDisposal = Number(row.disposalQuantity) + input.disposalQuantity
    const totalAwaiting = input.awaitingQuantity
    const status: ReturnStatus = totalAwaiting > 0 ? 'partially_resolved'
      : totalRepair > 0 ? 'under_repair' : totalDisposal > 0 ? 'awaiting_disposal_approval' : 'closed'
    const timestamp = now()
    await tx.query(
      `INSERT INTO return_inspections
       (id,return_id,inspection_date,inspector_user_id,condition_status,damage_description,notes,
        recommended_action,serviceable_quantity,repair_quantity,disposal_quantity,awaiting_quantity,
        resolved_quantity,evidence_reference,created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
      [newId('rin'), id, timestamp.slice(0, 10), ctx.user.id, input.condition, input.notes, input.notes,
       totalAwaiting > 0 ? 'mixed' : input.repairQuantity > 0 ? 'repair' : input.disposalQuantity > 0 ? 'disposal' : 'restock',
       input.acceptedQuantity, input.repairQuantity, input.disposalQuantity, totalAwaiting,
       input.acceptedQuantity + input.repairQuantity + input.disposalQuantity, input.evidenceReference, timestamp],
    )
    await tx.query(
      `UPDATE item_returns SET accepted_quantity=accepted_quantity+$1,restocked_quantity=restocked_quantity+$1,
       repair_quantity=repair_quantity+$2,disposal_quantity=disposal_quantity+$3,awaiting_quantity=$4,
       status=$5,resolution=$6,updated_at=$7 WHERE id=$8`,
      [input.acceptedQuantity, input.repairQuantity, input.disposalQuantity, totalAwaiting,
       status, status === 'closed' ? 'closed' : 'mixed', timestamp, id],
    )
    await tx.query(
      `INSERT INTO return_status_history
       (return_id,from_status,to_status,action,actor_user_id,notes,created_at)
       VALUES ($1,'partially_resolved',$2,'inspected',$3,$4,$5)`,
      [id, status, ctx.user.id, input.notes, timestamp],
    )
    await refreshClearanceForReturn(tx, { id, assetId: row.assetId, givItemId: row.givItemId })
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'RETURN_QUANTITY_RESOLVED',
      entityType: 'item_return', entityId: id,
      newValue: { acceptedQuantity: input.acceptedQuantity, repairQuantity: input.repairQuantity,
        disposalQuantity: input.disposalQuantity, awaitingQuantity: input.awaitingQuantity, status } }, tx.query)
    return { status }
  })
}
