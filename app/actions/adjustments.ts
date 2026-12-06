'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState } from '@/lib/types'
import { authorizeAction, can, canAccessBranch } from '@/lib/server/access'
import { writeAudit } from '@/lib/server/audit'
import { findItem, findLocation } from '@/lib/server/db'
import { ADJUSTMENT_APPROVAL_THRESHOLD, AdjustmentError, createAdjustment, decideAdjustment, findAdjustment } from '@/lib/server/queries-adjustments'
import { UNAUTHORIZED, formObject, validationError } from '@/lib/server/action-utils'

const adjustmentSchema = z.object({
  itemId: z.string().min(1, 'Select an item'),
  locationId: z.string().min(1, 'Select a location'),
  direction: z.enum(['increase', 'decrease']),
  reason: z.enum(['damage', 'loss', 'expiry', 'counting_error', 'other']),
  quantity: z.coerce.number().int('Whole units only').min(1, 'Quantity must be at least 1').max(1_000_000),
  explanation: z.string().trim().min(10, 'Explain the adjustment (at least 10 characters)').max(2000),
  evidenceReference: z.string().trim().max(255).optional().transform((value) => value || null),
})

function message(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

export async function createAdjustmentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('adjustments.manage', 'stock_adjustment')
  if (!ctx) return UNAUTHORIZED
  const parsed = adjustmentSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const data = parsed.data

  const item = await findItem(data.itemId)
  if (!item || item.itemType !== 'consumable') {
    return { status: 'error', message: 'Select a consumable item from the catalogue.' }
  }
  const location = await findLocation(data.locationId)
  if (!location || location.status !== 'active') {
    return { status: 'error', message: 'Select an active location.' }
  }
  if (!canAccessBranch(ctx, location.branchId)) {
    return { status: 'error', message: 'Choose a location in your branch.' }
  }
  if (can(ctx, 'scope.own_locations') && location.custodianUserId !== ctx.user.id) {
    return { status: 'error', message: 'You can only adjust stock in locations in your custody.' }
  }

  try {
    const result = await createAdjustment(ctx, data)
    revalidatePath('/adjustments')
    revalidatePath('/stock')
    revalidatePath('/')
    return {
      status: 'success',
      message: result.autoApprove
        ? `${result.reference} posted — ${result.transactionReference}`
        : `${result.reference} submitted for approval (above ${ADJUSTMENT_APPROVAL_THRESHOLD} units)`,
    }
  } catch (error) {
    if (error instanceof AdjustmentError) return { status: 'error', message: error.message }
    console.error('createAdjustmentAction:', error)
    return { status: 'error', message: message(error, 'Failed to record the adjustment.') }
  }
}

const decisionSchema = z
  .object({
    id: z.string().min(1),
    decision: z.enum(['approved', 'rejected']),
    comments: z.string().trim().max(1000).optional().transform((value) => value || ''),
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

export async function decideAdjustmentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('adjustments.approve', 'stock_adjustment')
  if (!ctx) return UNAUTHORIZED
  const parsed = decisionSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const { id, decision, comments } = parsed.data

  const adjustment = await findAdjustment(id)
  if (!adjustment) return { status: 'error', message: 'Adjustment not found.' }
  if (!canAccessBranch(ctx, adjustment.branchId)) {
    return { status: 'error', message: 'This adjustment belongs to another branch.' }
  }

  try {
    const result = await decideAdjustment(ctx, id, decision, comments)
    revalidatePath('/adjustments')
    revalidatePath('/stock')
    revalidatePath('/')
    return {
      status: 'success',
      message:
        decision === 'approved'
          ? `${result.reference} approved and posted${result.transactionReference ? ` — ${result.transactionReference}` : ''}`
          : `${result.reference} rejected`,
    }
  } catch (error) {
    if (error instanceof AdjustmentError) return { status: 'error', message: error.message }
    console.error('decideAdjustmentAction:', error)
    return { status: 'error', message: message(error, 'Failed to record the decision.') }
  }
}
