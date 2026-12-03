'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState, LocationType } from '@/lib/types'
import {
  exists,
  findBranch,
  findDepartment,
  findLocation,
  findUser,
  insertRow,
  newId,
  sqlOne,
  updateRow,
} from '@/lib/server/db'
import { writeAudit } from '@/lib/server/audit'
import { authorizeAction, canAccessBranch } from '@/lib/server/access'
import {
  UNAUTHORIZED,
  diff,
  fieldError,
  formObject,
  idSchema,
  statusSchema,
  validationError,
} from '@/lib/server/action-utils'

const branchSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(2, 'Name is required').max(80),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{2,12}$/, 'Use 2–12 letters, digits or hyphens'),
  status: statusSchema,
})

export async function saveBranch(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('branches.manage', 'branch')
  if (!ctx) return UNAUTHORIZED
  const parsed = branchSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const { id, ...data } = parsed.data

  if (await exists('branches', 'code = $1', [data.code], id)) {
    return fieldError('code', 'This branch code is already in use')
  }

  const actor = { userId: ctx.user.id, username: ctx.user.username }
  if (id) {
    const branch = await findBranch(id)
    if (!branch) return { status: 'error', message: 'Branch not found.' }
    const { oldValue, newValue, changed } = diff(branch, data)
    if (changed) {
      await updateRow('branches', id, newValue)
      await writeAudit({
        ...actor,
        action: Object.keys(newValue).length === 1 && 'status' in newValue ? 'STATUS_CHANGE' : 'UPDATE',
        entityType: 'branch',
        entityId: id,
        oldValue,
        newValue,
      })
    }
  } else {
    const branch = { id: newId('br'), ...data }
    await insertRow('branches', branch)
    await writeAudit({ ...actor, action: 'CREATE', entityType: 'branch', entityId: branch.id, newValue: branch })
  }
  revalidatePath('/branches')
  return { status: 'success', message: id ? 'Branch updated' : 'Branch created' }
}

const departmentSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(2, 'Name is required').max(80),
  branchId: z.string().min(1, 'Select a branch'),
  status: statusSchema,
})

export async function saveDepartment(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('departments.manage', 'department')
  if (!ctx) return UNAUTHORIZED
  const parsed = departmentSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const { id, ...data } = parsed.data

  if (!(await findBranch(data.branchId)) || !canAccessBranch(ctx, data.branchId)) {
    return fieldError('branchId', 'You cannot manage departments in this branch')
  }
  if (await exists('departments', 'branch_id = $1 AND lower(name) = lower($2)', [data.branchId, data.name], id)) {
    return fieldError('name', 'This branch already has a department with that name')
  }

  const actor = { userId: ctx.user.id, username: ctx.user.username }
  if (id) {
    const dept = await findDepartment(id)
    if (!dept || !canAccessBranch(ctx, dept.branchId)) return { status: 'error', message: 'Department not found.' }
    const { oldValue, newValue, changed } = diff(dept, data)
    if (changed) {
      await updateRow('departments', id, newValue)
      await writeAudit({ ...actor, action: 'UPDATE', entityType: 'department', entityId: id, oldValue, newValue })
    }
  } else {
    const dept = { id: newId('dp'), ...data }
    await insertRow('departments', dept)
    await writeAudit({ ...actor, action: 'CREATE', entityType: 'department', entityId: dept.id, newValue: dept })
  }
  revalidatePath('/departments')
  return { status: 'success', message: id ? 'Department updated' : 'Department created' }
}

const locationSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(2, 'Name is required').max(80),
  type: z.enum(['warehouse', 'store', 'storage_location'] satisfies LocationType[]),
  branchId: z.string().min(1, 'Select a branch'),
  custodianUserId: z.string().optional().transform((v) => v || null),
  status: statusSchema,
})

export async function saveLocation(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('locations.manage', 'location')
  if (!ctx) return UNAUTHORIZED
  const parsed = locationSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const { id, ...data } = parsed.data

  if (!(await findBranch(data.branchId)) || !canAccessBranch(ctx, data.branchId)) {
    return fieldError('branchId', 'You cannot manage locations in this branch')
  }
  if (data.custodianUserId) {
    const custodian = await findUser(data.custodianUserId)
    if (!custodian || custodian.status !== 'active') return fieldError('custodianUserId', 'Custodian must be an active user')
    if (custodian.branchId !== data.branchId) {
      return fieldError('custodianUserId', 'Custodian must belong to the same branch')
    }
  }

  const actor = { userId: ctx.user.id, username: ctx.user.username }
  if (id) {
    const loc = await findLocation(id)
    if (!loc || !canAccessBranch(ctx, loc.branchId)) return { status: 'error', message: 'Location not found.' }
    if (loc.branchId !== data.branchId) {
      const held = await sqlOne<{ id: string }>(
        `SELECT id FROM stock_balances WHERE location_id = $1 AND on_hand_quantity > 0 LIMIT 1`,
        [id],
      )
      if (held) return fieldError('branchId', 'Cannot move a location that still holds stock')
    }
    const { oldValue, newValue, changed } = diff(loc, data)
    if (changed) {
      await updateRow('locations', id, newValue)
      await writeAudit({ ...actor, action: 'UPDATE', entityType: 'location', entityId: id, oldValue, newValue })
    }
  } else {
    const loc = { id: newId('lc'), ...data }
    await insertRow('locations', loc)
    await writeAudit({ ...actor, action: 'CREATE', entityType: 'location', entityId: loc.id, newValue: loc })
  }
  revalidatePath('/locations')
  return { status: 'success', message: id ? 'Location updated' : 'Location created' }
}
