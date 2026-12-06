import type { Metadata } from 'next'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { Pill } from '@/components/data/status-badge'
import { MarkAllReadButton } from '@/components/forms/mark-all-read-button'
import { markNotificationReadAction } from '@/app/actions/notifications'
import { requirePermission } from '@/lib/server/access'
import { listNotifications, unreadNotificationCount } from '@/lib/server/queries-notifications'
import { formatRelative } from '@/lib/format'

export const metadata: Metadata = { title: 'Notifications' }

export default async function NotificationsPage() {
  const ctx = await requirePermission('notifications.view', 'notifications')
  const [notifications, unread] = await Promise.all([listNotifications(ctx, 100), unreadNotificationCount(ctx)])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Notifications"
        description="Low-stock alerts, outstanding balances and items received for unlisted requests."
        actions={
          <div className="flex items-center gap-2">
            {unread > 0 && <Pill tone="warning">{unread} unread</Pill>}
            {unread > 0 && <MarkAllReadButton />}
          </div>
        }
      />

      <DataCard>
        {notifications.length === 0 ? (
          <EmptyState
            title="No notifications"
            description="Alerts appear here when stock reaches its minimum or a balance can be supplied."
          />
        ) : (
          <ul className="divide-y">
            {notifications.map((notification) => (
              <li
                key={notification.id}
                className={notification.readAt ? 'flex gap-4 px-4 py-4' : 'flex gap-4 bg-muted/30 px-4 py-4'}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{notification.title}</p>
                    {!notification.readAt && <Pill tone="info">New</Pill>}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{notification.body}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{formatRelative(notification.createdAt)}</p>
                </div>
                {!notification.readAt && (
                  <form action={markNotificationReadAction}>
                    <input type="hidden" name="id" value={notification.id} />
                    <Button type="submit" variant="ghost" size="icon-sm" aria-label="Mark as read">
                      <Check aria-hidden="true" />
                    </Button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
      </DataCard>
    </div>
  )
}
