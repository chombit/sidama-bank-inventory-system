import type { Metadata } from 'next'
import Link from 'next/link'
import { AlertTriangle, Boxes, ClipboardCheck, ListChecks, MapPin, PackageSearch, Truck, Users } from 'lucide-react'
import { PageHeader } from '@/components/data/page-header'
import { DataCard } from '@/components/data/data-card'
import { StockLevelBadge } from '@/components/data/stock-level-badge'
import { Pill } from '@/components/data/status-badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can, requirePermission } from '@/lib/server/access'
import {
  listItems,
  listLocations,
  listStock,
  listUsers,
  pendingFulfillmentCount,
  pendingReviewCount,
  recentAuditLogs,
} from '@/lib/server/queries'
import { formatNumber, formatRelative } from '@/lib/format'
import { listAssets, pendingAssetAcknowledgementCount } from '@/lib/server/queries-assets'
import { myTasks } from '@/lib/server/queries-reports'

export const metadata: Metadata = { title: 'Dashboard' }

export default async function DashboardPage() {
  const ctx = await requirePermission('dashboard.view', 'dashboard')
  const showStock = can(ctx, 'stock.view')
  const [stock, locations, allItems, users, recent, pendingRequests, pendingFulfillments, tasks, assets, myPendingAssets] =
    await Promise.all([
      showStock ? listStock(ctx) : [],
      can(ctx, 'locations.view') ? listLocations(ctx) : [],
      can(ctx, 'items.view') ? listItems(ctx) : [],
      can(ctx, 'users.view') ? listUsers(ctx) : [],
      can(ctx, 'audit.view') ? recentAuditLogs(6) : [],
      can(ctx, 'requests.approve') ? pendingReviewCount(ctx) : Promise.resolve(0),
      can(ctx, 'requests.fulfill') ? pendingFulfillmentCount(ctx) : Promise.resolve(0),
      myTasks(ctx),
      can(ctx, 'assets.view') ? listAssets(ctx) : [],
      pendingAssetAcknowledgementCount(ctx.user.id),
    ])
  const alerts = stock.filter((s) => s.level === 'out' || s.level === 'low' || s.level === 'reorder')
  const items = allItems.filter((i) => i.status === 'active')

  const stats = [
    {
      label: 'Pending actions for me',
      value: tasks.length,
      icon: ListChecks,
      href: '/reports/my-tasks',
      alert: tasks.length > 0,
    },
    can(ctx, 'requests.approve') && {
      label: 'Requests awaiting my review',
      value: pendingRequests,
      icon: ClipboardCheck,
      href: '/requests?view=review',
      alert: pendingRequests > 0,
    },
    can(ctx, 'requests.fulfill') && {
      label: 'Approved requests awaiting issue',
      value: pendingFulfillments,
      icon: Truck,
      href: '/requests?view=fulfillment',
      alert: pendingFulfillments > 0,
    },
    {
      label: 'Assets awaiting my acknowledgement',
      value: myPendingAssets,
      icon: PackageSearch,
      href: '/assets/my',
      alert: myPendingAssets > 0,
    },
    showStock && {
      label: 'Stock alerts',
      value: alerts.length,
      icon: AlertTriangle,
      href: '/stock?level=reorder',
      alert: alerts.length > 0,
    },
    can(ctx, 'items.view') && { label: 'Active catalogue items', value: items.length, icon: PackageSearch, href: '/items' },
    can(ctx, 'locations.view') && {
      label: 'Storage locations',
      value: locations.filter((l) => l.status === 'active').length,
      icon: MapPin,
      href: '/locations',
    },
    showStock && { label: 'Stock lines', value: stock.length, icon: Boxes, href: '/stock' },
    can(ctx, 'assets.view') && {
      label: 'Active fixed assets',
      value: assets.filter((asset) => asset.status !== 'disposed').length,
      icon: PackageSearch,
      href: '/assets',
    },
    can(ctx, 'users.view') && {
      label: 'Locked accounts',
      value: users.filter((u) => u.status === 'locked').length,
      icon: Users,
      href: '/users?status=locked',
    },
  ].filter(Boolean) as { label: string; value: number; icon: typeof Boxes; href: string; alert?: boolean }[]

  const firstName = ctx.user.fullName.split(' ')[0]

  return (
    <>
      <PageHeader
        title={`Welcome, ${firstName}`}
        description={`Signed in as ${ctx.roleName}. Here is the current state of the inventory you are responsible for.`}
      />

      {stats.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {stats.slice(0, 4).map((s) => (
            <li key={s.label}>
              <Link
                href={s.href}
                className="flex items-center gap-4 rounded-xl border bg-card p-4 transition-colors hover:border-brand/40 hover:bg-brand-light/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span
                  className={
                    s.alert
                      ? 'flex size-10 items-center justify-center rounded-lg bg-deep-light text-deep'
                      : 'flex size-10 items-center justify-center rounded-lg bg-brand-light text-brand'
                  }
                >
                  <s.icon className="size-5" aria-hidden="true" />
                </span>
                <div className="flex flex-col">
                  <span className="text-2xl font-semibold tabular-nums">{formatNumber(s.value)}</span>
                  <span className="text-sm text-muted-foreground">{s.label}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {tasks.length > 0 && (
        <section aria-labelledby="tasks-heading">
          <DataCard>
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h2 id="tasks-heading" className="font-medium">
                Waiting on you
              </h2>
              <Link href="/reports/my-tasks" className="text-sm font-medium text-brand hover:underline">
                All {tasks.length} tasks
              </Link>
            </div>
            <ul className="divide-y">
              {tasks.slice(0, 6).map((task) => (
                <li key={task.id}>
                  <Link
                    href={task.href}
                    className="flex items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-accent/40"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate text-sm font-medium">{task.description}</span>
                      <span className="text-xs text-muted-foreground">
                        {task.category} · <span className="font-mono">{task.reference}</span>
                      </span>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {task.ageDays === 0 ? 'Today' : `${task.ageDays} day${task.ageDays === 1 ? '' : 's'}`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </DataCard>
        </section>
      )}

      <div className="grid gap-6 xl:grid-cols-5">
        {showStock && (
          <section className="xl:col-span-3" aria-labelledby="alerts-heading">
            <DataCard>
              <div className="flex items-center justify-between border-b px-4 py-3">
                <h2 id="alerts-heading" className="font-medium">
                  Items needing attention
                </h2>
                <Link href="/stock" className="text-sm font-medium text-brand hover:underline">
                  All balances
                </Link>
              </div>
              {alerts.length === 0 ? (
                <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                  All stock is above reorder point.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">Item</TableHead>
                      <TableHead>Location</TableHead>
                      <TableHead className="text-right">Available</TableHead>
                      <TableHead className="pr-4">Level</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {alerts.slice(0, 8).map((s) => (
                      <TableRow key={s.id}>
                        <TableCell className="pl-4">
                          <div className="flex flex-col">
                            <span className="font-medium">{s.itemName}</span>
                            <span className="font-mono text-xs text-muted-foreground">{s.itemCode}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{s.locationName}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {formatNumber(s.available)} <span className="text-xs text-muted-foreground">{s.unit}</span>
                        </TableCell>
                        <TableCell className="pr-4">
                          <StockLevelBadge level={s.level} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </DataCard>
          </section>
        )}

        {recent.length > 0 && (
          <section className={showStock ? 'xl:col-span-2' : 'xl:col-span-5'} aria-labelledby="activity-heading">
            <DataCard>
              <div className="flex items-center justify-between border-b px-4 py-3">
                <h2 id="activity-heading" className="font-medium">
                  Recent activity
                </h2>
                <Link href="/audit" className="text-sm font-medium text-brand hover:underline">
                  Audit trail
                </Link>
              </div>
              <ol className="divide-y">
                {recent.map((l) => (
                  <li key={l.id} className="flex items-start justify-between gap-3 px-4 py-3">
                    <div className="flex min-w-0 flex-col gap-1">
                      <Pill tone="neutral" className="w-fit font-mono">
                        {l.action}
                      </Pill>
                      <span className="truncate text-sm">
                        <span className="font-mono text-xs">{l.username ?? 'system'}</span>
                        <span className="text-muted-foreground"> · {l.entityType}</span>
                      </span>
                    </div>
                    <time dateTime={l.timestamp} className="shrink-0 text-xs text-muted-foreground">
                      {formatRelative(l.timestamp)}
                    </time>
                  </li>
                ))}
              </ol>
            </DataCard>
          </section>
        )}
      </div>
    </>
  )
}
