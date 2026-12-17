'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { can, canAccessBranch, authorizeAction } from '@/lib/server/access'
import { writeAudit } from '@/lib/server/audit'
import { findLocation } from '@/lib/server/db'
import {
  createGRV,
  deleteGRV,
  findGRV,
  getPurchaseReceiptItems,
  updateGRVStatus,
  type GRVRecordStatus,
} from '@/lib/server/queries-grv'
import type { SessionContext } from '@/lib/server/session'

type CreateGRVResult =
  | { success: true; id: string }
  | { success: false; error: string }

type GRVActionResult =
  | { success: true }
  | { success: false; error: string }

type ReceiptItemsResult =
  | { success: true; items: Awaited<ReturnType<typeof getPurchaseReceiptItems>> }
  | { success: false; error: string }

const STATUS_VALUES: GRVRecordStatus[] = ['pending', 'inspected', 'accepted', 'rejected']

function readString(formData: FormData, key: string) {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

function parseStatus(value: string): GRVRecordStatus {
  return STATUS_VALUES.includes(value as GRVRecordStatus) ? (value as GRVRecordStatus) : 'pending'
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

async function grvScopeError(ctx: SessionContext, id: string): Promise<string | null> {
  const grv = await findGRV(id)
  if (!grv) return 'GRV not found.'

  const location = await findLocation(grv.locationId)
  if (!location || !canAccessBranch(ctx, location.branchId)) {
    return 'This GRV belongs to another branch.'
  }
  if (can(ctx, 'scope.own_locations') && location.custodianUserId !== ctx.user.id) {
    return 'You can only manage GRVs for locations in your custody.'
  }
  return null
}

export async function createGRVAction(formData: FormData): Promise<CreateGRVResult> {
  const ctx = await authorizeAction('grv.manage', 'grv')
  if (!ctx) return { success: false, error: 'You do not have permission to create GRVs.' }

  try {
    const receiptReference = readString(formData, 'receiptReference')
    const legacyReceiptId = readString(formData, 'receiptId')
    const supplierName = readString(formData, 'supplierName')
    const receivedDate = readString(formData, 'receivedDate')
    const locationId = readString(formData, 'locationId')
    const inspectionNotes = readString(formData, 'inspectionNotes')
    const status = parseStatus(readString(formData, 'status'))

    if (receiptReference.length > 64) {
      return { success: false, error: 'Purchase receipt references cannot exceed 64 characters.' }
    }
    if (supplierName.length > 180) {
      return { success: false, error: 'Supplier names cannot exceed 180 characters.' }
    }

    const rawItems = formData.get('items')
    if (typeof rawItems !== 'string') {
      return { success: false, error: 'Add at least one item to the GRV.' }
    }

    let parsedItems: unknown
    try {
      parsedItems = JSON.parse(rawItems)
    } catch {
      return { success: false, error: 'The item list could not be read. Please try again.' }
    }

    if (!Array.isArray(parsedItems) || parsedItems.length === 0) {
      return { success: false, error: 'Add at least one item to the GRV.' }
    }

    const items = parsedItems.map((raw) => {
      const entry = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
      const serialNumbers = Array.isArray(entry.serialNumbers)
        ? entry.serialNumbers.map(String).map((value) => value.trim()).filter(Boolean)
        : typeof entry.serialNumbers === 'string'
          ? entry.serialNumbers.split(',').map((value) => value.trim()).filter(Boolean)
          : []
      const conditionNotes = typeof entry.conditionNotes === 'string' ? entry.conditionNotes.trim() : ''
      const newItemRaw =
        entry.newItem && typeof entry.newItem === 'object'
          ? (entry.newItem as Record<string, unknown>)
          : null
      const unitRaw = typeof entry.unitOfMeasurement === 'string' ? entry.unitOfMeasurement : entry.unit

      return {
        itemId: typeof entry.itemId === 'string' ? entry.itemId.trim() : '',
        itemName: typeof entry.itemName === 'string' ? entry.itemName.trim() : '',
        quantity: Number(entry.quantity),
        unitOfMeasurement: typeof unitRaw === 'string' ? unitRaw.trim() : '',
        serialNumbers,
        conditionNotes: conditionNotes || null,
        newItem: newItemRaw
          ? {
              category: typeof newItemRaw.category === 'string' ? newItemRaw.category.trim() : '',
              itemType: newItemRaw.itemType === 'fixed_asset' ? ('fixed_asset' as const) : ('consumable' as const),
              description:
                typeof newItemRaw.description === 'string' ? newItemRaw.description.trim() : '',
              hasSerialNumbers: Boolean(newItemRaw.hasSerialNumbers),
            }
          : null,
      }
    })

    if (!receivedDate || !locationId) {
      return { success: false, error: 'Received date and location are required.' }
    }

    const location = await findLocation(locationId)
    if (!location || location.status !== 'active') {
      return { success: false, error: 'Select an active receiving location.' }
    }
    if (!canAccessBranch(ctx, location.branchId)) {
      return { success: false, error: 'Choose a receiving location in your branch.' }
    }
    if (can(ctx, 'scope.own_locations') && location.custodianUserId !== ctx.user.id) {
      return { success: false, error: 'You can only receive goods into locations in your custody.' }
    }

    const requiresNewItem = items.some((item) => !item.itemId)
    if (requiresNewItem && !can(ctx, 'items.manage')) {
      return {
        success: false,
        error: 'Registering a new catalogue item requires the item management permission.',
      }
    }

    for (const item of items) {
      if (!item.itemId && !item.itemName) {
        return { success: false, error: 'Each line must have a catalogue item or a new item name.' }
      }
      if (!item.itemId && item.itemName.length > 180) {
        return { success: false, error: 'Item names cannot exceed 180 characters.' }
      }
      if (!item.itemId && item.newItem?.category && item.newItem.category.length > 80) {
        return { success: false, error: 'Item categories cannot exceed 80 characters.' }
      }
      if (!item.itemId && item.newItem?.description && item.newItem.description.length > 500) {
        return { success: false, error: 'Item descriptions cannot exceed 500 characters.' }
      }
      if (item.unitOfMeasurement.length > 40) {
        return { success: false, error: 'Units of measurement cannot exceed 40 characters.' }
      }
      if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
        return { success: false, error: 'Quantity must be a whole number greater than 0.' }
      }
    }

    const id = await createGRV({
      receiptId: legacyReceiptId || null,
      receiptReference: receiptReference || null,
      supplierName: supplierName || null,
      receivedDate,
      receivedBy: ctx.user.id,
      locationId,
      inspectionNotes: inspectionNotes || null,
      status,
      allowNewItems: can(ctx, 'items.manage'),
      items,
    })

    await writeAudit({
      userId: ctx.user.id,
      username: ctx.user.username,
      action: 'CREATE',
      entityType: 'grv',
      entityId: id,
      newValue: {
        receiptReference: receiptReference || null,
        supplierName: supplierName || null,
        receivedDate,
        locationId,
        status,
        itemCount: items.length,
        newItemCount: items.filter((item) => !item.itemId).length,
      },
    })

    revalidatePath('/grv')
    return { success: true, id }
  } catch (error) {
    console.error('createGRVAction:', error)
    return { success: false, error: errorMessage(error, 'Failed to create GRV.') }
  }
}

export async function completeGRVAction(id: string): Promise<GRVActionResult> {
  const ctx = await authorizeAction('grv.manage', 'grv')
  if (!ctx) return { success: false, error: 'Unauthorized' }

  try {
    const scopeError = await grvScopeError(ctx, id)
    if (scopeError) return { success: false, error: scopeError }

    const previousStatus = await updateGRVStatus(id, 'accepted', ctx.user.id)
    if (!previousStatus) return { success: false, error: 'GRV not found.' }

    if (previousStatus !== 'accepted') {
      await writeAudit({
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'STATUS_CHANGE',
        entityType: 'grv',
        entityId: id,
        oldValue: { status: previousStatus },
        newValue: { status: 'accepted' },
      })
    }

    revalidatePath('/grv')
    revalidatePath(`/grv/${id}`)
    return { success: true }
  } catch (error) {
    return { success: false, error: errorMessage(error, 'Failed to accept GRV.') }
  }
}

export async function cancelGRVAction(id: string): Promise<GRVActionResult> {
  const ctx = await authorizeAction('grv.manage', 'grv')
  if (!ctx) return { success: false, error: 'Unauthorized' }

  try {
    const scopeError = await grvScopeError(ctx, id)
    if (scopeError) return { success: false, error: scopeError }

    const previousStatus = await updateGRVStatus(id, 'rejected', ctx.user.id)
    if (!previousStatus) return { success: false, error: 'GRV not found.' }

    await writeAudit({
      userId: ctx.user.id,
      username: ctx.user.username,
      action: 'STATUS_CHANGE',
      entityType: 'grv',
      entityId: id,
      oldValue: { status: previousStatus },
      newValue: { status: 'rejected' },
    })

    revalidatePath('/grv')
    revalidatePath(`/grv/${id}`)
    return { success: true }
  } catch (error) {
    return { success: false, error: errorMessage(error, 'Failed to reject GRV.') }
  }
}

export async function deleteGRVAction(id: string) {
  const ctx = await authorizeAction('grv.manage', 'grv')
  if (!ctx) return { success: false as const, error: 'Unauthorized' }

  try {
    const scopeError = await grvScopeError(ctx, id)
    if (scopeError) return { success: false as const, error: scopeError }

    const previousStatus = await deleteGRV(id)
    await writeAudit({
      userId: ctx.user.id,
      username: ctx.user.username,
      action: 'UPDATE',
      entityType: 'grv',
      entityId: id,
      oldValue: { status: previousStatus },
      newValue: { deleted: true },
    })
  } catch (error) {
    return { success: false as const, error: errorMessage(error, 'Failed to delete GRV.') }
  }

  revalidatePath('/grv')
  redirect('/grv')
}

export async function getPurchaseReceiptItemsAction(receiptId: string): Promise<ReceiptItemsResult> {
  const ctx = await authorizeAction('grv.view', 'grv')
  if (!ctx) return { success: false, error: 'Unauthorized' }

  try {
    const items = await getPurchaseReceiptItems(receiptId)
    return { success: true, items }
  } catch (error) {
    return { success: false, error: errorMessage(error, 'Failed to load purchase receipt items.') }
  }
}
