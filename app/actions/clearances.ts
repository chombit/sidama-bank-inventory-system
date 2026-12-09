'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState } from '@/lib/types'
import { authorizeAction } from '@/lib/server/access'
import {
  ClearanceError,
  approveDepartmentTransfer,
  completeClearance,
  createClearance,
  findClearance,
  updateClearanceItem,
} from '@/lib/server/queries-clearances'
import { UNAUTHORIZED, formObject, validationError } from '@/lib/server/action-utils'

const optionalText = (max: number) =>
  z.string().trim().max(max).optional().transform((value) => value || null)

const condition = z.enum(['new', 'good', 'fair', 'poor', 'damaged'])

function message(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

const createSchema = z
  .object({
    kind: z.enum(['exit', 'department_transfer']),
    employeeUserId: z.string().trim().optional().transform((value) => value || null),
    employeeName: z.string().trim().max(120).optional().transform((value) => value || ''),
    employeeNumber: optionalText(60),
    departmentId: z.string().min(1, 'Select the current department'),
    newDepartmentId: z.string().trim().optional().transform((value) => value || null),
    notes: optionalText(1000),
  })
  .superRefine((value, context) => {
    if (!value.employeeUserId && value.employeeName.length < 3) {
      context.addIssue({
        code: 'custom',
        path: ['employeeName'],
        message: 'Select an employee or enter their full name',
      })
    }
    if (value.kind === 'department_transfer' && !value.newDepartmentId) {
      context.addIssue({ code: 'custom', path: ['newDepartmentId'], message: 'Select the new department' })
    }
  })

export async function createClearanceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('clearance.manage', 'clearance')
  if (!ctx) return UNAUTHORIZED
  const parsed = createSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const result = await createClearance(ctx, parsed.data)
    revalidatePath('/clearances')
    revalidatePath('/')
    return {
      status: 'success',
      message: `${result.reference} opened with ${result.itemCount} outstanding item(s)`,
    }
  } catch (error) {
    if (error instanceof ClearanceError) return { status: 'error', message: error.message }
    console.error('createClearanceAction:', error)
    return { status: 'error', message: message(error, 'Failed to open the clearance case.') }
  }
}

const itemSchema = z.object({
  itemId: z.string().min(1),
  decision: z.enum(['returned', 'retained']),
  condition: condition.optional().or(z.literal('')).transform((value) => value || null),
  acknowledgementReference: optionalText(255),
  returnedQuantity: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value === undefined || value === '' ? null : Number(value)))
    .refine((value) => value === null || (Number.isInteger(value) && value >= 0), 'Enter a whole quantity'),
  notes: optionalText(1000),
})

export async function updateClearanceItemAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('clearance.manage', 'clearance_item')
  if (!ctx) return UNAUTHORIZED
  const parsed = itemSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    await updateClearanceItem(ctx, parsed.data.itemId, {
      decision: parsed.data.decision,
      condition: parsed.data.condition,
      acknowledgementReference: parsed.data.acknowledgementReference,
      returnedQuantity: parsed.data.returnedQuantity,
      notes: parsed.data.notes,
    })
    revalidatePath('/clearances')
    revalidatePath('/assets')
    return { status: 'success', message: `Item recorded as ${parsed.data.decision}` }
  } catch (error) {
    if (error instanceof ClearanceError) return { status: 'error', message: error.message }
    console.error('updateClearanceItemAction:', error)
    return { status: 'error', message: message(error, 'Failed to record the item.') }
  }
}

const completeSchema = z.object({
  id: z.string().min(1),
  evidenceReference: z.string().trim().min(1, 'Record the signed clearance evidence').max(255),
  notes: optionalText(1000),
  notCleared: z.string().optional().transform((value) => value === 'on' || value === 'true'),
})

export async function completeClearanceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('clearance.manage', 'clearance')
  if (!ctx) return UNAUTHORIZED
  const parsed = completeSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const clearance = await findClearance(parsed.data.id)
    const result = await completeClearance(ctx, parsed.data.id, {
      evidenceReference: parsed.data.evidenceReference,
      notes: parsed.data.notes,
      notCleared: parsed.data.notCleared,
    })
    revalidatePath('/clearances')
    revalidatePath('/')
    return {
      status: 'success',
      message: `${clearance?.reference ?? 'Clearance'} closed as ${result.status.replaceAll('_', ' ')}`,
    }
  } catch (error) {
    if (error instanceof ClearanceError) return { status: 'error', message: error.message }
    console.error('completeClearanceAction:', error)
    return { status: 'error', message: message(error, 'Failed to close the clearance.') }
  }
}

const approveSchema = z.object({
  id: z.string().min(1),
  comments: z.string().trim().min(3, 'Record the approval note').max(1000),
})

export async function approveDepartmentTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('clearance.view', 'clearance')
  if (!ctx) return UNAUTHORIZED
  const parsed = approveSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const clearance = await findClearance(parsed.data.id)
    const result = await approveDepartmentTransfer(ctx, parsed.data.id, parsed.data.comments)
    revalidatePath('/clearances')
    revalidatePath('/assets')
    return {
      status: 'success',
      message: `${clearance?.reference ?? 'Transfer'} approved with ${result.retainedAssets} retained asset(s)`,
    }
  } catch (error) {
    if (error instanceof ClearanceError) return { status: 'error', message: error.message }
    console.error('approveDepartmentTransferAction:', error)
    return { status: 'error', message: message(error, 'Failed to approve the department transfer.') }
  }
}
