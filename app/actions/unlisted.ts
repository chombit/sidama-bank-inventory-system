'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState } from '@/lib/types'
import { authorizeAction, can, canAccessBranch } from '@/lib/server/access'
import { writeAudit } from '@/lib/server/audit'
import { findLocation } from '@/lib/server/db'
import {
  UnlistedReceiptError,
  listUnlistedTargets,
  receiveUnlistedLine,
} from '@/lib/server/queries-grv'
import { UNAUTHORIZED, formObject, validationError } from '@/lib/server/action-utils'

const receiptSchema = z.object({
  requestId: z.string().min(1),
  lineId: z.string().min(1),
  locationId: z.string().min(1, 'Select the receiving location'),
  quantity: z.coerce.number().int('Whole units only').min(1, 'Quantity must be at least 1').max(1_000_000),
  conditionNotes: z.string().trim().max(1000).optional().transform((value) => value || null),
})

export async function receiveUnlistedLineAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('grv.manage', 'grv')
  if (!ctx) return UNAUTHORIZED
  const parsed = receiptSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const { requestId, lineId, locationId, quantity, conditionNotes } = parsed.data

  const targets = await listUnlistedTargets(requestId)
  const target = targets.find((entry) => entry.lineId === lineId)
  if (!target) {
    return { status: 'error', message: 'This unlisted line is no longer awaiting a receipt.' }
  }
  if (!canAccessBranch(ctx, target.branchId)) {
    return { status: 'error', message: 'This request belongs to another branch.' }
  }

  const location = await findLocation(locationId)
  if (!location || location.status !== 'active') {
    return { status: 'error', message: 'Select an active receiving location.' }
  }
  if (location.branchId !== target.branchId) {
    return { status: 'error', message: 'Receive the item at a location in the requesting branch.' }
  }
  if (can(ctx, 'scope.own_locations') && location.custodianUserId !== ctx.user.id) {
    return { status: 'error', message: 'You can only receive items into locations in your custody.' }
  }
  if (quantity > target.remainingQuantity) {
    return {
      status: 'error',
      message: `Only ${target.remainingQuantity} ${target.unitOfMeasurement}(s) remain outstanding on this line.`,
    }
  }

  try {
    const result = await receiveUnlistedLine({
      requestId,
      lineId,
      locationId,
      quantity,
      conditionNotes,
      performedBy: ctx.user.id,
    })

    await writeAudit({
      userId: ctx.user.id,
      username: ctx.user.username,
      action: 'UNLISTED_RECEIVED',
      entityType: 'grv',
      entityId: result.grvId,
      newValue: {
        grvNumber: result.grvNumber,
        requestId,
        lineId,
        itemId: result.itemId,
        itemCode: result.itemCode,
        itemName: result.itemName,
        quantity,
        locationId,
      },
    })

    revalidatePath('/requests')
    revalidatePath('/grv')
    revalidatePath(`/grv/${result.grvId}`)
    revalidatePath('/stock')
    revalidatePath('/')
    return {
      status: 'success',
      message: `${result.itemName} registered as ${result.itemCode} on ${result.grvNumber} and linked to ${target.requestReference}`,
    }
  } catch (error) {
    if (error instanceof UnlistedReceiptError) return { status: 'error', message: error.message }
    console.error('receiveUnlistedLineAction:', error)
    return { status: 'error', message: 'Failed to register the unlisted receipt.' }
  }
}
