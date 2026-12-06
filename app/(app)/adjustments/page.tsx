import type { Metadata } from 'next'
import { Check, Plus, X } from 'lucide-react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { Pill, type Tone } from '@/components/data/status-badge'
import { CreateTrigger } from '@/components/data/triggers'
import { AdjustmentForm } from '@/components/forms/adjustment-form'
import { AdjustmentDecisionForm } from '@/components/forms/adjustment-decision-form'
import { can, requirePermission } from '@/lib/server/access'
import { listAdjustments, ADJUSTMENT_APPROVAL_THRESHOLD } from '@/lib/server/queries-adjustments'
import { listItems, scopedLocations } from '@/lib/server/queries'
import { ADJUSTMENT_REASON_LABELS, ADJUSTMENT_STATUS_LABELS, type AdjustmentStatus } from '@/lib/types'
import { formatDateTime, formatNumber } from '@/lib/format'
import { paginate, param, type SearchParams } from '@/lib/list-params'

export const metadata: Metadata = { title: 'Stock adjustments' }

const STATUS_TONES: Record<AdjustmentStatus, Tone> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'critical',
}

export default async function AdjustmentsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('adjustments.view', 'adjustments')
  const canManage = can(ctx, 'adjustments.manage')
  const canApprove = can(ctx, 'adjustments.approve')

  const params = await searchParams
  const status = param(params, 'status')
  const search = param(params, 'q')
  const [adjustments, items, locations] = await Promise.all([
    listAdjustments(ctx, { status, search }),
    canManage ? listItems(ctx) : Promise.resolve([]),
    canManage ? scopedLocations(ctx) : Promise.resolve([]),
  ])

  const consumables = items.filter((item) => item.itemType === 'consumable' && item.status === 'active')
  const activeLocations = locations.filter((location) => location.status === 'active')
  const page = paginate(adjustments, param(params, 'page'), 10)
  const pending = adjustments.filter((row) => row.status === 'pending').length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Stock adjustments & write-offs"
        description="Losses, damage, expiry and count corrections. Every change is posted to the stock ledger after the required approval."
        actions={
          canManage &&
          consumables.length > 0 &&
          activeLocations.length > 0 && (
            <AdjustmentForm
              items={consumables.map((item) => ({
                id: item.id,
                itemCode: item.itemCode,
                name: item.name,
                unitOfMeasurement: item.unitOfMeasurement,
              }))}
              locations={activeLocations.map((location) => ({ id: location.id, name: location.name }))}
              threshold={ADJUSTMENT_APPROVAL_THRESHOLD}
              trigger={<CreateTrigger label="New adjustment" />}
            />
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Total adjustments', value: adjustments.length },
          { label: 'Awaiting approval', value: pending },
          { label: 'Approval threshold', value: `${ADJUSTMENT_APPROVAL_THRESHOLD} units` },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search adjustments..."
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: Object.entries(ADJUSTMENT_STATUS_LABELS).map(([value, label]) => ({ value, label })),
            },
          ]}
        />

        {page.rows.length === 0 ? (
          <EmptyState
            filtered={Boolean(status || search)}
            title="No adjustments found"
            description={
              status || search
                ? 'Try a different search or filter.'
                : 'Record a write-off when stock is lost, damaged or expires.'
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Reference</TableHead>
                  <TableHead>Item</TableHead>
                  <TableHead>Location</TableHead>
                  <TableHead>Direction</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Requested</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-20 pr-4">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="pl-4 font-mono text-sm">{row.reference}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span className="font-medium">{row.itemName}</span>
                        <span className="font-mono text-xs text-muted-foreground">{row.itemCode}</span>
                      </div>
                    </TableCell>
                    <TableCell>{row.locationName}</TableCell>
                    <TableCell className="capitalize">{row.direction}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatNumber(row.quantity)} <span className="text-xs text-muted-foreground">{row.unitOfMeasurement}</span>
                    </TableCell>
                    <TableCell>{ADJUSTMENT_REASON_LABELS[row.reason]}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{row.requestedByName}</span>
                        <span className="text-xs text-muted-foreground">{formatDateTime(row.requestedAt)}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Pill tone={STATUS_TONES[row.status]}>{ADJUSTMENT_STATUS_LABELS[row.status]}</Pill>
                    </TableCell>
                    <TableCell className="pr-4">
                      {canApprove && row.status === 'pending' && (
                        <div className="flex items-center gap-1">
                          <AdjustmentDecisionForm
                            adjustmentId={row.id}
                            reference={row.reference}
                            decision="approved"
                            trigger={
                              <Button variant="ghost" size="icon-sm" aria-label={`Approve ${row.reference}`}>
                                <Check aria-hidden="true" />
                              </Button>
                            }
                          />
                          <AdjustmentDecisionForm
                            adjustmentId={row.id}
                            reference={row.reference}
                            decision="rejected"
                            trigger={
                              <Button variant="ghost" size="icon-sm" aria-label={`Reject ${row.reference}`}>
                                <X aria-hidden="true" />
                              </Button>
                            }
                          />
                        </div>
                      )}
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
              noun="adjustments"
            />
          </>
        )}
      </DataCard>
    </div>
  )
}
