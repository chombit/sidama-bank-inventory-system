import type { Metadata } from 'next'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { STOCK_LEVELS, StockLevelBadge } from '@/components/data/stock-level-badge'
import { can, requirePermission } from '@/lib/server/access'
import { listStock, scopedLocations } from '@/lib/server/queries'
import { matchesQuery, paginate, param, type SearchParams } from '@/lib/list-params'
import { formatNumber, formatRelative } from '@/lib/format'

export const metadata: Metadata = { title: 'Stock balances' }

export default async function StockPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('stock.view', 'stock')
  const sp = await searchParams
  const q = param(sp, 'q')
  const location = param(sp, 'location')
  const level = param(sp, 'level')
  const [locations, stockRows] = await Promise.all([scopedLocations(ctx), listStock(ctx)])

  const filtered = stockRows.filter(
    (s) =>
      matchesQuery(q, s.itemCode, s.itemName, s.category) &&
      (!location || s.locationId === location) &&
      (!level || s.level === level),
  )
  const { rows, ...pager } = paginate(filtered, param(sp, 'page'))

  return (
    <>
      <PageHeader
        title="Stock balances"
        description={
          can(ctx, 'scope.own_locations')
            ? 'Quantities held at locations in your custody.'
            : 'On-hand, reserved and available quantities per location. Balances change only through posted transactions.'
        }
      />
      <DataCard>
        <TableToolbar
          searchPlaceholder="Search item code or name"
          filters={[
            {
              key: 'location',
              label: 'Locations',
              options: locations.map((l) => ({ value: l.id, label: l.name })),
            },
            {
              key: 'level',
              label: 'Stock levels',
              options: Object.entries(STOCK_LEVELS).map(([value, { label }]) => ({ value, label })),
            },
          ]}
        />
        {rows.length === 0 ? (
          <EmptyState
            filtered={Boolean(q || location || level)}
            description={locations.length === 0 ? 'No locations are in your custody yet.' : undefined}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Item</TableHead>
                <TableHead>Location</TableHead>
                <TableHead className="text-right">On hand</TableHead>
                <TableHead className="text-right">Reserved</TableHead>
                <TableHead className="text-right">Available</TableHead>
                <TableHead>Level</TableHead>
                <TableHead className="pr-4">Updated</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="pl-4">
                    <div className="flex flex-col">
                      <span className="font-medium">{s.itemName}</span>
                      <span className="font-mono text-xs text-muted-foreground">{s.itemCode}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col">
                      <span>{s.locationName}</span>
                      <span className="text-xs text-muted-foreground">{s.branchName}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(s.onHandQuantity)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {formatNumber(s.reservedQuantity)}
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">
                    {formatNumber(s.available)}{' '}
                    <span className="text-xs font-normal text-muted-foreground">{s.unit}</span>
                  </TableCell>
                  <TableCell>
                    <StockLevelBadge level={s.level} />
                  </TableCell>
                  <TableCell className="pr-4 text-muted-foreground">{formatRelative(s.updatedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pagination {...pager} noun="balances" />
      </DataCard>
    </>
  )
}
