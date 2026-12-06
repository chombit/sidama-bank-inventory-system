import 'server-only'
import type { AppNotification } from '@/lib/types'
import { now, sql, sqlOne } from './db'
import type { SessionContext } from './session'

const NOTIFICATION_COLS = (t = 'n') =>
  `${t}.id, ${t}.user_id AS \`userId\`, ${t}.type, ${t}.title, ${t}.body,
   ${t}.entity_type AS \`entityType\`, ${t}.entity_id AS \`entityId\`,
   ${t}.read_at AS \`readAt\`, ${t}.created_at AS \`createdAt\``

export function listNotifications(ctx: SessionContext, limit = 50) {
  return sql<AppNotification>(
    `SELECT ${NOTIFICATION_COLS()} FROM notifications n
     WHERE n.user_id = $1
     ORDER BY n.read_at IS NULL DESC, n.created_at DESC
     LIMIT $2`,
    [ctx.user.id, limit],
  )
}

export async function unreadNotificationCount(ctx: SessionContext) {
  const row = await sqlOne<{ count: number }>(
    `SELECT count(*)::int AS count FROM notifications WHERE user_id = $1 AND read_at IS NULL`,
    [ctx.user.id],
  )
  return row?.count ?? 0
}

export async function markNotificationRead(ctx: SessionContext, id: string) {
  await sql(`UPDATE notifications SET read_at = $1 WHERE id = $2 AND user_id = $3 AND read_at IS NULL`, [
    now(),
    id,
    ctx.user.id,
  ])
}

export async function markAllNotificationsRead(ctx: SessionContext) {
  await sql(`UPDATE notifications SET read_at = $1 WHERE user_id = $2 AND read_at IS NULL`, [now(), ctx.user.id])
}
