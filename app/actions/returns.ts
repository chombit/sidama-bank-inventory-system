'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState } from '@/lib/types'
import { authorizeAction, can, canAccessBranch } from '@/lib/server/access'
import { findItem, findLocation, findUser } from '@/lib/server/db'
import { ReturnError, createReturn } from '@/lib/server/queries-returns'
import { UNAUTHORIZED, formObject, validationError } from '@/lib/server/action-utils'

const returnSchema = z
  .object({
    itemId: z.string().min(1, 'Select an item'),
    locationId: z.string().min(1, 'Select a receiving location'),
    quantity: z.coerce.number().int('Whole units only').min(1, 'Quantity must be at least 1').max(1_000_000),
    reason: z.enum(['unused', 'damaged', 'resignation', 'department_transfer', 'other']),
    condition: z.enum(['serviceable', 'damaged', 'unserviceable']),
    outcome: z.enum(['restock', 'inspection', 'repair', 'disposal']),
    returningUserId: z.string().trim().optional().transform((value) => value || null),
    returningName: z.string().trim().max(120).optional().transform((value) => value || ''),
    requestId: z.string().trim().optional().transform((value) => value || null),
    evidenceReference: z.string().trim().max(255).optional().transform((value) => value || null),
    inspectionNotes: z.string().trim().max(1000).optional().transform((value) => value || null),
  })
  .superRefine((value, context) => {
    if (value.outcome === 'restock' && value.condition !== 'serviceable') {
      context.addIssue({
        code: 'custom',
        path: ['outcome'],
        message: 'Only serviceable items can be returned directly to stock.',
      })
    }
    if (!value.returningUserId && value.returningName.length < 3) {
      context.addIssue({
        code: 'custom',
        path: ['returningName'],
        message: 'Enter the returning employee or select a system user',
      })
    }
  })

function message(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

export async function createReturnAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('returns.manage', 'item_return')
  if (!ctx) return UNAUTHORIZED
  const parsed = returnSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const data = parsed.data

  const item = await findItem(data.itemId)
  if (!item || item.itemType !== 'consumable') {
    return { status: 'error', message: 'Select a consumable item from the catalogue.' }
  }
  const location = await findLocation(data.locationId)
  if (!location || location.status !== 'active') {
    return { status: 'error', message: 'Select an active receiving location.' }
  }
  if (!canAccessBranch(ctx, location.branchId)) {
    return { status: 'error', message: 'Choose a location in your branch.' }
  }
  if (can(ctx, 'scope.own_locations') && location.custodianUserId !== ctx.user.id) {
    return { status: 'error', message: 'You can only receive returns into locations in your custody.' }
  }

  let returningName = data.returningName
  if (data.returningUserId) {
    const user = await findUser(data.returningUserId)
    if (!user) return { status: 'error', message: 'Returning employee not found.' }
    returningName = user.fullName
  }

  try {
    const result = await createReturn(ctx, { ...data, returningName })
    revalidatePath('/returns')
    revalidatePath('/stock')
    revalidatePath('/')
    return {
      status: 'success',
      message:
        result.status === 'restocked'
          ? `${result.reference} returned to stock${result.transactionReference ? ` — ${result.transactionReference}` : ''}`
          : `${result.reference} recorded as ${result.status.replaceAll('_', ' ')}`,
    }
  } catch (error) {
    if (error instanceof ReturnError) return { status: 'error', message: error.message }
    console.error('createReturnAction:', error)
    return { status: 'error', message: message(error, 'Failed to record the return.') }
  }
}
