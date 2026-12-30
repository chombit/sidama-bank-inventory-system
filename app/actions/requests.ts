'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { canApproveAtLevel, requiresSecondApproval } from '@/lib/approvals'
import type { ActionState, ItemRequest, ItemType, RequestStatus, RoleId } from '@/lib/types'
import { authorizeAction, can, canAccessBranch } from '@/lib/server/access'
import { writeAudit } from '@/lib/server/audit'
import {
  exists,
  findDepartment,
  findItem,
  findLocation,
  newId,
  now,
  REQUEST_COLS,
  REQUEST_JOINS,
  sql,
  sqlOne,
  transaction,
} from '@/lib/server/db'
import { createGIVForIssue } from '@/lib/server/queries-giv'
import { activeDelegationFor, hasActiveApprovalDelegation } from '@/lib/server/queries-delegations'
import { notifyLowStock, notifyRequestApprovedForIssue, notifyRequestIssued } from '@/lib/server/notifications'
import { getSession } from '@/lib/server/session'
import { UNAUTHORIZED, fieldError, formObject, validationError } from '@/lib/server/action-utils'

const requestLineSchema = z.object({
  itemId: z.string().trim().optional().transform((value) => value || null),
  itemName: z.string().trim().max(180).optional().transform((value) => value || ''),
  description: z.string().trim().max(1000).optional().transform((value) => value || ''),
  unitOfMeasurement: z.string().trim().max(40).optional().transform((value) => value || ''),
  quantity: z.coerce.number().int('Whole units only').min(1, 'Quantity must be at least 1').max(10_000),
  unitCost: z.coerce
    .number()
    .min(0, 'Cost cannot be negative')
    .max(1_000_000_000)
    .optional()
    .transform((value) => value ?? 0),
  alreadyOrderedReference: z.string().trim().max(64).optional().transform((value) => value || null),
})

const requestSchema = z.object({
  lines: z.string().min(1, 'Add at least one item'),
  neededBy: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a required-by date')
    .refine((v) => v >= new Date().toISOString().slice(0, 10), 'Date cannot be in the past'),
  urgency: z.enum(['normal', 'urgent']),
  justification: z.string().trim().min(10, 'Explain the business need (at least 10 characters)').max(1000),
  deliveryLocationId: z.string().optional().transform((v) => v || null),
  departmentId: z.string().optional().transform((v) => v || null),
})

interface PreparedLine {
  itemId: string | null
  itemName: string
  description: string
  unitOfMeasurement: string
  itemType: ItemType | null
  quantity: number
  unitCost: number
  estimatedCost: number
  requiresStock: boolean
  alreadyOrderedReference: string | null
}

export async function createRequest(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('requests.create', 'request')
  if (!ctx) return UNAUTHORIZED
  const parsed = requestSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const data = parsed.data

  let rawLines: unknown
  try {
    rawLines = JSON.parse(data.lines)
  } catch {
    return fieldError('lines', 'Add at least one item to the request')
  }
  const linesParsed = z
    .array(requestLineSchema)
    .min(1, 'Add at least one item to the request')
    .max(25, 'A request can contain at most 25 lines')
    .safeParse(rawLines)
  if (!linesParsed.success) {
    return fieldError('lines', linesParsed.error.issues[0]?.message ?? 'Check the request lines')
  }

  const prepared: PreparedLine[] = []
  for (const [index, line] of linesParsed.data.entries()) {
    if (line.itemId) {
      const item = await findItem(line.itemId)
      if (!item || item.status !== 'active') {
        return fieldError('lines', `Line ${index + 1}: select an active catalogue item`)
      }
      const estimatedCost = Math.round(item.unitCost * line.quantity * 100) / 100
      prepared.push({
        itemId: item.id,
        itemName: item.name,
        description: item.description,
        unitOfMeasurement: item.unitOfMeasurement,
        itemType: item.itemType,
        quantity: line.quantity,
        unitCost: item.unitCost,
        estimatedCost,
        requiresStock: true,
        alreadyOrderedReference: line.alreadyOrderedReference,
      })
    } else {
      if (line.itemName.length < 2) {
        return fieldError('lines', `Line ${index + 1}: enter the name of the unlisted item`)
      }
      if (!line.unitOfMeasurement) {
        return fieldError('lines', `Line ${index + 1}: enter the unit of measurement`)
      }
      prepared.push({
        itemId: null,
        itemName: line.itemName,
        description: line.description,
        unitOfMeasurement: line.unitOfMeasurement,
        itemType: null,
        quantity: line.quantity,
        unitCost: line.unitCost,
        estimatedCost: Math.round(line.unitCost * line.quantity * 100) / 100,
        requiresStock: false,
        alreadyOrderedReference: line.alreadyOrderedReference,
      })
    }
  }

  let locationId: string | null = null
  if (data.deliveryLocationId) {
    const location = await findLocation(data.deliveryLocationId)
    if (!location || location.status !== 'active') {
      return fieldError('deliveryLocationId', 'Select an active delivery location')
    }
    if (!canAccessBranch(ctx, location.branchId)) {
      return fieldError('deliveryLocationId', 'Choose a location in your branch')
    }
    locationId = location.id
  }

  const departmentId = ctx.user.departmentId || data.departmentId
  if (!departmentId) return fieldError('departmentId', 'Select the requesting department')
  const department = await findDepartment(departmentId)
  if (!department || !canAccessBranch(ctx, department.branchId)) {
    return fieldError('departmentId', 'Department must be in your branch')
  }

  const totalEstimatedCost =
    Math.round(prepared.reduce((sum, line) => sum + line.estimatedCost, 0) * 100) / 100
  const requiredApprovalLevels = prepared.some((line) =>
    requiresSecondApproval(line.itemType ?? 'consumable', totalEstimatedCost),
  )
    ? 2
    : 1

  let reference: string
  do {
    reference = `REQ-${new Date().getFullYear()}-${newId('rq').slice(-6).toUpperCase()}`
  } while (await exists('item_requests', 'reference = $1', [reference]))

  const requestId = newId('rq')
  const submittedAt = now()

  await transaction(async (tx) => {
    await tx.query(
      `INSERT INTO item_requests
        (id, reference, requester_id, department_id, branch_id, urgency, justification, needed_by,
         delivery_location_id, status, required_approval_levels, total_estimated_cost, submitted_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending_first', $10, $11, $12, $12)`,
      [
        requestId,
        reference,
        ctx.user.id,
        departmentId,
        ctx.user.branchId,
        data.urgency,
        data.justification,
        data.neededBy,
        locationId,
        requiredApprovalLevels,
        totalEstimatedCost,
        submittedAt,
      ],
    )

    for (const [index, line] of prepared.entries()) {
      await tx.query(
        `INSERT INTO item_request_lines
          (id, request_id, line_number, item_id, item_name, description, unit_of_measurement,
           item_type, quantity, issued_quantity, unit_cost, estimated_cost, requires_stock,
           already_ordered_reference)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, $10, $11, $12, $13)`,
        [
          newId('irl'),
          requestId,
          index + 1,
          line.itemId,
          line.itemName,
          line.description || null,
          line.unitOfMeasurement,
          line.itemType,
          line.quantity,
          line.unitCost,
          line.estimatedCost,
          line.requiresStock ? 1 : 0,
          line.alreadyOrderedReference,
        ],
      )
    }

    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'REQUEST_CREATED',
        entityType: 'request',
        entityId: requestId,
        newValue: {
          reference,
          lineCount: prepared.length,
          totalEstimatedCost,
          requiredApprovalLevels,
          lines: prepared.map((line) => ({
            itemId: line.itemId,
            itemName: line.itemName,
            quantity: line.quantity,
            estimatedCost: line.estimatedCost,
            unlisted: !line.itemId,
          })),
        },
      },
      tx.query,
    )
  })

  revalidatePath('/requests')
  return {
    status: 'success',
    message: `${reference} submitted with ${prepared.length} line${prepared.length === 1 ? '' : 's'} for approval`,
  }
}

const cancelSchema = z.object({ id: z.string().min(1) })

export async function cancelRequest(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('requests.create', 'request')
  if (!ctx) return UNAUTHORIZED
  const parsed = cancelSchema.safeParse(formObject(formData))
  if (!parsed.success) return { status: 'error', message: 'Invalid request.' }

  const request = await sqlOne<Pick<ItemRequest, 'id' | 'reference' | 'requesterId' | 'status'>>(
    `SELECT id, reference, requester_id AS "requesterId", status FROM item_requests WHERE id = $1`,
    [parsed.data.id],
  )
  if (!request) return { status: 'error', message: 'Request not found.' }
  if (request.requesterId !== ctx.user.id && !can(ctx, 'scope.all_branches')) {
    return { status: 'error', message: 'You can only cancel your own requests.' }
  }
  if (request.status !== 'pending_first' && request.status !== 'pending_second') {
    return { status: 'error', message: 'Only pending requests can be cancelled.' }
  }

  await sql(`UPDATE item_requests SET status = 'cancelled', updated_at = $2 WHERE id = $1`, [
    request.id,
    now(),
  ])
  await writeAudit({
    userId: ctx.user.id,
    username: ctx.user.username,
    action: 'REQUEST_CANCELLED',
    entityType: 'request',
    entityId: request.id,
    oldValue: { status: request.status },
    newValue: { status: 'cancelled' },
  })

  revalidatePath('/requests')
  return { status: 'success', message: `${request.reference} cancelled` }
}

const decisionSchema = z
  .object({
    requestId: z.string().min(1),
    decision: z.enum(['approved', 'rejected']),
    comments: z.string().trim().max(1000).optional().transform((v) => v || ''),
  })
  .superRefine((value, context) => {
    if (value.decision === 'rejected' && value.comments.length < 5) {
      context.addIssue({
        code: 'custom',
        path: ['comments'],
        message: 'Give a reason for rejection (at least 5 characters)',
      })
    }
  })

class RequestError extends Error {}

export async function decideRequest(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await getSession()
  if (!ctx) return UNAUTHORIZED
  // Segregation of duties: the Asset Management Officer issues items and may
  // never stand in for the Department Head or Approving Authority.
  if (can(ctx, 'requests.fulfill')) {
    await writeAudit({
      userId: ctx.user.id,
      username: ctx.user.username,
      action: 'ACCESS_DENIED',
      entityType: 'request',
      newValue: {
        permission: 'requests.approve',
        reason: 'Asset Management Officer cannot approve a requisition they may fulfill',
      },
    })
    return {
      status: 'error',
      message: 'Asset Management Officers cannot approve requisitions. Approval belongs to the Department Head and Approving Authority.',
    }
  }
  if (!can(ctx, 'requests.approve') && !(await hasActiveApprovalDelegation(ctx.user.id))) {
    await writeAudit({
      userId: ctx.user.id,
      username: ctx.user.username,
      action: 'ACCESS_DENIED',
      entityType: 'request',
      newValue: { permission: 'requests.approve' },
    })
    return UNAUTHORIZED
  }
  const parsed = decisionSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const { requestId, decision, comments } = parsed.data

  try {
    const message = await transaction(async (tx) => {
      const request = await tx.queryOne<ItemRequest>(
        `SELECT ${REQUEST_COLS()} FROM item_requests r ${REQUEST_JOINS} WHERE r.id = $1 FOR UPDATE`,
        [requestId],
      )
      if (!request) throw new RequestError('Request not found.')
      if (!canAccessBranch(ctx, request.branchId)) {
        throw new RequestError('This request belongs to another branch.')
      }
      if (
        can(ctx, 'scope.department') &&
        ctx.user.departmentId &&
        request.departmentId !== ctx.user.departmentId
      ) {
        throw new RequestError('You can only review requests from your own department.')
      }

      const level: 1 | 2 | 0 =
        request.status === 'pending_first' ? 1 : request.status === 'pending_second' ? 2 : 0
      if (!level) throw new RequestError('This request has already been decided or cancelled.')

      // Both stages are mandatory for every item type. The legacy
      // required_approval_levels value never lets a request skip a stage.
      const priorApprovals = await tx.query<{
        level: number
        approverId: string
        decision: 'approved' | 'rejected'
      }>(
        `SELECT level, approver_id AS "approverId", decision
         FROM request_approvals WHERE request_id = $1 ORDER BY level`,
        [request.id],
      )
      if (priorApprovals.some((approval) => approval.approverId === ctx.user.id)) {
        throw new RequestError('You have already decided this request. A second decision by the same approver is not allowed.')
      }
      const firstApproval = priorApprovals.find((approval) => approval.level === 1)
      if (level === 2 && firstApproval?.decision !== 'approved') {
        throw new RequestError('Department Head approval must be recorded before Approving Authority review.')
      }
      if (level === 1 && priorApprovals.some((approval) => approval.level === 2)) {
        throw new RequestError('This request has already reached the Approving Authority stage.')
      }

      let approverRole: RoleId = ctx.user.roleId
      let delegatedFrom: string | null = null
      if (!canApproveAtLevel(ctx.permissions, level)) {
        const delegation = await activeDelegationFor(tx, ctx.user.id, level)
        if (!delegation) throw new RequestError('Your role cannot decide at this approval level.')
        if (
          delegation.delegatorRole !== 'approving_authority' &&
          delegation.delegatorBranchId !== request.branchId
        ) {
          throw new RequestError('The delegated authority does not cover this request branch.')
        }
        if (
          delegation.delegatorRole === 'department_head' &&
          delegation.delegatorDepartmentId !== request.departmentId
        ) {
          throw new RequestError('The delegated authority does not cover this request department.')
        }
        approverRole = delegation.delegatorRole
        delegatedFrom = delegation.delegatorUserId
      }
      if (ctx.user.id === request.requesterId) {
        await writeAudit(
          {
            userId: ctx.user.id,
            username: ctx.user.username,
            action: 'APPROVAL_BLOCKED',
            entityType: 'request',
            entityId: request.id,
            newValue: { reason: 'Requester cannot approve own request' },
          },
          tx.query,
        )
        throw new RequestError('You cannot approve a request that you raised.')
      }

      const nextStatus: RequestStatus =
        decision === 'rejected' ? 'rejected' : level === 1 ? 'pending_second' : 'approved'

      await tx.query(
        `INSERT INTO request_approvals
           (request_id, level, approver_id, approver_role, delegated_from_user_id, decision, comments, decided_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [request.id, level, ctx.user.id, approverRole, delegatedFrom, decision, comments, now()],
      )
      await tx.query(`UPDATE item_requests SET status = $1, updated_at = $2 WHERE id = $3`, [
        nextStatus,
        now(),
        request.id,
      ])
      await writeAudit(
        {
          userId: ctx.user.id,
          username: ctx.user.username,
          action: decision === 'approved' ? 'REQUEST_APPROVED' : 'REQUEST_REJECTED',
          entityType: 'request',
          entityId: request.id,
          oldValue: { status: request.status },
          newValue: { status: nextStatus, level, decision, comments, delegatedFrom },
        },
        tx.query,
      )

      if (decision === 'rejected') return `${request.reference} rejected`
      if (nextStatus === 'approved' || nextStatus === 'pending_second') {
        await notifyRequestApprovedForIssue(tx, request.id, {
          reference: request.reference,
          requesterId: request.requesterId,
          branchId: request.branchId,
          nextStatus,
        })
      }
      return nextStatus === 'approved'
        ? `${request.reference} approved by both stages and store/asset officers notified`
        : `${request.reference} approved by the Department Head and forwarded to the Approving Authority`
    })

    revalidatePath('/requests')
    return { status: 'success', message }
  } catch (error) {
    if (error instanceof RequestError) return { status: 'error', message: error.message }
    throw error
  }
}

const issueSchema = z.object({
  requestId: z.string().min(1),
  lineId: z.string().min(1, 'Select a request line'),
  locationId: z.string().min(1, 'Select an issue location'),
  quantity: z.coerce.number().int('Whole units only').min(1, 'Quantity must be at least 1').max(10_000),
  note: z.string().trim().max(1000).optional().transform((v) => v || ''),
})

export async function issueRequest(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('requests.fulfill', 'request')
  if (!ctx) return UNAUTHORIZED
  const parsed = issueSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const { requestId, lineId, locationId, quantity, note } = parsed.data

  const location = await findLocation(locationId)
  if (!location || location.status !== 'active') return fieldError('locationId', 'Select an active issue location')
  if (!canAccessBranch(ctx, location.branchId)) return fieldError('locationId', 'Choose a location in your branch')

  try {
    const message = await transaction(async (tx) => {
      // Lock the request first so two issuers cannot update the same lines twice.
      const locked = await tx.queryOne<{ id: string }>(`SELECT id FROM item_requests WHERE id = $1 FOR UPDATE`, [
        requestId,
      ])
      if (!locked) throw new RequestError('Request not found.')

      const request = await tx.queryOne<ItemRequest>(
        `SELECT ${REQUEST_COLS()} FROM item_requests r ${REQUEST_JOINS} WHERE r.id = $1`,
        [requestId],
      )
      if (!request) throw new RequestError('Request not found.')
      if (!canAccessBranch(ctx, request.branchId)) {
        throw new RequestError('This request belongs to another branch.')
      }
      if (location.branchId !== request.branchId) {
        throw new RequestError('Choose an issue location in the request’s branch.')
      }
      if (can(ctx, 'scope.own_locations') && location.custodianUserId !== ctx.user.id) {
        throw new RequestError('You can only issue stock from locations in your custody.')
      }
      if (request.status !== 'approved' && request.status !== 'partially_issued') {
        throw new RequestError('Only approved requests can be issued.')
      }

      // Never trust the header status alone: both mandatory approval stages must
      // be recorded, for consumables and fixed assets alike.
      const decisions = await tx.query<{
        level: number
        approverId: string
        decision: 'approved' | 'rejected'
      }>(
        `SELECT level, approver_id AS "approverId", decision
         FROM request_approvals WHERE request_id = $1 ORDER BY level`,
        [request.id],
      )
      const approvedLevels = new Set(
        decisions.filter((entry) => entry.decision === 'approved').map((entry) => entry.level),
      )
      if (!approvedLevels.has(1) || !approvedLevels.has(2)) {
        throw new RequestError(
          'Both Department Head and Approving Authority approvals must be recorded before any item can be issued.',
        )
      }
      if (decisions.some((entry) => entry.approverId === ctx.user.id)) {
        throw new RequestError(
          'You approved this requisition and cannot also issue it. Approval and fulfillment must be performed by different users.',
        )
      }

      const line = await tx.queryOne<{
        id: string
        itemId: string | null
        itemName: string
        unitOfMeasurement: string
        itemType: ItemType | null
        quantity: number
        issuedQuantity: number
        cancelledQuantity: number
        requiresStock: number | boolean
      }>(
        `SELECT id, item_id AS "itemId", item_name AS "itemName",
                unit_of_measurement AS "unitOfMeasurement", item_type AS "itemType", quantity,
                issued_quantity AS "issuedQuantity", cancelled_quantity AS "cancelledQuantity",
                requires_stock AS "requiresStock"
         FROM item_request_lines WHERE id = $1 AND request_id = $2 FOR UPDATE`,
        [lineId, request.id],
      )
      if (!line) throw new RequestError('Request line not found.')
      if (!line.requiresStock || !line.itemId) {
        throw new RequestError('Unlisted items are procured outside stock and cannot be issued here.')
      }

      const remaining = line.quantity - line.issuedQuantity - line.cancelledQuantity
      if (remaining <= 0) throw new RequestError('This line has no outstanding quantity left to issue.')
      if (quantity > remaining) {
        throw new RequestError(`Only ${remaining} ${line.unitOfMeasurement}(s) remain to be issued on this line.`)
      }

      const balance = await tx.queryOne<{
        id: string
        onHandQuantity: number
        reservedQuantity: number
        available: number
      }>(
        `SELECT id, on_hand_quantity AS "onHandQuantity", reserved_quantity AS "reservedQuantity",
                available_quantity AS available
         FROM stock_balances WHERE item_id = $1 AND location_id = $2 FOR UPDATE`,
        [line.itemId, location.id],
      )
      if (!balance) throw new RequestError('No stock balance exists for this item at the selected location.')
      if (balance.available < quantity) {
        throw new RequestError(`Only ${balance.available} ${line.unitOfMeasurement}(s) are available here.`)
      }

      const onHandAfter = balance.onHandQuantity - quantity
      const balanceAfter = onHandAfter - balance.reservedQuantity
      const issuedAt = now()
      let fulfillmentReference: string
      do {
        fulfillmentReference = `FUL-${new Date().getFullYear()}-${newId('ful').slice(-6).toUpperCase()}`
      } while (
        await tx.queryOne<{ id: string }>(`SELECT id FROM request_fulfillments WHERE reference = $1 LIMIT 1`, [
          fulfillmentReference,
        ])
      )
      let transactionReference: string
      do {
        transactionReference = `STX-${new Date().getFullYear()}-${newId('stx').slice(-6).toUpperCase()}`
      } while (
        await tx.queryOne<{ id: string }>(`SELECT id FROM stock_transactions WHERE reference = $1 LIMIT 1`, [
          transactionReference,
        ])
      )

      // Fixed assets share the same approval and GIV path, but custody is
      // recorded on the asset register and the employee acknowledges it later.
      const issuedAssetIds: string[] = []
      const issuedSerialNumbers: string[] = []
      if (line.itemType === 'fixed_asset') {
        // Only assets already registered in the asset register may receive
        // custody here. Registering/capitalizing an asset is a separate,
        // authorized financial process; issuing must not create an
        // un-capitalized asset behind the finance workflow's back.
        const assets = await tx.query<{
          id: string
          assetCode: string
          serialNumber: string | null
          name: string
        }>(
          `SELECT id, asset_code AS "assetCode", serial_number AS "serialNumber", name
           FROM fixed_assets
           WHERE item_id = $1 AND branch_id = $2 AND status = 'in_stock'
             AND (location_id IS NULL OR location_id = $3)
           ORDER BY asset_code LIMIT $4 FOR UPDATE`,
          [line.itemId, request.branchId, location.id, quantity],
        )
        if (assets.length < quantity) {
          throw new RequestError(
            `Only ${assets.length} registered in-stock fixed asset(s) are available for this line. Register and capitalize the asset in the asset register before issuing custody.`,
          )
        }

        const serialRows = await tx.query<{ id: string; serialNumber: string }>(
          `SELECT id, serial_number AS "serialNumber" FROM item_serial_numbers
           WHERE item_id = $1 AND status = 'in_stock'
             AND (current_location_id = $2 OR current_location_id IS NULL)
           ORDER BY id LIMIT $3 FOR UPDATE`,
          [line.itemId, location.id, quantity],
        )
        const spareSerials = [...serialRows]
        for (const asset of assets) {
          let serialNumber = asset.serialNumber
          if (!serialNumber) {
            const serialRow = spareSerials.shift()
            serialNumber = serialRow?.serialNumber ?? null
          }
          issuedSerialNumbers.push(serialNumber ?? '')
          issuedAssetIds.push(asset.id)
          await tx.query(
            `UPDATE fixed_assets
             SET status = 'assigned', custodian_user_id = $1, custodian_name = $2,
                 department_id = $3, location_id = $4, updated_at = $5
             WHERE id = $6`,
            [
              request.requesterId,
              request.requesterName,
              request.departmentId,
              location.id,
              issuedAt,
              asset.id,
            ],
          )
        }
      }

      const giv = await createGIVForIssue(tx, {
        requestId: request.id,
        requestReference: request.reference,
        departmentId: request.departmentId,
        requesterId: request.requesterId,
        locationId: location.id,
        itemId: line.itemId,
        quantity,
        fixedAssetIds: issuedAssetIds.length ? issuedAssetIds : undefined,
        serialNumbers: issuedSerialNumbers.length ? issuedSerialNumbers : undefined,
        issuedBy: ctx.user.id,
        note: note || `Issued against ${request.reference} — ${line.itemName}.`,
      })

      for (const assetId of issuedAssetIds) {
        await tx.query(
          `INSERT INTO asset_events
            (asset_id, event_type, to_user_id, to_name, department_id, location_id, condition_status,
             reference_type, reference_id, details, performed_by, performed_at)
           VALUES ($1,'assigned',$2,$3,$4,$5,'good','giv',$6,$7,$8,$9)`,
          [
            assetId,
            request.requesterId,
            request.requesterName,
            request.departmentId,
            location.id,
            giv.id,
            `Custody issued on ${giv.givNumber}; employee acknowledgement pending.`,
            ctx.user.id,
            issuedAt,
          ],
        )
      }
      for (const serialNumber of issuedSerialNumbers.filter(Boolean)) {
        await tx.query(
          `UPDATE item_serial_numbers
           SET status = 'issued', current_user_id = $1, current_location_id = NULL,
               issue_date = $2, giv_id = $3, updated_at = $4
           WHERE item_id = $5 AND serial_number = $6`,
          [request.requesterId, issuedAt.slice(0, 10), giv.id, issuedAt, line.itemId, serialNumber],
        )
      }
      await tx.query(
        `INSERT INTO request_fulfillments
          (request_id, line_id, giv_id, reference, location_id, quantity_issued, issued_by, issued_at, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          request.id,
          line.id,
          giv.id,
          fulfillmentReference,
          location.id,
          quantity,
          ctx.user.id,
          issuedAt,
          note,
        ],
      )
      await tx.query(
        `INSERT INTO stock_transactions
          (reference, transaction_type, direction, item_id, location_id, quantity, balance_after,
           related_request_id, giv_id, performed_by, performed_at, note)
         VALUES ($1, 'REQUEST_ISSUE', 'out', $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          transactionReference,
          line.itemId,
          location.id,
          quantity,
          balanceAfter,
          request.id,
          giv.id,
          ctx.user.id,
          issuedAt,
          note || `Issued against ${request.reference} — ${line.itemName}.`,
        ],
      )
      await tx.query(`UPDATE stock_balances SET on_hand_quantity = $1 WHERE id = $2`, [onHandAfter, balance.id])
      await tx.query(
        `UPDATE item_request_lines SET issued_quantity = $1, updated_at = $2 WHERE id = $3`,
        [line.issuedQuantity + quantity, issuedAt, line.id],
      )

      const item = await tx.queryOne<{ minimumStockLevel: number }>(
        `SELECT minimum_stock_level AS "minimumStockLevel" FROM items WHERE id = $1`,
        [line.itemId],
      )
      await notifyLowStock(tx, {
        itemId: line.itemId,
        itemName: line.itemName,
        locationId: location.id,
        locationName: location.name,
        available: balanceAfter,
        minimum: Number(item?.minimumStockLevel ?? 0),
      })

      const allLines = await tx.query<{
        quantity: number
        issuedQuantity: number
        cancelledQuantity: number
        requiresStock: number | boolean
      }>(
        `SELECT quantity, issued_quantity AS "issuedQuantity",
                cancelled_quantity AS "cancelledQuantity", requires_stock AS "requiresStock"
         FROM item_request_lines WHERE request_id = $1`,
        [request.id],
      )
      const stockLines = allLines.filter((entry) => Boolean(entry.requiresStock))
      const fullyResolved =
        stockLines.length > 0 &&
        stockLines.every((entry) => entry.issuedQuantity + entry.cancelledQuantity >= entry.quantity)
      const nextStatus: RequestStatus = fullyResolved ? 'issued' : 'partially_issued'
      await tx.query(`UPDATE item_requests SET status = $1, updated_at = $2 WHERE id = $3`, [
        nextStatus,
        issuedAt,
        request.id,
      ])

      await writeAudit(
        {
          userId: ctx.user.id,
          username: ctx.user.username,
          action: 'REQUEST_ISSUED',
          entityType: 'request',
          entityId: request.id,
          oldValue: { status: request.status, lineIssuedQuantity: line.issuedQuantity },
          newValue: {
            status: nextStatus,
            reference: fulfillmentReference,
            givNumber: giv.givNumber,
            lineId: line.id,
            itemName: line.itemName,
            location: location.name,
            quantityIssued: quantity,
            lineRemaining: remaining - quantity,
            itemType: line.itemType,
            fixedAssetIds: issuedAssetIds,
            serialNumbers: issuedSerialNumbers.filter(Boolean),
            acknowledgedBy: null,
          },
        },
        tx.query,
      )
      if (issuedAssetIds.length) {
        await writeAudit(
          {
            userId: ctx.user.id,
            username: ctx.user.username,
            action: 'ASSET_ASSIGNED',
            entityType: 'fixed_asset',
            entityId: issuedAssetIds[0],
            newValue: {
              requestId: request.id,
              givNumber: giv.givNumber,
              assetIds: issuedAssetIds,
              custodianUserId: request.requesterId,
              custodianName: request.requesterName,
              departmentId: request.departmentId,
              locationId: location.id,
              acknowledgementPending: true,
            },
          },
          tx.query,
        )
      }
      await writeAudit(
        {
          userId: ctx.user.id,
          username: ctx.user.username,
          action: 'STOCK_DECREASED',
          entityType: 'stock',
          entityId: balance.id,
          oldValue: { onHandQuantity: balance.onHandQuantity },
          newValue: { onHandQuantity: onHandAfter, transactionReference, balanceAfter },
        },
        tx.query,
      )

      await notifyRequestIssued(tx, request.id, {
        reference: request.reference,
        requesterId: request.requesterId,
        branchId: request.branchId,
        itemName: line.itemName,
        quantity,
        unit: line.unitOfMeasurement,
        remaining: Math.max(0, remaining - quantity),
      })

      return fullyResolved
        ? `${request.reference} fully issued — ${giv.givNumber}`
        : `${request.reference} · ${line.itemName} issued — ${remaining - quantity} remaining on line`
    })

    revalidatePath('/requests')
    revalidatePath('/')
    return { status: 'success', message }
  } catch (error) {
    if (error instanceof RequestError) return { status: 'error', message: error.message }
    throw error
  }
}

const cancelOutstandingSchema = z.object({
  requestId: z.string().min(1),
  lineId: z.string().optional().transform((value) => value || null),
  reason: z.string().trim().min(5, 'Record why the outstanding balance is no longer needed').max(1000),
})

/**
 * Cancel the outstanding balance of a partially fulfilled request (3.3 step 5).
 * The Department Head, Branch Manager or an Asset Management Officer responsible for the
 * request's branch may close the balance; the reason is kept on the line and in
 * the audit trail.
 */
export async function cancelOutstanding(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('requests.view', 'request')
  if (!ctx) return UNAUTHORIZED
  const parsed = cancelOutstandingSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const { requestId, lineId, reason } = parsed.data

  try {
    const message = await transaction(async (tx) => {
      const request = await tx.queryOne<{
        id: string
        reference: string
        requesterId: string
        departmentId: string | null
        branchId: string
        status: RequestStatus
      }>(
        `SELECT id, reference, requester_id AS "requesterId", department_id AS "departmentId",
                branch_id AS "branchId", status
         FROM item_requests WHERE id = $1 FOR UPDATE`,
        [requestId],
      )
      if (!request) throw new RequestError('Request not found.')
      if (!canAccessBranch(ctx, request.branchId)) {
        throw new RequestError('This request belongs to another branch.')
      }
      if (request.status !== 'approved' && request.status !== 'partially_issued') {
        throw new RequestError('Only approved or partially issued requests have an outstanding balance to cancel.')
      }

      const isDepartmentHead =
        can(ctx, 'scope.department') && ctx.user.departmentId === request.departmentId
      const isBranchManager = can(ctx, 'requests.approve') && ctx.user.branchId === request.branchId
      const isResponsibleStore = can(ctx, 'requests.fulfill')
      if (!isDepartmentHead && !isBranchManager && !isResponsibleStore) {
        throw new RequestError('Only the Department Head, Branch Manager or an Asset Management Officer can cancel an outstanding balance.')
      }

      const lines = await tx.query<{
        id: string
        itemName: string
        quantity: number
        issuedQuantity: number
        cancelledQuantity: number
        requiresStock: number | boolean
      }>(
        `SELECT id, item_name AS "itemName", quantity, issued_quantity AS "issuedQuantity",
                cancelled_quantity AS "cancelledQuantity", requires_stock AS "requiresStock"
         FROM item_request_lines
         WHERE request_id = $1 ${lineId ? 'AND id = $2' : ''}
         FOR UPDATE`,
        lineId ? [requestId, lineId] : [requestId],
      )
      if (lineId && lines.length === 0) throw new RequestError('Request line not found.')

      const cancellable = lines.filter(
        (line) =>
          Boolean(line.requiresStock) &&
          line.quantity - line.issuedQuantity - line.cancelledQuantity > 0,
      )
      if (cancellable.length === 0) {
        throw new RequestError('This request has no outstanding stock balance to cancel.')
      }

      const cancelledAt = now()
      for (const line of cancellable) {
        const outstanding = line.quantity - line.issuedQuantity - line.cancelledQuantity
        await tx.query(
          `UPDATE item_request_lines
           SET cancelled_quantity = cancelled_quantity + $1, cancellation_reason = $2, updated_at = $3
           WHERE id = $4`,
          [outstanding, reason, cancelledAt, line.id],
        )
      }

      const allLines = await tx.query<{
        quantity: number
        issuedQuantity: number
        cancelledQuantity: number
        requiresStock: number | boolean
      }>(
        `SELECT quantity, issued_quantity AS "issuedQuantity",
                cancelled_quantity AS "cancelledQuantity", requires_stock AS "requiresStock"
         FROM item_request_lines WHERE request_id = $1`,
        [requestId],
      )
      const stockLines = allLines.filter((entry) => Boolean(entry.requiresStock))
      const allResolved = stockLines.every(
        (entry) => entry.issuedQuantity + entry.cancelledQuantity >= entry.quantity,
      )
      const anyIssued = stockLines.some((entry) => entry.issuedQuantity > 0)
      const nextStatus: RequestStatus = allResolved
        ? anyIssued
          ? 'issued'
          : 'cancelled'
        : anyIssued
          ? 'partially_issued'
          : 'approved'

      await tx.query(`UPDATE item_requests SET status = $1, updated_at = $2 WHERE id = $3`, [
        nextStatus,
        cancelledAt,
        requestId,
      ])
      await writeAudit(
        {
          userId: ctx.user.id,
          username: ctx.user.username,
          action: 'OUTSTANDING_CANCELLED',
          entityType: 'request',
          entityId: requestId,
          oldValue: { status: request.status },
          newValue: {
            status: nextStatus,
            reason,
            lines: cancellable.map((line) => ({
              lineId: line.id,
              itemName: line.itemName,
              cancelledQuantity: line.quantity - line.issuedQuantity - line.cancelledQuantity,
            })),
          },
        },
        tx.query,
      )

      return `${request.reference} outstanding balance cancelled`
    })

    revalidatePath('/requests')
    revalidatePath(`/requests/${requestId}`)
    return { status: 'success', message }
  } catch (error) {
    if (error instanceof RequestError) return { status: 'error', message: error.message }
    throw error
  }
}
