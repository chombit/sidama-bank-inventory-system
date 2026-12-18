'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState } from '@/lib/types'
import { authorizeAction } from '@/lib/server/access'
import {
  VerificationError,
  countVerificationLine,
  createVerificationRound,
  lockVerificationRound,
  reconcileVerificationRound,
} from '@/lib/server/queries-verification'
import { UNAUTHORIZED, formObject, validationError } from '@/lib/server/action-utils'

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().transform((value) => value || null)

const createSchema = z.object({
  scopeType: z.enum(['location', 'department', 'category']),
  scopeId: z.string().trim().min(1, 'Select the scope'),
  periodStart: z.string().trim().min(1, 'Select the period start'),
  periodEnd: z.string().trim().min(1, 'Select the period end'),
  notes: optionalText(1000),
})

function message(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

export async function createVerificationRoundAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.verify', 'verification_round')
  if (!ctx) return UNAUTHORIZED
  const parsed = createSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  if (parsed.data.periodEnd < parsed.data.periodStart) {
    return { status: 'error', message: 'The period end must be on or after the start.' }
  }
  try {
    const result = await createVerificationRound(ctx, parsed.data)
    revalidatePath('/assets/verification')
    revalidatePath('/assets')
    return { status: 'success', message: `${result.reference} created with ${result.lineCount} line(s) to count` }
  } catch (error) {
    if (error instanceof VerificationError) return { status: 'error', message: error.message }
    console.error('createVerificationRoundAction:', error)
    return { status: 'error', message: message(error, 'Failed to create the verification round.') }
  }
}

const countSchema = z.object({
  lineId: z.string().min(1),
  countedQuantity: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === undefined || value === '' ? null : Number(value)))
    .refine((value) => value === null || (Number.isInteger(value) && value >= 0), 'Enter a whole count'),
  wrongLocation: z.string().optional().transform((value) => value === 'on' || value === 'true'),
  notes: optionalText(1000),
})

export async function countVerificationLineAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.verify', 'verification_line')
  if (!ctx) return UNAUTHORIZED
  const parsed = countSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const result = await countVerificationLine(ctx, parsed.data.lineId, {
      countedQuantity: parsed.data.countedQuantity,
      wrongLocation: parsed.data.wrongLocation,
      notes: parsed.data.notes,
    })
    revalidatePath('/assets/verification')
    return { status: 'success', message: `Line counted: ${result.result.replaceAll('_', ' ')}` }
  } catch (error) {
    if (error instanceof VerificationError) return { status: 'error', message: error.message }
    console.error('countVerificationLineAction:', error)
    return { status: 'error', message: message(error, 'Failed to record the count.') }
  }
}

const reconcileSchema = z.object({
  id: z.string().min(1),
  notes: optionalText(1000),
})

export async function reconcileVerificationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.verify', 'verification_round')
  if (!ctx) return UNAUTHORIZED
  const parsed = reconcileSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const result = await reconcileVerificationRound(ctx, parsed.data.id, parsed.data.notes)
    revalidatePath('/assets/verification')
    revalidatePath('/assets')
    return { status: 'success', message: `${result.reference} reconciled and sent for approval` }
  } catch (error) {
    if (error instanceof VerificationError) return { status: 'error', message: error.message }
    console.error('reconcileVerificationAction:', error)
    return { status: 'error', message: message(error, 'Failed to reconcile the round.') }
  }
}

const lockSchema = z.object({
  id: z.string().min(1),
  comments: z.string().trim().min(3, 'Record the approval note').max(1000),
})

export async function lockVerificationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.view', 'verification_round')
  if (!ctx) return UNAUTHORIZED
  if (!ctx.permissions.includes('assets.verification.approve')) {
    return { status: 'error', message: 'Only the Approving Authority can lock a verification round.' }
  }
  const parsed = lockSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const result = await lockVerificationRound(ctx, parsed.data.id, parsed.data.comments)
    revalidatePath('/assets/verification')
    return { status: 'success', message: `${result.reference} approved and locked` }
  } catch (error) {
    if (error instanceof VerificationError) return { status: 'error', message: error.message }
    console.error('lockVerificationAction:', error)
    return { status: 'error', message: message(error, 'Failed to lock the round.') }
  }
}
