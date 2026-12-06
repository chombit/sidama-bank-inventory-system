import type { Metadata } from 'next'
import Link from 'next/link'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { Pill } from '@/components/data/status-badge'
import { RequestStatusBadge } from '@/components/data/request-status-badge'
import { RequestDetail } from '@/components/data/request-detail'
import { RequestForm } from '@/components/forms/request-form'
import { buttonVariants } from '@/components/ui/button'
import { can, requirePermission } from '@/lib/server/access'
import {
  departmentOptions,
  issuableStock,
  listItemRequests,
  requestableItems,
  requestApprovals,
  requestFulfillments,
  scopedLocations,
  stockTransactionsForRequest,
  type RequestView,
} from '@/lib/server/queries'
import { matchesQuery, paginate, param, type SearchParams } from '@/lib/list-params'
import { canApproveAtLevel } from '@/lib/approvals'
import { listUnlistedTargets } from '@/lib/server/queries-grv'
import { formatCurrency, formatDateTime, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { REQUEST_STATUS_LABELS, REQUEST_URGENCY_LABELS, type ItemRequest } from '@/lib/types'

export const metadata: Metadata = { title: 'Item requests' }

export default async function RequestsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('requests.view', 'requests')
  const sp = await searchParams
  const q = param(sp, 'q')
  const status = param(sp, 'status')
  const urgency = param(sp, 'urgency')
  const canCreate = can(ctx, 'requests.create')
  const canApprove = can(ctx, 'requests.approve')
  const canFulfill = can(ctx, 'requests.fulfill')
  const canReceiveUnlisted = can(ctx, 'grv.manage')
  const canSeeAll = can(ctx, 'scope.all_branches') || can(ctx, 'scope.own_locations') || canApprove || canFulfill

  const requestedView = param(sp, 'view')
  const view: RequestView =
    requestedView === 'review' && canApprove
      ? 'review'
      : requestedView === 'fulfillment' && canFulfill
        ? 'fulfillment'
        : requestedView === 'all' && canSeeAll
          ? 'all'
          : 'mine'

  const [rows, items, locations, departments] = await Promise.all([
    listItemRequests(ctx, view),
    canCreate ? requestableItems(ctx) : Promise.resolve([]),
    canCreate || canReceiveUnlisted ? scopedLocations(ctx) : Promise.resolve([]),
    canCreate ? departmentOptions(ctx) : Promise.resolve([]),
  ])

  const filtered = rows.filter(
    (r) =>
      matchesQuery(
        q,
        r.reference,
        r.requesterName,
        r.justification,
        ...r.lines.flatMap((line) => [line.itemName, line.itemCode, line.description]),
      ) &&
      (!status || r.status === status) &&
      (!urgency || r.urgency === urgency),
  )
  const { rows: visible, ...pager } = paginate(filtered, param(sp, 'page'))
  const details = await Promise.all(
    visible.map(async (request) => ({
      approvals: await requestApprovals(request.id),
      fulfillments: await requestFulfillments(request.id),
      stockTransactions: await stockTransactionsForRequest(request.id),
      issuableStock: canFulfill ? await issuableStock(ctx, request) : [],
      unlistedTargets: canReceiveUnlisted ? await listUnlistedTargets(request.id) : [],
    })),
  )

  const hrefFor = (nextView: RequestView) => {
    const next = new URLSearchParams()
    if (q) next.set('q', q)
    if (status) next.set('status', status)
    if (urgency) next.set('urgency', urgency)
    if (nextView !== 'mine') next.set('view', nextView)
    const query = next.toString()
    return `/requests${query ? `?${query}` : ''}`
  }

  const tabs: { value: RequestView; label: string }[] = [
    { value: 'mine', label: 'My requests' },
    ...(canApprove ? [{ value: 'review' as const, label: 'For my review' }] : []),
    ...(canFulfill ? [{ value: 'fulfillment' as const, label: 'For fulfillment' }] : []),
    ...(canSeeAll ? [{ value: 'all' as const, label: 'All visible requests' }] : []),
  ]

  const approvableLevel = (request: ItemRequest): 1 | 2 | null => {
    if (!canApprove || request.requesterId === ctx.user.id) return null
    const level = request.status === 'pending_first' ? 1 : request.status === 'pending_second' ? 2 : null
    return level && canApproveAtLevel(ctx.user.roleId, level) ? level : null
  }

  return (
    <>
      <PageHeader
        title="Item requests"
        description="Controlled requisitions with maker-checker review, Facility Management clearance and auditable stock issue."
        actions={
          canCreate && (
            <RequestForm
              items={items}
              locations={locations}
              departments={departments.map((d) => ({ id: d.id, name: d.name }))}
              defaultDepartmentId={ctx.user.departmentId}
              today={new Date().toISOString().slice(0, 10)}
            />
          )
        }
      />

      <nav aria-label="Request views" className="flex flex-wrap gap-1 border-b pb-px">
        {tabs.map((tab) => (
          <Link
            key={tab.value}
            href={hrefFor(tab.value)}
            className={cn(
              buttonVariants({ variant: 'ghost', size: 'sm' }),
              '-mb-px rounded-b-none border-b-2',
              view === tab.value
                ? 'border-brand text-brand'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {tab.label}
          </Link>
        ))}
      </nav>

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search reference, item or requester"
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: Object.entries(REQUEST_STATUS_LABELS).map(([value, label]) => ({ value, label })),
            },
            {
              key: 'urgency',
              label: 'Urgency',
              options: Object.entries(REQUEST_URGENCY_LABELS).map(([value, label]) => ({ value, label })),
            },
          ]}
        />
        {visible.length === 0 ? (
          <EmptyState
            filtered={Boolean(q || status || urgency)}
            title={
              view === 'mine' && !q
                ? 'No requests raised yet'
                : view === 'fulfillment' && !q
                  ? 'Nothing waiting to be issued'
                  : undefined
            }
            description={
              view === 'mine' && !q && canCreate
                ? 'Use “New request” to raise a requisition for your department.'
                : undefined
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Reference</TableHead>
                <TableHead>Items</TableHead>
                <TableHead>Requester</TableHead>
                <TableHead className="text-right">Lines / estimate</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-4">Submitted</TableHead>
                <TableHead className="w-16 pr-4"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((request, index) => (
                <TableRow key={request.id}>
                  <TableCell className="pl-4 font-mono text-xs">{request.reference}</TableCell>
                  <TableCell>
                    <div className="flex max-w-xs flex-col gap-1">
                      <span className="font-medium">
                        {request.lines[0]?.itemName ?? '—'}
                        {request.lines.length > 1 && (
                          <span className="text-muted-foreground"> +{request.lines.length - 1} more</span>
                        )}
                      </span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {request.lines.length} line{request.lines.length === 1 ? '' : 's'} ·{' '}
                        {formatNumber(request.totalQuantity)} total qty
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col">
                      <span>{request.requesterName}</span>
                      <span className="text-xs text-muted-foreground">{request.departmentName ?? request.branchName}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex flex-col items-end">
                      <span className="font-medium tabular-nums">{formatCurrency(request.totalEstimatedCost)}</span>
                      {request.urgency === 'urgent' && (
                        <Pill tone="warning" className="mt-1">
                          Urgent
                        </Pill>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <RequestStatusBadge status={request.status} />
                  </TableCell>
                  <TableCell className="pr-4 text-xs text-muted-foreground">{formatDateTime(request.submittedAt)}</TableCell>
                  <TableCell className="pr-4">
                    <RequestDetail
                      request={request}
                      approvals={details[index].approvals}
                      fulfillments={details[index].fulfillments}
                      stockTransactions={details[index].stockTransactions}
                      issuableStock={details[index].issuableStock}
                      unlistedTargets={details[index].unlistedTargets}
                      receivingLocations={
                        canReceiveUnlisted
                          ? locations
                              .filter((location) => location.status === 'active')
                              .map((location) => ({ id: location.id, name: location.name }))
                          : []
                      }
                      approvableLevel={approvableLevel(request)}
                      canCancel={
                        canCreate &&
                        request.requesterId === ctx.user.id &&
                        (request.status === 'pending_first' || request.status === 'pending_second')
                      }
                      canFulfill={canFulfill}
                      canCancelOutstanding={
                        canFulfill ||
                        ctx.user.roleId === 'department_head' ||
                        ctx.user.roleId === 'branch_manager'
                      }
                      canReceiveUnlisted={canReceiveUnlisted}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pagination {...pager} noun="requests" />
      </DataCard>
    </>
  )
}
