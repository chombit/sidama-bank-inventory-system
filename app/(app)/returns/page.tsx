import type { Metadata } from 'next'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { Pill, type Tone } from '@/components/data/status-badge'
import { CreateTrigger } from '@/components/data/triggers'
import { ReturnForm } from '@/components/forms/return-form'
import { can, requirePermission } from '@/lib/server/access'
import { listReturns, returnUserOptions } from '@/lib/server/queries-returns'
import { listItems, scopedLocations } from '@/lib/server/queries'
import {
  RETURN_CONDITION_LABELS,
  RETURN_REASON_LABELS,
  RETURN_STATUS_LABELS,
  type ReturnStatus,
} from '@/lib/types'
import { formatDateTime, formatNumber } from '@/lib/format'
import { paginate, param, type SearchParams } from '@/lib/list-params'

export const metadata: Metadata = { title: 'Item returns' }

const STATUS_TONES: Record<ReturnStatus, Tone> = {
  restocked: 'success',
  under_inspection: 'warning',
  sent_for_repair: 'info',
  proposed_disposal: 'critical',
}

export default async function ReturnsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('returns.view', 'returns')
  const canManage = can(ctx, 'returns.manage')

  const params = await searchParams
  const status = param(params, 'status')
  const [returns, items, locations, users] = await Promise.all([
    listReturns(ctx, { status }),
    canManage ? listItems(ctx) : Promise.resolve([]),
    canManage ? scopedLocations(ctx) : Promise.resolve([]),
    canManage ? returnUserOptions(ctx) : Promise.resolve([]),
  ])

  const consumables = items.filter((item) => item.itemType === 'consumable' && item.status === 'active')
  const activeLocations = locations.filter((location) => location.status === 'active')
  const page = paginate(returns, param(params, 'page'), 10)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Item returns"
        description="Unused, damaged and clearance returns. Serviceable items go back to stock; damaged items stay under inspection."
        actions={
          canManage &&
          consumables.length > 0 &&
          activeLocations.length > 0 && (
            <ReturnForm
              items={consumables.map((item) => ({
                id: item.id,
                itemCode: item.itemCode,
                name: item.name,
                unitOfMeasurement: item.unitOfMeasurement,
              }))}
              locations={activeLocations.map((location) => ({ id: location.id, name: location.name }))}
              users={users}
              trigger={<CreateTrigger label="Record return" />}
            />
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Total returns', value: returns.length },
          { label: 'Under inspection', value: returns.filter((row) => row.status === 'under_inspection').length },
          { label: 'Returned to stock', value: returns.filter((row) => row.status === 'restocked').length },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search returns..."
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: Object.entries(RETURN_STATUS_LABELS).map(([value, label]) => ({ value, label })),
            },
          ]}
        />

        {page.rows.length === 0 ? (
          <EmptyState
            filtered={Boolean(status)}
            title="No returns found"
            description={
              status ? 'Try a different status filter.' : 'Record a return when an employee hands items back.'
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Reference</TableHead>
                  <TableHead>Item</TableHead>
                  <TableHead>Returned by</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Condition</TableHead>
                  <TableHead>Received</TableHead>
                  <TableHead>Status</TableHead>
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
                    <TableCell>{row.returningName}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatNumber(row.quantity)}{' '}
                      <span className="text-xs text-muted-foreground">{row.unitOfMeasurement}</span>
                    </TableCell>
                    <TableCell>{RETURN_REASON_LABELS[row.reason]}</TableCell>
                    <TableCell>{RETURN_CONDITION_LABELS[row.condition]}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{row.receivedByName}</span>
                        <span className="text-xs text-muted-foreground">{formatDateTime(row.returnedAt)}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Pill tone={STATUS_TONES[row.status]}>{RETURN_STATUS_LABELS[row.status]}</Pill>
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
              noun="returns"
            />
          </>
        )}
      </DataCard>
    </div>
  )
}
