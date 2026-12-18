'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState } from '@/lib/types'
import { authorizeAction, can } from '@/lib/server/access'
import { findDepartment, findLocation, findUser, now } from '@/lib/server/db'
import { getSession } from '@/lib/server/session'
import {
  AssetError,
  ASSET_BLOCKED_STATUSES,
  acknowledgeAssetAssignment,
  assignAsset,
  createFixedAsset,
  findAsset,
} from '@/lib/server/queries-assets'
import {
  TransferError,
  createAssetTransfer,
  decideAssetTransfer,
  findAssetTransfer,
  receiveAssetTransfer,
} from '@/lib/server/queries-asset-transfers'
import {
  MaintenanceError,
  advanceMaintenance,
  createMaintenanceRequest,
  decideMaintenance,
  findAssetMaintenance,
  reviewMaintenance,
} from '@/lib/server/queries-asset-maintenance'
import {
  AssetLossError,
  decideAssetLoss,
  findAssetLoss,
  investigateAssetLoss,
  reportAssetLoss,
} from '@/lib/server/queries-asset-losses'
import {
  DisposalError,
  completeAssetDisposal,
  decideAssetDisposal,
  findAssetDisposal,
  requestAssetDisposal,
} from '@/lib/server/queries-asset-disposals'
import { UNAUTHORIZED, formObject, validationError } from '@/lib/server/action-utils'

const condition = z.enum(['new', 'good', 'fair', 'poor', 'damaged'])
const optionalId = z.string().trim().optional().transform((value) => value || null)
const optionalText = (max: number) =>
  z.string().trim().max(max).optional().transform((value) => value || null)

function message(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

function refreshAssetPaths(assetId?: string) {
  revalidatePath('/assets')
  revalidatePath('/assets/my')
  revalidatePath('/assets/transfers')
  revalidatePath('/assets/maintenance')
  revalidatePath('/assets/losses')
  revalidatePath('/assets/disposals')
  revalidatePath('/clearances')
  revalidatePath('/')
  if (assetId) revalidatePath(`/assets/${assetId}`)
}

/* -------------------------------------------------------------------------- */
/* Registration and custody                                                    */
/* -------------------------------------------------------------------------- */

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Enter the asset name').max(180),
  description: optionalText(2000),
  category: z.string().trim().min(2, 'Enter a category').max(120),
  makeModel: optionalText(180),
  serialNumber: optionalText(120),
  acquisitionDate: optionalId,
  acquisitionCost: z.coerce.number().min(0).max(1_000_000_000).default(0),
  conditionStatus: condition.default('good'),
  departmentId: optionalId,
  locationId: optionalId,
  itemId: optionalId,
  grvId: optionalId,
  custodianUserId: optionalId,
  notes: optionalText(1000),
  acknowledgementReference: optionalText(255),
})

export async function registerAssetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.manage', 'fixed_asset')
  if (!ctx) return UNAUTHORIZED
  const parsed = registerSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const data = parsed.data

  const department = data.departmentId ? await findDepartment(data.departmentId) : null
  if (data.departmentId && (!department || department.branchId !== ctx.user.branchId)) {
    return { status: 'error', message: 'Select a department in your branch.' }
  }
  const location = data.locationId ? await findLocation(data.locationId) : null
  if (data.locationId && (!location || location.branchId !== ctx.user.branchId)) {
    return { status: 'error', message: 'Select a location in your branch.' }
  }
  const custodian = data.custodianUserId ? await findUser(data.custodianUserId) : null
  if (data.custodianUserId && (!custodian || custodian.branchId !== ctx.user.branchId)) {
    return { status: 'error', message: 'Select a custodian in your branch.' }
  }

  try {
    const result = await createFixedAsset(ctx, {
      ...data,
      branchId: ctx.user.branchId,
      custodianName: custodian?.fullName ?? null,
    })
    refreshAssetPaths(result.id)
    return { status: 'success', message: `${result.assetCode} registered in the fixed asset register` }
  } catch (error) {
    if (error instanceof AssetError) return { status: 'error', message: error.message }
    console.error('registerAssetAction:', error)
    return { status: 'error', message: message(error, 'Failed to register the asset.') }
  }
}

const assignSchema = z.object({
  assetId: z.string().min(1, 'Select an asset'),
  toUserId: z.string().min(1, 'Select the employee'),
  employeeNumber: optionalText(60),
  departmentId: z.string().min(1, 'Select the department'),
  locationId: z.string().min(1, 'Select the location'),
  conditionStatus: condition.default('good'),
  assignmentReason: z.string().trim().min(5, 'Record the assignment reason').max(1000),
  assignmentReference: optionalText(255),
  notes: optionalText(1000),
})

export async function assignAssetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.assign', 'fixed_asset')
  if (!ctx) return UNAUTHORIZED
  const parsed = assignSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const data = parsed.data

  const asset = await findAsset(data.assetId)
  if (!asset) return { status: 'error', message: 'Asset not found.' }
  if (asset.branchId !== ctx.user.branchId && !can(ctx, 'scope.all_branches')) {
    return { status: 'error', message: 'This asset belongs to another branch.' }
  }
  if (asset.status !== 'in_stock') {
    return { status: 'error', message: 'Only available assets held in store can be assigned.' }
  }
  if (ASSET_BLOCKED_STATUSES.includes(asset.status)) {
    return { status: 'error', message: 'This asset cannot be assigned in its current state.' }
  }
  const user = await findUser(data.toUserId)
  if (!user || user.status !== 'active') return { status: 'error', message: 'Select an active employee.' }
  if (user.branchId !== asset.branchId) {
    return { status: 'error', message: 'Select an employee in the asset’s branch.' }
  }
  const department = await findDepartment(data.departmentId)
  if (!department || department.branchId !== asset.branchId) {
    return { status: 'error', message: 'Select a department in the asset’s branch.' }
  }
  const location = await findLocation(data.locationId)
  if (!location || location.status !== 'active' || location.branchId !== asset.branchId) {
    return { status: 'error', message: 'Select an active location in the asset’s branch.' }
  }
  if (can(ctx, 'scope.own_locations') && location.custodianUserId !== ctx.user.id) {
    return { status: 'error', message: 'You can only assign assets from locations in your custody.' }
  }

  try {
    const result = await assignAsset(ctx, { ...data, toName: user.fullName })
    refreshAssetPaths(data.assetId)
    return {
      status: 'success',
      message: `${result.assetCode} reserved for ${user.fullName}; awaiting employee acknowledgement`,
    }
  } catch (error) {
    if (error instanceof AssetError) return { status: 'error', message: error.message }
    console.error('assignAssetAction:', error)
    return { status: 'error', message: message(error, 'Failed to assign the asset.') }
  }
}

const acknowledgeAssetSchema = z.object({
  assetId: z.string().min(1, 'Select an asset'),
  reference: optionalText(255),
  comments: optionalText(1000),
  confirm: z.string().refine((value) => value === 'on' || value === 'true', 'Confirm that you received the asset'),
})

export async function acknowledgeAssetAssignmentAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  // Deliberately no assets.* permission: the acknowledgement is the receiving
  // employee's authenticated action, not an administrative override.
  const ctx = await getSession()
  if (!ctx) return UNAUTHORIZED
  const parsed = acknowledgeAssetSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const { assetId, reference, comments } = parsed.data

  try {
    const result = await acknowledgeAssetAssignment(ctx, { assetId, reference, comments })
    refreshAssetPaths(assetId)
    return {
      status: 'success',
      message: `${result.assetCode} acknowledged as received`,
    }
  } catch (error) {
    if (error instanceof AssetError) return { status: 'error', message: error.message }
    console.error('acknowledgeAssetAssignmentAction:', error)
    return { status: 'error', message: message(error, 'Failed to acknowledge the asset.') }
  }
}

/* -------------------------------------------------------------------------- */
/* Transfers                                                                   */
/* -------------------------------------------------------------------------- */

const transferSchema = z.object({
  assetId: z.string().min(1, 'Select an asset'),
  toUserId: z.string().min(1, 'Select the receiving employee'),
  toEmployeeNumber: optionalText(60),
  toDepartmentId: z.string().min(1, 'Select the receiving department'),
  toLocationId: optionalId,
  reason: z.string().trim().min(5, 'Give a reason for the transfer').max(1000),
  conditionBefore: condition,
  notes: optionalText(1000),
})

export async function createAssetTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.transfer', 'asset_transfer')
  if (!ctx) return UNAUTHORIZED
  const parsed = transferSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const data = parsed.data

  const asset = await findAsset(data.assetId)
  if (!asset) return { status: 'error', message: 'Asset not found.' }
  const user = await findUser(data.toUserId)
  if (!user) return { status: 'error', message: 'Receiving employee not found.' }
  const department = await findDepartment(data.toDepartmentId)
  if (!department) return { status: 'error', message: 'Receiving department not found.' }

  try {
    const result = await createAssetTransfer(ctx, { ...data, toName: user.fullName })
    refreshAssetPaths(asset.id)
    return { status: 'success', message: `${result.reference} raised for ${result.assetCode}` }
  } catch (error) {
    if (error instanceof TransferError) return { status: 'error', message: error.message }
    console.error('createAssetTransferAction:', error)
    return { status: 'error', message: message(error, 'Failed to raise the transfer.') }
  }
}

const decisionSchema = z.object({
  id: z.string().min(1),
  decision: z.enum(['approved', 'rejected']),
  comments: optionalText(1000),
})

export async function decideAssetTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.view', 'asset_transfer')
  if (!ctx) return UNAUTHORIZED
  const parsed = decisionSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  if (parsed.data.decision === 'rejected' && !parsed.data.comments) {
    return { status: 'error', message: 'Give a reason for rejecting the transfer.' }
  }
  try {
    const result = await decideAssetTransfer(ctx, parsed.data.id, {
      decision: parsed.data.decision,
      comments: parsed.data.comments ?? '',
    })
    refreshAssetPaths(result.assetId)
    return {
      status: 'success',
      message: `${result.reference} ${parsed.data.decision === 'approved' ? 'approved for receipt' : 'rejected'}`,
    }
  } catch (error) {
    if (error instanceof TransferError) return { status: 'error', message: error.message }
    console.error('decideAssetTransferAction:', error)
    return { status: 'error', message: message(error, 'Failed to record the decision.') }
  }
}

const receiveSchema = z.object({
  id: z.string().min(1),
  conditionOnReceipt: condition,
  acknowledgementReference: z.string().trim().min(1, 'Record the signed acknowledgement').max(255),
  notes: optionalText(1000),
})

export async function receiveAssetTransferAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.view', 'asset_transfer')
  if (!ctx) return UNAUTHORIZED
  const parsed = receiveSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const result = await receiveAssetTransfer(ctx, parsed.data.id, {
      conditionOnReceipt: parsed.data.conditionOnReceipt,
      acknowledgementReference: parsed.data.acknowledgementReference,
      notes: parsed.data.notes,
    })
    refreshAssetPaths(result.assetId)
    return { status: 'success', message: `${result.reference} completed; custody moved to ${result.toName}` }
  } catch (error) {
    if (error instanceof TransferError) return { status: 'error', message: error.message }
    console.error('receiveAssetTransferAction:', error)
    return { status: 'error', message: message(error, 'Failed to complete the transfer.') }
  }
}

/* -------------------------------------------------------------------------- */
/* Maintenance                                                                 */
/* -------------------------------------------------------------------------- */

const maintenanceReportSchema = z.object({
  assetId: z.string().min(1, 'Select an asset'),
  faultDescription: z.string().trim().min(5, 'Describe the fault').max(2000),
  evidenceReference: optionalText(255),
  notes: optionalText(1000),
})

export async function reportMaintenanceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.view', 'asset_maintenance')
  if (!ctx) return UNAUTHORIZED
  const parsed = maintenanceReportSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const result = await createMaintenanceRequest(ctx, {
      assetId: parsed.data.assetId,
      faultDescription: parsed.data.faultDescription,
      notes: parsed.data.notes,
      evidenceReference: parsed.data.evidenceReference,
    })
    refreshAssetPaths(parsed.data.assetId)
    return { status: 'success', message: `${result.reference} logged for ${result.assetCode}` }
  } catch (error) {
    if (error instanceof MaintenanceError) return { status: 'error', message: error.message }
    console.error('reportMaintenanceAction:', error)
    return { status: 'error', message: message(error, 'Failed to report the fault.') }
  }
}

const maintenanceReviewSchema = z.object({
  id: z.string().min(1),
  diagnosis: z.string().trim().min(3, 'Record the diagnosis').max(2000),
  route: z.enum(['internal', 'external', 'disposal']),
  vendor: optionalText(180),
  estimatedCost: z.coerce.number().min(0).max(1_000_000_000).default(0),
  scheduledFor: optionalId,
})

export async function reviewMaintenanceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.maintenance', 'asset_maintenance')
  if (!ctx) return UNAUTHORIZED
  const parsed = maintenanceReviewSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  if (parsed.data.route === 'external' && !parsed.data.vendor) {
    return { status: 'error', message: 'Record the external vendor.' }
  }
  try {
    const record = await findAssetMaintenance(parsed.data.id)
    const result = await reviewMaintenance(ctx, parsed.data.id, {
      diagnosis: parsed.data.diagnosis,
      route: parsed.data.route,
      vendor: parsed.data.vendor,
      estimatedCost: parsed.data.estimatedCost,
      scheduledFor: parsed.data.scheduledFor,
    })
    refreshAssetPaths(record?.assetId)
    return {
      status: 'success',
      message: result.needsAuthority
        ? `${result.reference} escalated to the Approving Authority`
        : `${result.reference} approved for repair`,
    }
  } catch (error) {
    if (error instanceof MaintenanceError) return { status: 'error', message: error.message }
    console.error('reviewMaintenanceAction:', error)
    return { status: 'error', message: message(error, 'Failed to review the request.') }
  }
}

const maintenanceDecisionSchema = z.object({
  id: z.string().min(1),
  decision: z.enum(['approved', 'rejected']),
  comments: optionalText(1000),
})

export async function decideMaintenanceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.view', 'asset_maintenance')
  if (!ctx) return UNAUTHORIZED
  if (!ctx.permissions.includes('assets.maintenance.approve')) {
    return { status: 'error', message: 'Only the Approving Authority can decide high-value repairs.' }
  }
  const parsed = maintenanceDecisionSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const record = await findAssetMaintenance(parsed.data.id)
    const result = await decideMaintenance(ctx, parsed.data.id, {
      decision: parsed.data.decision,
      comments: parsed.data.comments ?? '',
    })
    refreshAssetPaths(record?.assetId)
    return { status: 'success', message: `${result.reference} ${parsed.data.decision}` }
  } catch (error) {
    if (error instanceof MaintenanceError) return { status: 'error', message: error.message }
    console.error('decideMaintenanceAction:', error)
    return { status: 'error', message: message(error, 'Failed to record the decision.') }
  }
}

const maintenanceAdvanceSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['in_repair', 'repaired', 'returned', 'unrepairable']),
  finalCondition: condition.optional().or(z.literal('')).transform((value) => value || null),
  repairCost: z.coerce.number().min(0).max(1_000_000_000).optional(),
  acknowledgementReference: optionalText(255),
  notes: optionalText(1000),
})

export async function advanceMaintenanceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.maintenance', 'asset_maintenance')
  if (!ctx) return UNAUTHORIZED
  const parsed = maintenanceAdvanceSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const record = await findAssetMaintenance(parsed.data.id)
    const result = await advanceMaintenance(ctx, parsed.data.id, {
      status: parsed.data.status,
      finalCondition: parsed.data.finalCondition,
      repairCost: parsed.data.repairCost,
      acknowledgementReference: parsed.data.acknowledgementReference,
      notes: parsed.data.notes,
    })
    refreshAssetPaths(record?.assetId)
    return { status: 'success', message: `${result.reference} moved to ${parsed.data.status.replaceAll('_', ' ')}` }
  } catch (error) {
    if (error instanceof MaintenanceError) return { status: 'error', message: error.message }
    console.error('advanceMaintenanceAction:', error)
    return { status: 'error', message: message(error, 'Failed to update the repair.') }
  }
}

/* -------------------------------------------------------------------------- */
/* Lost, missing and stolen assets                                             */
/* -------------------------------------------------------------------------- */

const lossReportSchema = z.object({
  assetId: z.string().min(1, 'Select an asset'),
  lossType: z.enum(['lost', 'missing', 'stolen']),
  circumstances: z.string().trim().min(10, 'Describe the circumstances').max(4000),
  evidenceReference: optionalText(255),
})

export async function reportLossAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.view', 'asset_loss')
  if (!ctx) return UNAUTHORIZED
  const parsed = lossReportSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const result = await reportAssetLoss(ctx, parsed.data)
    refreshAssetPaths(parsed.data.assetId)
    return { status: 'success', message: `${result.reference} opened for ${result.assetCode}` }
  } catch (error) {
    if (error instanceof AssetLossError) return { status: 'error', message: error.message }
    console.error('reportLossAction:', error)
    return { status: 'error', message: message(error, 'Failed to report the loss.') }
  }
}

const lossInvestigateSchema = z.object({
  id: z.string().min(1),
  findings: z.string().trim().min(10, 'Record the investigation findings').max(4000),
  responsibleParty: optionalText(180),
  recovered: z.string().optional().transform((value) => value === 'on' || value === 'true'),
  notes: optionalText(1000),
})

export async function investigateLossAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.manage', 'asset_loss')
  if (!ctx) return UNAUTHORIZED
  const parsed = lossInvestigateSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const record = await findAssetLoss(parsed.data.id)
    const result = await investigateAssetLoss(ctx, parsed.data.id, {
      findings: parsed.data.findings,
      responsibleParty: parsed.data.responsibleParty,
      recovered: parsed.data.recovered,
      notes: parsed.data.notes,
    })
    refreshAssetPaths(record?.assetId)
    return {
      status: 'success',
      message: `${result.reference} ${parsed.data.recovered ? 'recorded as recovered' : 'investigation recorded'}`,
    }
  } catch (error) {
    if (error instanceof AssetLossError) return { status: 'error', message: error.message }
    console.error('investigateLossAction:', error)
    return { status: 'error', message: message(error, 'Failed to record the investigation.') }
  }
}

const lossDecisionSchema = z.object({
  id: z.string().min(1),
  decision: z.enum(['written_off', 'recovered']),
  decisionReference: z.string().trim().min(1, 'Record the decision reference').max(255),
  comments: optionalText(1000),
})

export async function decideLossAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.view', 'asset_loss')
  if (!ctx) return UNAUTHORIZED
  if (!ctx.permissions.includes('assets.loss.approve')) {
    return { status: 'error', message: 'Only the Approving Authority can close a loss case.' }
  }
  const parsed = lossDecisionSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const record = await findAssetLoss(parsed.data.id)
    const result = await decideAssetLoss(ctx, parsed.data.id, {
      decision: parsed.data.decision,
      decisionReference: parsed.data.decisionReference,
      comments: parsed.data.comments ?? '',
    })
    refreshAssetPaths(record?.assetId)
    return { status: 'success', message: `${result.reference} closed as ${parsed.data.decision.replaceAll('_', ' ')}` }
  } catch (error) {
    if (error instanceof AssetLossError) return { status: 'error', message: error.message }
    console.error('decideLossAction:', error)
    return { status: 'error', message: message(error, 'Failed to close the loss case.') }
  }
}

/* -------------------------------------------------------------------------- */
/* Disposal                                                                    */
/* -------------------------------------------------------------------------- */

const disposalRequestSchema = z.object({
  assetId: z.string().min(1, 'Select an asset'),
  reason: z.string().trim().min(5, 'Give a reason for disposal').max(1000),
  conditionNotes: optionalText(1000),
  inspectionResults: optionalText(4000),
  proposedMethod: z.enum(['sale', 'donation', 'scrap', 'recycling', 'other']),
})

export async function requestDisposalAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.dispose', 'asset_disposal')
  if (!ctx) return UNAUTHORIZED
  const parsed = disposalRequestSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const result = await requestAssetDisposal(ctx, parsed.data)
    refreshAssetPaths(parsed.data.assetId)
    return { status: 'success', message: `${result.reference} raised for ${result.assetCode}` }
  } catch (error) {
    if (error instanceof DisposalError) return { status: 'error', message: error.message }
    console.error('requestDisposalAction:', error)
    return { status: 'error', message: message(error, 'Failed to raise the disposal request.') }
  }
}

export async function decideDisposalAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.view', 'asset_disposal')
  if (!ctx) return UNAUTHORIZED
  if (!ctx.permissions.includes('assets.disposal.approve')) {
    return { status: 'error', message: 'Only the Approving Authority can decide a disposal.' }
  }
  const parsed = decisionSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  if (parsed.data.decision === 'rejected' && !parsed.data.comments) {
    return { status: 'error', message: 'Give a reason for rejecting the disposal.' }
  }
  try {
    const record = await findAssetDisposal(parsed.data.id)
    const result = await decideAssetDisposal(ctx, parsed.data.id, {
      decision: parsed.data.decision,
      comments: parsed.data.comments ?? '',
    })
    refreshAssetPaths(record?.assetId)
    return { status: 'success', message: `${result.reference} ${parsed.data.decision}` }
  } catch (error) {
    if (error instanceof DisposalError) return { status: 'error', message: error.message }
    console.error('decideDisposalAction:', error)
    return { status: 'error', message: message(error, 'Failed to record the decision.') }
  }
}

const disposalCompleteSchema = z.object({
  id: z.string().min(1),
  method: z.enum(['sale', 'donation', 'scrap', 'recycling', 'other']),
  evidenceReference: z.string().trim().min(1, 'Record the supporting document').max(255),
  notes: optionalText(1000),
})

export async function completeDisposalAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('assets.dispose', 'asset_disposal')
  if (!ctx) return UNAUTHORIZED
  const parsed = disposalCompleteSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    const record = await findAssetDisposal(parsed.data.id)
    await completeAssetDisposal(ctx, parsed.data.id, {
      method: parsed.data.method,
      evidenceReference: parsed.data.evidenceReference,
      notes: parsed.data.notes,
    })
    refreshAssetPaths(record?.assetId)
    return { status: 'success', message: `${record?.reference ?? 'Disposal'} completed` }
  } catch (error) {
    if (error instanceof DisposalError) return { status: 'error', message: error.message }
    console.error('completeDisposalAction:', error)
    return { status: 'error', message: message(error, 'Failed to complete the disposal.') }
  }
}

export async function expireDelegationsAction() {
  // Reserved for a scheduled job; delegations are evaluated by date at approval time.
  return { checkedAt: now() }
}
