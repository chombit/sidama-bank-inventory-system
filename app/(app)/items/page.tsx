import type { Metadata } from 'next'
import Link from 'next/link'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { StatusBadge } from '@/components/data/status-badge'
import { CreateTrigger, EditTrigger } from '@/components/data/triggers'
import { ItemForm } from '@/components/forms/item-form'
import { can, requirePermission } from '@/lib/server/access'
import { categories, listItems } from '@/lib/server/queries'
import { matchesQuery, paginate, param, type SearchParams } from '@/lib/list-params'
import { ITEM_TYPE_LABELS } from '@/lib/types'
import { formatCurrency, formatNumber } from '@/lib/format'

export const metadata: Metadata = { title: 'Item catalogue' }

export default async function ItemsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('items.view', 'items')
  const sp = await searchParams
  const q = param(sp, 'q')
  const category = param(sp, 'category')
  const type = param(sp, 'type')
  const canManage = can(ctx, 'items.manage')
  const showStock = can(ctx, 'stock.view')
  const [allCategories, itemRows] = await Promise.all([categories(), listItems(ctx)])

  const filtered = itemRows.filter(
    (i) =>
      (canManage || i.status === 'active') &&
      matchesQuery(q, i.itemCode, i.name, i.description) &&
      (!category || i.category === category) &&
      (!type || i.itemType === type),
  )
  const { rows, ...pager } = paginate(filtered, param(sp, 'page'))

  return (
    <>
      <PageHeader
        title="Item catalogue"
        description="Standard consumables and fixed assets with their stock thresholds."
        actions={
          canManage && <ItemForm categories={allCategories} trigger={<CreateTrigger label="New item" />} />
        }
      />
      <DataCard>
        <TableToolbar
          searchPlaceholder="Search code, name or description"
          filters={[
            { key: 'category', label: 'Categories', options: allCategories.map((c) => ({ value: c, label: c })) },
            {
              key: 'type',
              label: 'Types',
              options: Object.entries(ITEM_TYPE_LABELS).map(([value, label]) => ({ value, label })),
            },
          ]}
        />
        {rows.length === 0 ? (
          <EmptyState filtered={Boolean(q || category || type)} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Code</TableHead>
                <TableHead>Item</TableHead>
                <TableHead>Category</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Unit cost</TableHead>
                <TableHead className="text-right">Min / Reorder / Max</TableHead>
                {showStock && <TableHead className="text-right">On hand</TableHead>}
                <TableHead>Status</TableHead>
                {canManage && <TableHead className="w-12 pr-4"><span className="sr-only">Actions</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((i) => (
                <TableRow key={i.id}>
                  <TableCell className="pl-4 font-mono text-xs">
                    <Link href={`/items/${i.id}`} className="text-brand hover:underline">
                      {i.itemCode}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Link href={`/items/${i.id}`} className="flex max-w-xs flex-col hover:underline">
                      <span className="font-medium">{i.name}</span>
                      {i.description && (
                        <span className="truncate text-xs text-muted-foreground">{i.description}</span>
                      )}
                    </Link>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{i.category}</TableCell>
                  <TableCell className="text-muted-foreground">{ITEM_TYPE_LABELS[i.itemType]}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {formatCurrency(i.unitCost)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {i.minimumStockLevel} / {i.reorderPoint} / {i.maximumStockLevel || '—'}
                  </TableCell>
                  {showStock && (
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatNumber(i.onHand)} <span className="text-xs font-normal text-muted-foreground">{i.unitOfMeasurement}</span>
                    </TableCell>
                  )}
                  <TableCell>
                    <StatusBadge status={i.status} />
                  </TableCell>
                  {canManage && (
                    <TableCell className="pr-4">
                      <ItemForm
                        item={i}
                        categories={allCategories}
                        trigger={<EditTrigger label={`Edit ${i.itemCode}`} />}
                      />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pagination {...pager} noun="items" />
      </DataCard>
    </>
  )
}
