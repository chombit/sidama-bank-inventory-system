'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState, ItemType, RoleId, UserStatus } from '@/lib/types'
import { exists, findBranch, findDepartment, findItem, findUser, insertRow, newId, updateRow } from '@/lib/server/db'
import { writeAudit } from '@/lib/server/audit'
import { authorizeAction } from '@/lib/server/access'
import { hashPassword } from '@/lib/server/password'
import { revokeUserSessions } from '@/lib/server/session'
import { createRoleChangeRequestAction } from '@/app/actions/role-governance'
import { findActiveRole, countActiveSystemAdmins, countOtherActiveSystemAdmins } from '@/lib/server/roles'
import {
  UNAUTHORIZED,
  diff,
  fieldError,
  formObject,
  idSchema,
  statusSchema,
  validationError,
} from '@/lib/server/action-utils'

const passwordRule = z
  .string()
  .min(10, 'At least 10 characters')
  .regex(/[A-Z]/, 'Include an uppercase letter')
  .regex(/[a-z]/, 'Include a lowercase letter')
  .regex(/[0-9]/, 'Include a digit')

const userSchema = z.object({
  id: idSchema,
  fullName: z.string().trim().min(3, 'Full name is required').max(100),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._]{3,32}$/, 'Use 3–32 lowercase letters, digits, dots or underscores'),
  email: z.email('Enter a valid email').trim().toLowerCase(),
  roleId: z.string().min(1).max(64),
  branchId: z.string().min(1, 'Select a branch'),
  departmentId: z.string().optional().transform((v) => v || null),
  status: z.enum(['active', 'inactive']),
  password: z.string().optional(),
})

export async function saveUser(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('users.manage', 'user')
  if (!ctx) return UNAUTHORIZED
  const parsed = userSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const { id, password, ...data } = parsed.data

  if (!(await findBranch(data.branchId))) return fieldError('branchId', 'Select a valid branch')
  if (data.departmentId) {
    const dept = await findDepartment(data.departmentId)
    if (!dept || dept.branchId !== data.branchId) return fieldError('departmentId', 'Department must be in the selected branch')
  }
  if (await exists('users', 'username = $1', [data.username], id)) {
    return fieldError('username', 'Username is already taken')
  }
  if (await exists('users', 'email = $1', [data.email], id)) {
    return fieldError('email', 'Email is already registered')
  }
  if (!id || password) {
    const pw = passwordRule.safeParse(password ?? '')
    if (!pw.success) return fieldError('password', pw.error.issues[0].message)
  }

  const actor = { userId: ctx.user.id, username: ctx.user.username }
  if (id) {
    const user = await findUser(id)
    if (!user) return { status: 'error', message: 'User not found.' }
    if (user.roleId === 'system_admin' && data.status !== 'active') {
      if (await countOtherActiveSystemAdmins(user.id) === 0) {
        return { status: 'error', message: 'The last active System Administrator cannot be deactivated.' }
      }
    }
    if (user.id === ctx.user.id && (data.roleId !== user.roleId || data.status !== 'active')) {
      return { status: 'error', message: 'You cannot change your own role or deactivate your own account.' }
    }
    if (data.roleId !== user.roleId) {
      const role = await findActiveRole(data.roleId)
      if (!role) return fieldError('roleId', 'Select an active role.')
      if (user.roleId === 'system_admin') {
        if (await countOtherActiveSystemAdmins(user.id) === 0) {
          return { status: 'error', message: 'The last active System Administrator cannot be reassigned.' }
        }
      }
    }
    const nextStatus: UserStatus = user.status === 'locked' && data.status === 'active' ? 'locked' : data.status
    const profileData = { ...data, roleId: user.roleId, status: nextStatus }
    const { oldValue, newValue, changed } = diff(user, profileData)
    if (changed || password) {
      await updateRow('users', id, {
        ...newValue,
        ...(password ? { passwordHash: await hashPassword(password) } : {}),
      })
      if ('status' in newValue || password) await revokeUserSessions(user.id)
      await writeAudit({
        ...actor,
        action: 'UPDATE',
        entityType: 'user',
        entityId: id,
        oldValue,
        newValue: password ? { ...newValue, password: 'reset' } : newValue,
      })
    }
    if (data.roleId !== user.roleId) {
      return createRoleChangeRequestAction('user_role_assign', { userId: id, roleId: data.roleId }, 'Role replacement submitted through the user profile.')
    }
  } else {
    const role = await findActiveRole(data.roleId)
    if (!role) return fieldError('roleId', 'Select an active role.')
    if (data.roleId === 'system_admin') {
      return { status: 'error', message: 'New System Administrators cannot be created directly. Use the secure initial-setup bootstrap or an approved role replacement.' }
    }
    const user = { id: newId('us'), ...data, passwordHash: await hashPassword(password!) }
    await insertRow('users', user)
    const { passwordHash: _passwordHash, ...auditUser } = user
    await writeAudit({ ...actor, action: 'CREATE', entityType: 'user', entityId: user.id, newValue: auditUser })
  }
  revalidatePath('/users')
  return { status: 'success', message: id ? 'User updated' : 'User created' }
}

export async function unlockUser(userId: string): Promise<ActionState> {
  const ctx = await authorizeAction('users.unlock', 'user')
  if (!ctx) return UNAUTHORIZED
  const user = await findUser(userId)
  if (!user || user.status !== 'locked') return { status: 'error', message: 'Account is not locked.' }
  await updateRow('users', user.id, { status: 'active', failedLoginAttempts: 0, lockedUntil: null })
  await writeAudit({
    userId: ctx.user.id,
    username: ctx.user.username,
    action: 'ACCOUNT_UNLOCKED',
    entityType: 'user',
    entityId: user.id,
    oldValue: { status: 'locked' },
    newValue: { status: 'active' },
  })
  revalidatePath('/users')
  return { status: 'success', message: `${user.fullName} unlocked` }
}

const quantity = z.coerce.number().int('Whole numbers only').min(0, 'Cannot be negative').max(1_000_000)

const itemSchema = z
  .object({
    id: idSchema,
    itemCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{3,20}$/, 'Use 3–20 letters, digits or hyphens'),
    name: z.string().trim().min(2, 'Name is required').max(120),
    description: z.string().trim().max(500).default(''),
    category: z.string().trim().min(2, 'Category is required').max(60),
    unitOfMeasurement: z.string().trim().min(1, 'Unit is required').max(20),
    itemType: z.enum(['consumable', 'fixed_asset'] satisfies ItemType[]),
    unitCost: z.coerce.number().min(0, 'Cannot be negative').max(1_000_000, 'Enter a realistic unit cost'),
    minimumStockLevel: quantity,
    reorderPoint: quantity,
    maximumStockLevel: quantity,
    status: statusSchema,
  })
  .superRefine((v, c) => {
    if (v.reorderPoint < v.minimumStockLevel) {
      c.addIssue({ code: 'custom', path: ['reorderPoint'], message: 'Must be at least the minimum level' })
    }
    if (v.maximumStockLevel > 0 && v.maximumStockLevel < v.reorderPoint) {
      c.addIssue({ code: 'custom', path: ['maximumStockLevel'], message: 'Must be at least the reorder point' })
    }
  })

export async function saveItem(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('items.manage', 'item')
  if (!ctx) return UNAUTHORIZED
  const parsed = itemSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const { id, ...data } = parsed.data

  if (await exists('items', 'item_code = $1', [data.itemCode], id)) {
    return fieldError('itemCode', 'Item code already exists')
  }

  const actor = { userId: ctx.user.id, username: ctx.user.username }
  if (id) {
    const item = await findItem(id)
    if (!item) return { status: 'error', message: 'Item not found.' }
    const { oldValue, newValue, changed } = diff(item, data)
    if (changed) {
      await updateRow('items', id, newValue)
      await writeAudit({ ...actor, action: 'UPDATE', entityType: 'item', entityId: id, oldValue, newValue })
    }
  } else {
    const item = { id: newId('it'), ...data }
    await insertRow('items', item)
    await writeAudit({ ...actor, action: 'CREATE', entityType: 'item', entityId: item.id, newValue: item })
  }
  revalidatePath('/items')
  return { status: 'success', message: id ? 'Item updated' : 'Item created' }
}
