'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { canApproveAtLevel, requiresSecondApproval } from '@/lib/approvals'
import type { ActionState, ItemRequest, RequestStatus } from '@/lib/types'
import { authorizeAction, can, canAccessBranch } from '@/lib/server/access'
import { writeAudit } from '@/lib/server/audit'
import {
  exists,
  findDepartment,
  findItem,
  findLocation,
  insertRow,
  newId,
  now,
  REQUEST_COLS,
  REQUEST_JOINS,
  sql,
  sqlOne,
  transaction,
} from '@/lib/server/db'
import { UNAUTHORIZED, fieldError, formObject, validationError } from '@/lib/server/action-utils'

const requestSchema = z.object({
  itemId: z.string().min(1, 'Select an item'),
  quantity: z.coerce.number().int('Whole units only').min(1, 'Quantity must be at least 1').max(10_000),
  neededBy: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Select a required-by date')
    .refine((v) => v >= new Date().toISOString().slice(0, 10), 'Date cannot be in the past'),
  urgency: z.enum(['normal', 'urgent']),
  justification: z.string().trim().min(10, 'Explain the business need (at least 10 characters)').max(1000),
  deliveryLocationId: z.string().optional().transform((v) => v || null),
  departmentId: z.string().optional().transform((v) => v || null),
})

export async function createRequest(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('requests.create', 'request')
  if (!ctx) return UNAUTHORIZED
  const parsed = requestSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const data = parsed.data

  const item = await findItem(data.itemId)
  if (!item || item.status !== 'active') return fieldError('itemId', 'Select an active catalogue item')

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

  const estimatedCost = Math.round(item.unitCost * data.quantity * 100) / 100
  const requiredApprovalLevels = requiresSecondApproval(item.itemType, estimatedCost) ? 2 : 1

  let reference: string
  do {
    reference = `REQ-${new Date().getFullYear()}-${newId('rq').slice(-6).toUpperCase()}`
  } while (await exists('item_requests', 'reference = $1', [reference]))

  const request = {
    id: newId('rq'),
    reference,
    requesterId: ctx.user.id,
    departmentId,
    branchId: ctx.user.branchId,
    itemId: item.id,
    quantity: data.quantity,
    unitCost: item.unitCost,
    estimatedCost,
    urgency: data.urgency,
    justification: data.justification,
    neededBy: data.neededBy,
    deliveryLocationId: locationId,
    status: 'pending_first' as RequestStatus,
    requiredApprovalLevels,
    submittedAt: now(),
  }
  await insertRow('item_requests', request)
  await writeAudit({
    userId: ctx.user.id,
    username: ctx.user.username,
    action: 'REQUEST_CREATED',
    entityType: 'request',
    entityId: request.id,
    newValue: {
      reference,
      itemCode: item.itemCode,
      quantity: request.quantity,
      estimatedCost,
      requiredApprovalLevels,
    },
  })

  revalidatePath('/requests')
  return { status: 'success', message: `${reference} submitted for approval` }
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
  const ctx = await authorizeAction('requests.approve', 'request')
  if (!ctx) return UNAUTHORIZED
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
        ctx.user.roleId === 'department_head' &&
        ctx.user.departmentId &&
        request.departmentId !== ctx.user.departmentId
      ) {
        throw new RequestError('You can only review requests from your own department.')
      }

      const level = request.status === 'pending_first' ? 1 : request.status === 'pending_second' ? 2 : 0
      if (!level) throw new RequestError('This request has already been decided or cancelled.')
      if (!canApproveAtLevel(ctx.user.roleId, level)) {
        throw new RequestError('Your role cannot decide at this approval level.')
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
        decision === 'rejected'
          ? 'rejected'
          : level === 2 || request.requiredApprovalLevels === 1
            ? 'approved'
            : 'pending_second'

      await tx.query(
        `INSERT INTO request_approvals (request_id, level, approver_id, approver_role, decision, comments, decided_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [request.id, level, ctx.user.id, ctx.user.roleId, decision, comments, now()],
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
          newValue: { status: nextStatus, level, decision, comments },
        },
        tx.query,
      )

      if (decision === 'rejected') return `${request.reference} rejected`
      return nextStatus === 'approved'
        ? `${request.reference} approved`
        : `${request.reference} cleared for Facility Management review`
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
  locationId: z.string().min(1, 'Select an issue location'),
  quantity: z.coerce.number().int('Whole units only').min(1, 'Quantity must be at least 1').max(10_000),
  note: z.string().trim().max(1000).optional().transform((v) => v || ''),
})

export async function issueRequest(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('requests.fulfill', 'request')
  if (!ctx) return UNAUTHORIZED
  const parsed = issueSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const { requestId, locationId, quantity, note } = parsed.data

  const location = await findLocation(locationId)
  if (!location || location.status !== 'active') return fieldError('locationId', 'Select an active issue location')
  if (!canAccessBranch(ctx, location.branchId)) return fieldError('locationId', 'Choose a location in your branch')

  try {
    const message = await transaction(async (tx) => {
      // Lock the request first so two storekeepers cannot issue the same balance twice.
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

      const remaining = request.quantity - request.issuedQuantity
      if (quantity > remaining) {
        throw new RequestError(`Only ${remaining} ${request.unitOfMeasurement}(s) remain to be issued.`)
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
        [request.itemId, location.id],
      )
      if (!balance) throw new RequestError('No stock balance exists for this item at the selected location.')
      if (balance.available < quantity) {
        throw new RequestError(`Only ${balance.available} ${request.unitOfMeasurement}(s) are available here.`)
      }

      const onHandAfter = balance.onHandQuantity - quantity
      const balanceAfter = onHandAfter - balance.reservedQuantity
      const issuedAt = now()
      let fulfillmentReference: string
      do {
        fulfillmentReference = `FUL-${new Date().getFullYear()}-${newId('ful').slice(-6).toUpperCase()}`
      } while (
        await sqlOne<{ id: string }>(`SELECT id FROM request_fulfillments WHERE reference = $1 LIMIT 1`, [
          fulfillmentReference,
        ])
      )
      let transactionReference: string
      do {
        transactionReference = `STX-${new Date().getFullYear()}-${newId('stx').slice(-6).toUpperCase()}`
      } while (
        await sqlOne<{ id: string }>(`SELECT id FROM stock_transactions WHERE reference = $1 LIMIT 1`, [
          transactionReference,
        ])
      )

      await tx.query(
        `INSERT INTO request_fulfillments
          (request_id, reference, location_id, quantity_issued, issued_by, issued_at, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [request.id, fulfillmentReference, location.id, quantity, ctx.user.id, issuedAt, note],
      )
      await tx.query(
        `INSERT INTO stock_transactions
          (reference, transaction_type, direction, item_id, location_id, quantity, balance_after,
           related_request_id, performed_by, performed_at, note)
         VALUES ($1, 'REQUEST_ISSUE', 'out', $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          transactionReference,
          request.itemId,
          location.id,
          quantity,
          balanceAfter,
          request.id,
          ctx.user.id,
          issuedAt,
          note || `Issued against ${request.reference}.`,
        ],
      )
      await tx.query(`UPDATE stock_balances SET on_hand_quantity = $1 WHERE id = $2`, [onHandAfter, balance.id])

      const remainingAfter = remaining - quantity
      const nextStatus: RequestStatus = remainingAfter === 0 ? 'issued' : 'partially_issued'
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
          oldValue: { status: request.status, issuedQuantity: request.issuedQuantity },
          newValue: {
            status: nextStatus,
            reference: fulfillmentReference,
            location: location.name,
            quantityIssued: quantity,
            remaining: remainingAfter,
          },
        },
        tx.query,
      )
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

      return remainingAfter === 0
        ? `${request.reference} fully issued`
        : `${request.reference} partially issued — ${remainingAfter} remaining`
    })

    revalidatePath('/requests')
    revalidatePath('/')
    return { status: 'success', message }
  } catch (error) {
    if (error instanceof RequestError) return { status: 'error', message: error.message }
    throw error
  }
}
