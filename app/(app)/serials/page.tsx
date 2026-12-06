import type { Metadata } from 'next'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { Pill, type Tone } from '@/components/data/status-badge'
import { requirePermission } from '@/lib/server/access'
import { listSerials, serialItems } from '@/lib/server/queries-serials'
import { SERIAL_NUMBER_STATUS_LABELS, type SerialNumberStatus } from '@/lib/types'
import { formatDate } from '@/lib/format'
import { matchesQuery, paginate, param, type SearchParams } from '@/lib/list-params'

export const metadata: Metadata = { title: 'Serial numbers' }

const STATUS_TONES: Record<SerialNumberStatus, Tone> = {
  in_stock: 'success',
  issued: 'info',
  maintenance: 'warning',
  retired: 'neutral',
  lost: 'critical',
}

export default async function SerialsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('serials.view', 'serials')
  const params = await searchParams
  const search = param(params, 'q')
  const status = param(params, 'status')
  const itemId = param(params, 'itemId')

  const [serials, items] = await Promise.all([listSerials(ctx, { search, status, itemId }), serialItems(ctx)])
  const page = paginate(serials, param(params, 'page'), 10)

  const counts = {
    in_stock: serials.filter((row) => row.status === 'in_stock').length,
    issued: serials.filter((row) => row.status === 'issued').length,
    attention: serials.filter((row) => row.status === 'maintenance' || row.status === 'lost').length,
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Serial number tracking"
        description="Individual serial numbers received on GRVs and issued on GIVs, with their current custodian and location."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'In stock', value: counts.in_stock },
          { label: 'Issued', value: counts.issued },
          { label: 'Maintenance / lost', value: counts.attention },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search serial number, item or custodian"
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: Object.entries(SERIAL_NUMBER_STATUS_LABELS).map(([value, label]) => ({ value, label })),
            },
            {
              key: 'itemId',
              label: 'Items',
              options: items.map((item) => ({ value: item.id, label: `${item.itemCode} — ${item.name}` })),
            },
          ]}
        />

        {page.rows.length === 0 ? (
          <EmptyState
            filtered={Boolean(search || status || itemId)}
            title="No serial numbers found"
            description={
              search || status || itemId
                ? 'Try a different search or filter.'
                : 'Serial numbers appear when items tracked individually are received on a GRV.'
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Serial number</TableHead>
                  <TableHead>Item</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Location / custodian</TableHead>
                  <TableHead>Received</TableHead>
                  <TableHead>Issued</TableHead>
                  <TableHead className="pr-4">Documents</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="pl-4 font-mono text-sm">{row.serialNumber}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span className="font-medium">{row.itemName}</span>
                        <span className="font-mono text-xs text-muted-foreground">{row.itemCode}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Pill tone={STATUS_TONES[row.status]}>{SERIAL_NUMBER_STATUS_LABELS[row.status]}</Pill>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{row.currentLocationName ?? '—'}</span>
                        {row.currentUserName && (
                          <span className="text-xs text-muted-foreground">{row.currentUserName}</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {row.receivedDate ? formatDate(row.receivedDate) : '—'}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {row.issueDate ? formatDate(row.issueDate) : '—'}
                    </TableCell>
                    <TableCell className="pr-4">
                      <div className="flex flex-col font-mono text-xs text-muted-foreground">
                        {row.grvNumber && <span>GRV {row.grvNumber}</span>}
                        {row.givNumber && <span>GIV {row.givNumber}</span>}
                        {!row.grvNumber && !row.givNumber && '—'}
                      </div>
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
              noun="serial numbers"
            />
          </>
        )}
      </DataCard>
    </div>
  )
}
