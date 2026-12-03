import type { Metadata } from 'next'
import Link from 'next/link'
import { Plus } from 'lucide-react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { Pill, type Tone } from '@/components/data/status-badge'
import { can, requirePermission } from '@/lib/server/access'
import { listGRVs, type GRVRecordStatus } from '@/lib/server/queries-grv'
import { scopedLocations } from '@/lib/server/queries'
import { listSuppliers } from '@/lib/server/queries-suppliers'
import { GRV_STATUS_LABELS } from '@/lib/types'
import { formatDate } from '@/lib/format'
import { paginate, param, type SearchParams } from '@/lib/list-params'

export const metadata: Metadata = { title: 'Goods Receiving Vouchers' }

const STATUS_TONES: Record<GRVRecordStatus, Tone> = {
  pending: 'warning',
  inspected: 'info',
  accepted: 'success',
  rejected: 'critical',
}

export default async function GRVPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('grv.view', 'grv')
  const canManage = can(ctx, 'grv.manage')

  const params = await searchParams
  const filters = {
    search: param(params, 'q'),
    status: param(params, 'status'),
    locationId: param(params, 'locationId'),
    supplierId: param(params, 'supplierId'),
    dateFrom: param(params, 'dateFrom'),
    dateTo: param(params, 'dateTo'),
  }

  const [locations, suppliers] = await Promise.all([
    scopedLocations(ctx),
    listSuppliers({ status: 'active' }),
  ])
  const grvs = await listGRVs({
    ...filters,
    locationIds: locations.map((location) => location.id),
  })

  const page = paginate(grvs, param(params, 'page'), 10)
  const activeLocations = locations.filter((location) => location.status === 'active')
  const filtered = Boolean(
    filters.search ||
      filters.status ||
      filters.locationId ||
      filters.supplierId ||
      filters.dateFrom ||
      filters.dateTo,
  )

  const dateFilterParams = new URLSearchParams()
  if (filters.search) dateFilterParams.set('q', filters.search)
  if (filters.status) dateFilterParams.set('status', filters.status)
  if (filters.locationId) dateFilterParams.set('locationId', filters.locationId)
  if (filters.supplierId) dateFilterParams.set('supplierId', filters.supplierId)
  const clearDatesHref = dateFilterParams.toString()
    ? `/grv?${dateFilterParams.toString()}`
    : '/grv'

  const stats = [
    { label: 'Total GRVs', value: grvs.length },
    { label: 'Pending inspection', value: grvs.filter((grv) => grv.status === 'pending').length },
    { label: 'Accepted', value: grvs.filter((grv) => grv.status === 'accepted').length },
  ]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Goods Receiving Vouchers"
        description="ገቢ ደረሰኝ - Track goods received against purchase receipts."
        actions={
          canManage && (
            <Button render={<Link href="/grv/new" />}>
              <Plus className="size-4" />
              New GRV
            </Button>
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {stats.map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search GRVs, receipts, suppliers..."
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: [
                { value: 'pending', label: 'Pending inspection' },
                { value: 'inspected', label: 'Inspected' },
                { value: 'accepted', label: 'Accepted' },
                { value: 'rejected', label: 'Rejected' },
              ],
            },
            {
              key: 'locationId',
              label: 'Locations',
              options: activeLocations.map((location) => ({
                value: location.id,
                label: location.name,
              })),
            },
            {
              key: 'supplierId',
              label: 'Suppliers',
              options: suppliers.map((supplier) => ({
                value: supplier.id,
                label: supplier.name,
              })),
            },
          ]}
        />

        <form
          method="get"
          action="/grv"
          className="flex flex-wrap items-end gap-3 border-b p-3"
        >
          <input type="hidden" name="q" value={filters.search} />
          <input type="hidden" name="status" value={filters.status} />
          <input type="hidden" name="locationId" value={filters.locationId} />
          <input type="hidden" name="supplierId" value={filters.supplierId} />

          <div className="space-y-1">
            <label htmlFor="dateFrom" className="text-xs font-medium text-muted-foreground">
              Received from
            </label>
            <Input
              id="dateFrom"
              name="dateFrom"
              type="date"
              defaultValue={filters.dateFrom}
              className="h-9"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="dateTo" className="text-xs font-medium text-muted-foreground">
              Received to
            </label>
            <Input
              id="dateTo"
              name="dateTo"
              type="date"
              defaultValue={filters.dateTo}
              className="h-9"
            />
          </div>
          <Button type="submit" variant="outline" size="sm">
            Apply dates
          </Button>
          {(filters.dateFrom || filters.dateTo) && (
            <Button variant="ghost" size="sm" render={<Link href={clearDatesHref} />}>
              Clear dates
            </Button>
          )}
        </form>

        {page.rows.length === 0 ? (
          <EmptyState
            filtered={filtered}
            title="No GRVs found"
            description={
              filtered
                ? 'Try adjusting your search or filters.'
                : 'Create a GRV after receiving goods against a purchase receipt.'
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">GRV Number</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>Supplier</TableHead>
                  <TableHead>Purchase Receipt</TableHead>
                  <TableHead className="text-right">Items</TableHead>
                  <TableHead>Received By</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-16 pr-4" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.rows.map((grv) => (
                  <TableRow key={grv.id}>
                    <TableCell className="pl-4">
                      <Link
                        href={`/grv/${grv.id}`}
                        className="font-mono text-sm font-medium text-brand hover:underline"
                      >
                        {grv.grvNumber}
                      </Link>
                    </TableCell>
                    <TableCell>{formatDate(grv.receivedDate)}</TableCell>
                    <TableCell>{grv.locationName}</TableCell>
                    <TableCell>{grv.supplierName || '—'}</TableCell>
                    <TableCell>
                      {grv.receiptId && grv.receiptNumber ? (
                        <Link
                          href={`/purchases/${grv.receiptId}`}
                          className="text-brand hover:underline"
                        >
                          {grv.receiptNumber}
                        </Link>
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{grv.totalItems}</TableCell>
                    <TableCell>{grv.receivedByName}</TableCell>
                    <TableCell>
                      <Pill tone={STATUS_TONES[grv.status]}>
                        {GRV_STATUS_LABELS[grv.status]}
                      </Pill>
                    </TableCell>
                    <TableCell className="pr-4">
                      <Button variant="outline" size="sm" render={<Link href={`/grv/${grv.id}`} />}>
                        View
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <Pagination
              page={page.page}
              pageCount={page.pageCount}
              total={page.total}
              pageSize={page.pageSize}
              noun="GRVs"
            />
          </>
        )}
      </DataCard>
    </div>
  )
}
