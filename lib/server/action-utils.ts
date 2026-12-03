import 'server-only'
import { z } from 'zod'
import type { ActionState } from '@/lib/types'

export const UNAUTHORIZED: ActionState = {
  status: 'error',
  message: 'You do not have permission to perform this action.',
}

export function validationError(error: z.ZodError): ActionState {
  return {
    status: 'error',
    message: 'Please correct the highlighted fields.',
    fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[]>,
  }
}

export function fieldError(field: string, message: string): ActionState {
  return { status: 'error', message: 'Please correct the highlighted fields.', fieldErrors: { [field]: [message] } }
}

export const formObject = (formData: FormData) =>
  Object.fromEntries([...formData.entries()].filter(([k]) => !k.startsWith('$ACTION')))

export const statusSchema = z.enum(['active', 'inactive'])
export const idSchema = z.string().max(64).optional().or(z.literal(''))

/** Returns only the keys whose values differ, for compact audit old/new values. */
export function diff<T extends object>(before: T, after: Partial<T>) {
  const oldValue: Record<string, unknown> = {}
  const newValue: Record<string, unknown> = {}
  for (const key of Object.keys(after) as (keyof T)[]) {
    if (key === 'updatedAt') continue
    if (before[key] !== after[key]) {
      oldValue[key as string] = before[key]
      newValue[key as string] = after[key]
    }
  }
  return { oldValue, newValue, changed: Object.keys(newValue).length > 0 }
}
