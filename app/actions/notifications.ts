'use server'

import { revalidatePath } from 'next/cache'
import type { ActionState } from '@/lib/types'
import { authorizeAction } from '@/lib/server/access'
import { markAllNotificationsRead, markNotificationRead } from '@/lib/server/queries-notifications'
import { UNAUTHORIZED, formObject } from '@/lib/server/action-utils'

export async function markNotificationReadAction(formData: FormData): Promise<void> {
  const ctx = await authorizeAction('notifications.view', 'notification')
  if (!ctx) return
  const id = formObject(formData).id
  if (typeof id !== 'string' || !id) return
  await markNotificationRead(ctx, id)
  revalidatePath('/notifications')
  revalidatePath('/')
}

export async function markAllNotificationsReadAction(_prev: ActionState, _formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('notifications.view', 'notification')
  if (!ctx) return UNAUTHORIZED
  await markAllNotificationsRead(ctx)
  revalidatePath('/notifications')
  revalidatePath('/')
  return { status: 'success', message: 'All notifications marked as read' }
}
