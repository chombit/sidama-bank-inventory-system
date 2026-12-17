'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState } from '@/lib/types'
import { authorizeAction, can, canAccessBranch } from '@/lib/server/access'
import { findItem, findLocation, findUser } from '@/lib/server/db'
import { ReturnError, createReturn } from '@/lib/server/queries-returns'
import {
  ReturnLifecycleError,
  createEmployeeReturn,
  resolveAwaitingReturnQuantity,
  resubmitEmployeeReturn,
  receiveAndInspectReturn,
  reviewEmployeeReturn,
} from '@/lib/server/queries-return-lifecycle'
import {
  ReturnResolutionError,
  completeReturnRepair,
  completeRepairAndReinspect,
  decideReturnDisposal,
  executeReturnDisposal,
  recommendReturnForDisposal,
  startReturnRepair,
} from '@/lib/server/queries-return-repair-disposal'
import { halfUpMoney } from '@/lib/server/queries-finance'
import { UNAUTHORIZED, formObject, validationError } from '@/lib/server/action-utils'

function message(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

export async function createReturnAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('returns.manage', 'item_return')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({
    itemId: z.string().min(1),
    locationId: z.string().min(1),
    quantity: z.coerce.number().int().min(1).max(1_000_000),
    reason: z.enum(['unused','damaged','resignation','department_transfer','other']),
    condition: z.enum(['serviceable','damaged','unserviceable']),
    outcome: z.enum(['restock','inspection','repair','disposal']),
    returningUserId: z.string().trim().optional().transform((value) => value || null),
    returningName: z.string().trim().max(120).optional().transform((value) => value || ''),
    requestId: z.string().trim().optional().transform((value) => value || null),
    evidenceReference: z.string().trim().max(255).optional().transform((value) => value || null),
    inspectionNotes: z.string().trim().max(1000).optional().transform((value) => value || null),
  }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const data = parsed.data
  const item = await findItem(data.itemId)
  if (!item || item.itemType !== 'consumable') return { status: 'error', message: 'Select a consumable item.' }
  const location = await findLocation(data.locationId)
  if (!location || location.status !== 'active') return { status: 'error', message: 'Select an active receiving location.' }
  if (!canAccessBranch(ctx, location.branchId)) return { status: 'error', message: 'Choose a location in your branch.' }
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
    return { status: 'success', message: `${result.reference} recorded as ${result.status.replaceAll('_', ' ')}` }
  } catch (error) {
    return error instanceof ReturnError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to record the return.') }
  }
}

export async function createEmployeeReturnAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('returns.create', 'item_return')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({
    sourceId: z.string().trim().min(1),
    quantity: z.coerce.number().int().min(1),
    reason: z.enum(['unused','damaged','resignation','department_transfer','other']),
    evidenceReference: z.string().trim().max(255).optional().transform((value) => value || null),
    notes: z.string().trim().max(1000).optional().transform((value) => value || null),
  }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const givItemId = parsed.data.sourceId.startsWith('giv:')
    ? Number(parsed.data.sourceId.slice(4))
    : null
  const assetId = parsed.data.sourceId.startsWith('asset:')
    ? parsed.data.sourceId.slice(6)
    : null
  if ((!givItemId || !Number.isInteger(givItemId) || givItemId <= 0) && !assetId) {
    return { status: 'error', message: 'Select a valid GIV line or fixed asset.' }
  }
  try {
    const result = await createEmployeeReturn(ctx, { ...parsed.data, givItemId, assetId })
    revalidatePath('/returns')
    revalidatePath('/clearances')
    return { status: 'success', message: `${result.reference} submitted for Department Head review` }
  } catch (error) {
    return error instanceof ReturnLifecycleError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to raise the return.') }
  }
}

export async function resubmitEmployeeReturnAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('returns.create', 'item_return')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({
    id: z.string().min(1),
    reason: z.enum(['unused','damaged','resignation','department_transfer','other']),
    evidenceReference: z.string().trim().max(255).optional().transform((value) => value || null),
    notes: z.string().trim().max(1000).optional().transform((value) => value || null),
  }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    await resubmitEmployeeReturn(ctx, parsed.data.id, parsed.data)
    revalidatePath('/returns')
    return { status: 'success', message: 'Corrected return resubmitted for Department Head review.' }
  } catch (error) {
    return error instanceof ReturnLifecycleError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to resubmit the return.') }
  }
}

export async function reviewEmployeeReturnAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('returns.review', 'item_return')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({
    id: z.string().min(1),
    decision: z.enum(['approved','returned_for_correction','rejected']),
    comments: z.string().trim().max(1000).optional().transform((value) => value || null),
  }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    await reviewEmployeeReturn(ctx, parsed.data.id, parsed.data.decision, parsed.data.comments)
    revalidatePath('/returns')
    return { status: 'success', message: `Return ${parsed.data.decision.replaceAll('_', ' ')}` }
  } catch (error) {
    return error instanceof ReturnLifecycleError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to review the return.') }
  }
}

export async function receiveAndInspectReturnAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('returns.inspect', 'item_return')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({
    id: z.string().min(1),
    receivedQuantity: z.coerce.number().int().min(1),
    acceptedQuantity: z.coerce.number().int().min(0).default(0),
    repairQuantity: z.coerce.number().int().min(0).default(0),
    disposalQuantity: z.coerce.number().int().min(0).default(0),
    awaitingQuantity: z.coerce.number().int().min(0).default(0),
    condition: z.enum(['new','good','fair','poor','damaged']),
    notes: z.string().trim().max(2000).optional().transform((value) => value || null),
    evidenceReference: z.string().trim().max(255).optional().transform((value) => value || null),
  }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const result = await receiveAndInspectReturn(ctx, parsed.data.id, parsed.data)
    revalidatePath('/returns')
    revalidatePath('/stock')
    revalidatePath('/clearances')
    return { status: 'success', message: `Return resolved to ${result.status.replaceAll('_', ' ')}` }
  } catch (error) {
    return error instanceof ReturnLifecycleError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to inspect the return.') }
  }
}

export async function resolveAwaitingReturnQuantityAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('returns.inspect', 'item_return')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({
    id: z.string().min(1),
    acceptedQuantity: z.coerce.number().int().min(0),
    repairQuantity: z.coerce.number().int().min(0),
    disposalQuantity: z.coerce.number().int().min(0),
    awaitingQuantity: z.coerce.number().int().min(0),
    condition: z.enum(['new','good','fair','poor','damaged']),
    notes: z.string().trim().max(2000).optional().transform((value) => value || null),
    evidenceReference: z.string().trim().max(255).optional().transform((value) => value || null),
  }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const result = await resolveAwaitingReturnQuantity(ctx, parsed.data.id, parsed.data)
    revalidatePath('/returns')
    revalidatePath('/stock')
    revalidatePath('/clearances')
    return { status: 'success', message: `Outstanding quantities classified; return is ${result.status.replaceAll('_', ' ')}.` }
  } catch (error) {
    return error instanceof ReturnLifecycleError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to classify outstanding quantities.') }
  }
}

export async function startReturnRepairAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('returns.repair', 'item_return')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({
    id: z.string().min(1),
    vendor: z.string().trim().max(180).optional().transform((value) => value || null),
    description: z.string().trim().min(3).max(2000),
    expectedCompletion: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().transform((value) => value || null),
    cost: z.coerce.number().min(0),
  }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const result = await startReturnRepair(ctx, parsed.data.id, { ...parsed.data, cost: halfUpMoney(parsed.data.cost) })
    revalidatePath('/returns')
    revalidatePath('/assets/maintenance')
    return { status: 'success', message: `Repair ${result.reference} dispatched.` }
  } catch (error) {
    return error instanceof ReturnResolutionError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to dispatch the repair.') }
  }
}

export async function completeReturnRepairAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('returns.repair', 'item_return')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({
    id: z.string().min(1),
    repairId: z.string().min(1),
    evidenceReference: z.string().trim().min(1).max(255),
    notes: z.string().trim().max(2000).optional().transform((value) => value || null),
  }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    await completeReturnRepair(ctx, parsed.data.id, parsed.data)
    revalidatePath('/returns')
    revalidatePath('/clearances')
    return { status: 'success', message: 'Repaired items received and marked for mandatory reinspection.' }
  } catch (error) {
    return error instanceof ReturnResolutionError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to record repair completion.') }
  }
}

export async function completeRepairAndReinspectAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('returns.repair', 'item_return')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({
    id: z.string().min(1),
    repairId: z.string().min(1),
    acceptedQuantity: z.coerce.number().int().min(0),
    failedQuantity: z.coerce.number().int().min(0),
    evidenceReference: z.string().trim().max(255).optional().transform((value) => value || null),
    notes: z.string().trim().max(2000).optional().transform((value) => value || null),
  }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    await completeRepairAndReinspect(ctx, parsed.data.id, parsed.data)
    revalidatePath('/returns')
    revalidatePath('/stock')
    return { status: 'success', message: 'Repair reinspection recorded.' }
  } catch (error) {
    return error instanceof ReturnResolutionError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to reinspect repair.') }
  }
}

export async function recommendReturnForDisposalAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('returns.disposal.recommend', 'item_return')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({
    id: z.string().min(1),
    evidenceReference: z.string().trim().min(1).max(255),
    notes: z.string().trim().max(1000).optional().transform((value) => value || null),
  }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    await recommendReturnForDisposal(ctx, parsed.data.id, parsed.data)
    revalidatePath('/returns')
    return { status: 'success', message: 'Disposal submitted for approval.' }
  } catch (error) {
    return error instanceof ReturnResolutionError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to recommend disposal.') }
  }
}

export async function decideReturnDisposalAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('returns.disposal.approve', 'item_return')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({
    id: z.string().min(1),
    decision: z.enum(['approved','rejected']),
    comments: z.string().trim().min(3).max(1000),
  }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    await decideReturnDisposal(ctx, parsed.data.id, parsed.data)
    revalidatePath('/returns')
    revalidatePath('/assets/disposals')
    return { status: 'success', message: `Disposal ${parsed.data.decision}.` }
  } catch (error) {
    return error instanceof ReturnResolutionError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to decide the disposal.') }
  }
}

export async function executeReturnDisposalAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('returns.disposal.execute', 'item_return')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({
    id: z.string().min(1),
    method: z.enum(['sale','donation','scrap','recycling','other']),
    evidenceReference: z.string().trim().min(1).max(255),
    proceedsAmount: z.coerce.number().min(0),
    disposalCosts: z.coerce.number().min(0),
    notes: z.string().trim().max(1000).optional().transform((value) => value || null),
  }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    await executeReturnDisposal(ctx, parsed.data.id, {
      ...parsed.data,
      proceedsAmount: halfUpMoney(parsed.data.proceedsAmount),
      disposalCosts: halfUpMoney(parsed.data.disposalCosts),
    })
    revalidatePath('/returns')
    revalidatePath('/assets')
    revalidatePath('/assets/disposals')
    revalidatePath('/clearances')
    revalidatePath('/finance')
    return { status: 'success', message: 'Approved disposal executed.' }
  } catch (error) {
    return error instanceof ReturnResolutionError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to execute the disposal.') }
  }
}
