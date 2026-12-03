'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { insertRow, newId, now, updateRow } from '@/lib/server/db'
import { supplierNameExists } from '@/lib/server/queries-suppliers'
import { writeAudit } from '@/lib/server/audit'
import { authorizeAction } from '@/lib/server/access'
import type { ActionState, RecordStatus } from '@/lib/types'

const supplierSchema = z.object({
  name: z.string().trim().min(1, 'Supplier name is required').max(180),
  tinNumber: z.string().trim().max(20).optional().nullable(),
  contactPerson: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(20).optional().nullable(),
  email: z.string().trim().email('Invalid email format').max(120).optional().or(z.literal('')).nullable(),
  address: z.string().trim().max(500).optional().nullable(),
  status: z.enum(['active', 'inactive']).default('active'),
})

export async function createSupplier(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('suppliers.manage', 'supplier')
  if (!ctx) return { status: 'error', message: 'You do not have permission to create suppliers.' }

  const parsed = supplierSchema.safeParse({
    name: formData.get('name'),
    tinNumber: formData.get('tinNumber') || null,
    contactPerson: formData.get('contactPerson') || null,
    phone: formData.get('phone') || null,
    email: formData.get('email') || null,
    address: formData.get('address') || null,
    status: formData.get('status') || 'active',
  })

  if (!parsed.success) {
    return { status: 'error', fieldErrors: z.flattenError(parsed.error).fieldErrors }
  }

  const data = parsed.data

  // Check for duplicate name
  if (await supplierNameExists(data.name)) {
    return { status: 'error', message: 'A supplier with this name already exists.' }
  }

  const id = newId('sup')
  await insertRow('suppliers', {
    id,
    name: data.name,
    tinNumber: data.tinNumber,
    contactPerson: data.contactPerson,
    phone: data.phone,
    email: data.email,
    address: data.address,
    status: data.status,
    createdAt: now(),
    updatedAt: now(),
  })

  await writeAudit({
    userId: ctx.user.id,
    username: ctx.user.username,
    action: 'CREATE',
    entityType: 'supplier',
    entityId: id,
    newValue: { name: data.name, tinNumber: data.tinNumber, status: data.status },
  })

  revalidatePath('/suppliers')
  return { status: 'success', message: 'Supplier created successfully.' }
}

export async function updateSupplier(
  id: string,
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const ctx = await authorizeAction('suppliers.manage', 'supplier')
  if (!ctx) return { status: 'error', message: 'You do not have permission to update suppliers.' }

  const parsed = supplierSchema.safeParse({
    name: formData.get('name'),
    tinNumber: formData.get('tinNumber') || null,
    contactPerson: formData.get('contactPerson') || null,
    phone: formData.get('phone') || null,
    email: formData.get('email') || null,
    address: formData.get('address') || null,
    status: formData.get('status') || 'active',
  })

  if (!parsed.success) {
    return { status: 'error', fieldErrors: z.flattenError(parsed.error).fieldErrors }
  }

  const data = parsed.data

  // Check for duplicate name (excluding current supplier)
  if (await supplierNameExists(data.name, id)) {
    return { status: 'error', message: 'A supplier with this name already exists.' }
  }

  await updateRow('suppliers', id, {
    name: data.name,
    tinNumber: data.tinNumber,
    contactPerson: data.contactPerson,
    phone: data.phone,
    email: data.email,
    address: data.address,
    status: data.status,
  })

  await writeAudit({
    userId: ctx.user.id,
    username: ctx.user.username,
    action: 'UPDATE',
    entityType: 'supplier',
    entityId: id,
    newValue: { name: data.name, tinNumber: data.tinNumber, status: data.status },
  })

  revalidatePath('/suppliers')
  return { status: 'success', message: 'Supplier updated successfully.' }
}

export async function toggleSupplierStatus(id: string, currentStatus: RecordStatus): Promise<void> {
  const ctx = await authorizeAction('suppliers.manage', 'supplier')
  if (!ctx) throw new Error('Permission denied')

  const newStatus: RecordStatus = currentStatus === 'active' ? 'inactive' : 'active'

  await updateRow('suppliers', id, { status: newStatus })

  await writeAudit({
    userId: ctx.user.id,
    username: ctx.user.username,
    action: 'STATUS_CHANGE',
    entityType: 'supplier',
    entityId: id,
    newValue: { status: newStatus },
  })

  revalidatePath('/suppliers')
}
