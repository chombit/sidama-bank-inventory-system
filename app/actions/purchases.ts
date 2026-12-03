'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { getPool, insertRow, newId, now, transaction, updateRow } from '@/lib/server/db'
import { receiptNumberExists } from '@/lib/server/queries-purchases'
import { writeAudit } from '@/lib/server/audit'
import { authorizeAction } from '@/lib/server/access'
import type { ActionState } from '@/lib/types'

const VAT_RATE = 0.15 // 15% VAT

const lineItemSchema = z.object({
  itemId: z.string().min(1, 'Item is required'),
  quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1'),
  unitPrice: z.coerce.number().min(0, 'Unit price must be positive'),
})

const purchaseReceiptSchema = z.object({
  receiptNumber: z.string().trim().min(1, 'Receipt number is required').max(32),
  supplierId: z.string().min(1, 'Supplier is required'),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid date format'),
  paymentStatus: z.enum(['pending', 'partial', 'paid']).default('pending'),
  notes: z.string().trim().max(1000).optional().nullable(),
  lineItems: z.array(lineItemSchema).min(1, 'At least one item is required'),
})

function calculateVAT(amount: number): number {
  return Math.round(amount * VAT_RATE * 100) / 100
}

function calculateLineTotals(quantity: number, unitPrice: number) {
  const lineTotalBeforeVat = Math.round(quantity * unitPrice * 100) / 100
  const vatAmount = calculateVAT(lineTotalBeforeVat)
  const lineTotalWithVat = Math.round((lineTotalBeforeVat + vatAmount) * 100) / 100
  
  return { lineTotalBeforeVat, vatAmount, lineTotalWithVat }
}

export async function createPurchaseReceipt(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const ctx = await authorizeAction('purchases.manage', 'purchase_receipt')
  if (!ctx) return { status: 'error', message: 'You do not have permission to create purchase receipts.' }

  // Parse line items from form data
  const lineItemsJson = formData.get('lineItems')
  let lineItems: unknown[] = []
  
  if (typeof lineItemsJson === 'string') {
    try {
      lineItems = JSON.parse(lineItemsJson)
    } catch {
      return { status: 'error', message: 'Invalid line items format.' }
    }
  }

  const parsed = purchaseReceiptSchema.safeParse({
    receiptNumber: formData.get('receiptNumber'),
    supplierId: formData.get('supplierId'),
    purchaseDate: formData.get('purchaseDate'),
    paymentStatus: formData.get('paymentStatus') || 'pending',
    notes: formData.get('notes') || null,
    lineItems,
  })

  if (!parsed.success) {
    const errors = z.flattenError(parsed.error)
    return { 
      status: 'error', 
      message: errors.formErrors[0] || 'Validation failed',
      fieldErrors: errors.fieldErrors 
    }
  }

  const data = parsed.data

  // Check for duplicate receipt number
  if (await receiptNumberExists(data.receiptNumber)) {
    return { status: 'error', message: 'A purchase receipt with this number already exists.' }
  }

  // Calculate totals
  let totalBeforeVat = 0
  let totalVat = 0
  
  const processedLineItems = data.lineItems.map((item) => {
    const { lineTotalBeforeVat, vatAmount, lineTotalWithVat } = calculateLineTotals(
      item.quantity,
      item.unitPrice
    )
    
    totalBeforeVat += lineTotalBeforeVat
    totalVat += vatAmount
    
    return {
      ...item,
      lineTotalBeforeVat,
      vatAmount,
      lineTotalWithVat,
    }
  })

  const totalWithVat = Math.round((totalBeforeVat + totalVat) * 100) / 100

  // Insert receipt and line items in a transaction
  const receiptId = newId('pr')
  
  await transaction(async (tx) => {
    // Insert receipt
    await tx.query(
      `INSERT INTO purchase_receipts 
       (id, receipt_number, supplier_id, purchase_date, total_before_vat, vat_amount, 
        total_with_vat, payment_status, notes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        receiptId,
        data.receiptNumber,
        data.supplierId,
        data.purchaseDate,
        totalBeforeVat,
        totalVat,
        totalWithVat,
        data.paymentStatus,
        data.notes,
        ctx.user.id,
        now(),
        now(),
      ]
    )

    // Insert line items
    for (const item of processedLineItems) {
      await tx.query(
        `INSERT INTO purchase_receipt_items 
         (receipt_id, item_id, quantity, unit_price, line_total_before_vat, 
          vat_amount, line_total_with_vat, serial_numbers)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          receiptId,
          item.itemId,
          item.quantity,
          item.unitPrice,
          item.lineTotalBeforeVat,
          item.vatAmount,
          item.lineTotalWithVat,
          null, // Serial numbers handled later
        ]
      )
    }
  })

  await writeAudit({
    userId: ctx.user.id,
    username: ctx.user.username,
    action: 'CREATE',
    entityType: 'purchase_receipt',
    entityId: receiptId,
    newValue: {
      receiptNumber: data.receiptNumber,
      supplierId: data.supplierId,
      totalWithVat,
      itemCount: data.lineItems.length,
    },
  })

  revalidatePath('/purchases')
  return { status: 'success', message: 'Purchase receipt created successfully.' }
}

export async function updatePaymentStatus(
  receiptId: string,
  paymentStatus: 'pending' | 'partial' | 'paid',
): Promise<void> {
  const ctx = await authorizeAction('purchases.manage', 'purchase_receipt')
  if (!ctx) throw new Error('Permission denied')

  await updateRow('purchase_receipts', receiptId, { paymentStatus })

  await writeAudit({
    userId: ctx.user.id,
    username: ctx.user.username,
    action: 'UPDATE',
    entityType: 'purchase_receipt',
    entityId: receiptId,
    newValue: { paymentStatus },
  })

  revalidatePath('/purchases')
}
