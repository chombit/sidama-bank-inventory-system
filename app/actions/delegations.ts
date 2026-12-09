'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState } from '@/lib/types'
import { authorizeAction } from '@/lib/server/access'
import { DelegationError, createDelegation, revokeDelegation } from '@/lib/server/queries-delegations'
import { UNAUTHORIZED, formObject, validationError } from '@/lib/server/action-utils'

function message(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

const createSchema = z.object({
  delegatorUserId: z.string().min(1, 'Select the approver delegating authority'),
  delegateUserId: z.string().min(1, 'Select the delegate'),
  startsOn: z.string().trim().min(1, 'Select the start date'),
  endsOn: z.string().trim().min(1, 'Select the end date'),
  reason: z.string().trim().min(10, 'Record the written instruction or reason').max(1000),
})

export async function createDelegationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('delegations.manage', 'delegation')
  if (!ctx) return UNAUTHORIZED
  const parsed = createSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    await createDelegation(ctx, parsed.data)
    revalidatePath('/delegations')
    return { status: 'success', message: 'Delegation created and recorded in the audit trail' }
  } catch (error) {
    if (error instanceof DelegationError) return { status: 'error', message: error.message }
    console.error('createDelegationAction:', error)
    return { status: 'error', message: message(error, 'Failed to create the delegation.') }
  }
}

const revokeSchema = z.object({
  id: z.string().min(1),
  reason: z.string().trim().min(3, 'Give a reason for revocation').max(1000),
})

export async function revokeDelegationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('delegations.manage', 'delegation')
  if (!ctx) return UNAUTHORIZED
  const parsed = revokeSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    await revokeDelegation(ctx, parsed.data.id, parsed.data.reason)
    revalidatePath('/delegations')
    return { status: 'success', message: 'Delegation revoked' }
  } catch (error) {
    if (error instanceof DelegationError) return { status: 'error', message: error.message }
    console.error('revokeDelegationAction:', error)
    return { status: 'error', message: message(error, 'Failed to revoke the delegation.') }
  }
}
