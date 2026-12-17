import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { DetailTabs } from '@/components/data/detail-tabs'
import { Pagination } from '@/components/data/pagination'
import { Pill } from '@/components/data/status-badge'
import { EditTrigger } from '@/components/data/triggers'
import { ItemForm } from '@/components/forms/item-form'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can, requirePermission } from '@/lib/server/access'
import { categories } from '@/lib/server/queries'
import {
  findItemDetail,
  itemAdjustmentHistory,
  itemDepartmentUsage,
  itemFixedAssets,
  itemGivHistory,
  itemGrvHistory,
  itemMovementHistory,
  itemReturnHistory,
  itemStockBalances,
} from '@/lib/server/queries-item-details'
import { paginate, param, type SearchParams } from '@/lib/list-params'
import { ITEM_TYPE_LABELS } from '@/lib/types'
import { formatCurrency, formatDateTime, formatNumber } from '@/lib/format'

export const metadata: Metadata = { title: 'Item details' }

function serialList(value: unknown) {
  if (value == null) return '—'
  if (Array.isArray(value)) return value.map(String).join(', ')
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? parsed.map(String).join(', ') : value
    } catch {
      return value
    }
  }
  return '—'
}

function Section({
  title,
  description,
  children,
  empty,
}: {
  title: string
  description?: string
  children: React.ReactNode
  empty: boolean
}) {
  return (
    <section>
      <DataCard>
        <div className="border-b px-4 py-3">
          <h2 className="font-medium">{title}</h2>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {empty ? <EmptyState title={`No ${title.toLowerCase()} recorded`} /> : children}
      </DataCard>
    </section>
  )
}

export default async function ItemDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: SearchParams
}) {
  const ctx = await requirePermission('items.view', 'items')
  const { id } = await params
  const sp = await searchParams
  const item = await findItemDetail(id)
  if (!item) notFound()

  const [stock, grvs, givs, returns, adjustments, movements, fixedAssets, departments, allCategories] =
    await Promise.all([
      itemStockBalances(ctx, id),
      itemGrvHistory(ctx, id),
      itemGivHistory(ctx, id),
      itemReturnHistory(ctx, id),
      itemAdjustmentHistory(ctx, id),
      itemMovementHistory(ctx, id),
      itemFixedAssets(ctx, id),
      itemDepartmentUsage(id),
      can(ctx, 'items.manage') ? categories() : Promise.resolve([]),
    ])

  const grvPage = paginate(grvs, param(sp, 'grvPage'))
  const givPage = paginate(givs, param(sp, 'givPage'))
  const returnPage = paginate(returns, param(sp, 'returnPage'))
  const adjustmentPage = paginate(adjustments, param(sp, 'adjPage'))
  const movementPage = paginate(movements, param(sp, 'movePage'))
  const assetPage = paginate(fixedAssets, param(sp, 'assetPage'))

  const totalOnHand = stock.reduce((sum, row) => sum + Number(row.onHandQuantity), 0)
  const totalReserved = stock.reduce((sum, row) => sum + Number(row.reservedQuantity), 0)

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/items" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Item catalogue
        </Link>
      </div>

      <PageHeader
        title={`${item.itemCode} — ${item.name}`}
        description={`${item.category} · ${ITEM_TYPE_LABELS[item.itemType]} · ${item.unitOfMeasurement}`}
        actions={
          can(ctx, 'items.manage') && (
            <ItemForm item={item} categories={allCategories} trigger={<EditTrigger label={`Edit ${item.itemCode}`} />} />
          )
        }
      />
      <DetailTabs basePath={`/items/${item.id}`} active="overview" />

      <DataCard>
        <div className="border-b px-4 py-3">
          <h2 className="font-medium">Catalogue details</h2>
        </div>
        <dl className="grid gap-x-6 gap-y-4 p-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
          {[
            { label: 'Item code', value: item.itemCode },
            { label: 'Category', value: item.category },
            { label: 'Type', value: ITEM_TYPE_LABELS[item.itemType] },
            { label: 'Unit of measurement', value: item.unitOfMeasurement },
            { label: 'Unit cost', value: formatCurrency(item.unitCost) },
            { label: 'Status', value: <Pill tone={item.status === 'active' ? 'success' : 'neutral'}>{item.status}</Pill> },
            { label: 'Minimum / reorder / maximum', value: `${item.minimumStockLevel} / ${item.reorderPoint} / ${item.maximumStockLevel || '—'}` },
            { label: 'Serial tracking', value: item.hasSerialNumbers ? 'Yes' : 'No' },
            { label: 'Default supplier', value: item.defaultSupplierName ?? '—' },
            { label: 'On hand (visible scope)', value: `${formatNumber(totalOnHand)} ${item.unitOfMeasurement}` },
            { label: 'Reserved (visible scope)', value: `${formatNumber(totalReserved)} ${item.unitOfMeasurement}` },
            { label: 'Available (visible scope)', value: `${formatNumber(totalOnHand - totalReserved)} ${item.unitOfMeasurement}` },
          ].map((row) => (
            <div key={row.label} className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
          <div className="col-span-full flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">Description / specifications</dt>
            <dd className="text-pretty">
              {item.description || 'No description or separate specification field is stored for this item.'}
            </dd>
          </div>
        </dl>
      </DataCard>

      <Section
        title="Stock by branch and location"
        description="Storage locations and custodians in your authorized scope."
        empty={stock.length === 0}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Branch</TableHead>
              <TableHead>Location</TableHead>
              <TableHead>Custodian</TableHead>
              <TableHead className="text-right">On hand</TableHead>
              <TableHead className="text-right">Reserved</TableHead>
              <TableHead className="pr-4 text-right">Available</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {stock.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="pl-4">{row.branchName}</TableCell>
                <TableCell>
                  <div className="flex flex-col">
                    <span>{row.locationName}</span>
                    <span className="text-xs text-muted-foreground">{row.locationType.replaceAll('_', ' ')}</span>
                  </div>
                </TableCell>
                <TableCell>{row.custodianName ?? '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(row.onHandQuantity)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(row.reservedQuantity)}</TableCell>
                <TableCell className="pr-4 text-right tabular-nums">{formatNumber(row.available)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>

      <Section
        title="Department usage"
        description="Departments recorded on requisitions or fixed-asset custody for this item."
        empty={departments.length === 0}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Department</TableHead>
              <TableHead>Branch</TableHead>
              <TableHead>Source</TableHead>
              <TableHead className="pr-4 text-right">Records</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {departments.map((row) => (
              <TableRow key={`${row.departmentId}-${row.source}`}>
                <TableCell className="pl-4">{row.departmentName}</TableCell>
                <TableCell>{row.branchName}</TableCell>
                <TableCell>{row.source}</TableCell>
                <TableCell className="pr-4 text-right tabular-nums">{formatNumber(Number(row.n))}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>

      <Section title="GRV receiving history" description="Goods received for this catalogue item." empty={grvs.length === 0}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">GRV</TableHead>
              <TableHead>Date / status</TableHead>
              <TableHead>Supplier / receipt</TableHead>
              <TableHead>Location</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              <TableHead>Serials</TableHead>
              <TableHead className="pr-4">Received / inspected by</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {grvPage.rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="pl-4">
                  <Link href={`/grv/${row.grvId}`} className="font-mono text-xs text-brand hover:underline">
                    {row.grvNumber}
                  </Link>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col text-xs">
                    <span>{formatDateTime(row.receivedDate)}</span>
                    <span className="text-muted-foreground">{row.status}</span>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col text-xs">
                    <span>{row.supplierName ?? '—'}</span>
                    <span className="text-muted-foreground">{row.receiptReference ?? 'No receipt reference'}</span>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col text-xs">
                    <span>{row.branchName}</span>
                    <span className="text-muted-foreground">{row.locationName}</span>
                  </div>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatNumber(row.quantity)} <span className="text-xs text-muted-foreground">{row.unitOfMeasurement ?? item.unitOfMeasurement}</span>
                </TableCell>
                <TableCell className="max-w-56 text-xs">{serialList(row.serialNumbers)}</TableCell>
                <TableCell className="pr-4 text-xs">
                  {row.receivedByName}
                  {row.inspectedByName ? ` / ${row.inspectedByName}` : ''}
                  {row.conditionNotes && <span className="block text-muted-foreground">{row.conditionNotes}</span>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination {...grvPage} paramKey="grvPage" noun="GRV lines" />
      </Section>

      <Section title="GIV issuance history" description="Goods issued from stock, with employee acknowledgement." empty={givs.length === 0}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">GIV</TableHead>
              <TableHead>Date / request</TableHead>
              <TableHead>Issued to</TableHead>
              <TableHead>Department / location</TableHead>
              <TableHead className="text-right">Issued / received</TableHead>
              <TableHead>Serials</TableHead>
              <TableHead className="pr-4">Acknowledgement</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {givPage.rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="pl-4">
                  <Link href={`/giv/${row.givId}`} className="font-mono text-xs text-brand hover:underline">
                    {row.givNumber}
                  </Link>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col text-xs">
                    <span>{formatDateTime(row.issueDate)}</span>
                    <span className="text-muted-foreground">{row.requestReference ?? 'Direct issue'}</span>
                  </div>
                </TableCell>
                <TableCell>{row.issuedToUserName ?? row.issuedToName ?? '—'}</TableCell>
                <TableCell>
                  <div className="flex flex-col text-xs">
                    <span>{row.departmentName ?? '—'}</span>
                    <span className="text-muted-foreground">{row.branchName} / {row.locationName}</span>
                  </div>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatNumber(row.quantity)} / {formatNumber(row.receivedQuantity)}
                  <span className="block text-xs text-muted-foreground">{row.unitOfMeasurement}</span>
                </TableCell>
                <TableCell className="max-w-56 text-xs">{serialList(row.serialNumbers)}</TableCell>
                <TableCell className="pr-4 text-xs">
                  {row.acknowledgementReference ?? <span className="text-warning">Outstanding</span>}
                  <span className="block text-muted-foreground">Issued by {row.issuedByName}</span>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination {...givPage} paramKey="givPage" noun="GIV lines" />
      </Section>

      <Section title="Returns" description="Employee returns and their inspection outcomes." empty={returns.length === 0}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Return</TableHead>
              <TableHead>Date / status</TableHead>
              <TableHead>Reason / condition</TableHead>
              <TableHead className="text-right">Qty / received / accepted</TableHead>
              <TableHead className="text-right">Repair / disposal</TableHead>
              <TableHead className="pr-4">People / evidence</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {returnPage.rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="pl-4 font-mono text-xs">{row.reference}</TableCell>
                <TableCell>
                  <div className="flex flex-col text-xs">
                    <span>{formatDateTime(row.returnedAt)}</span>
                    <span className="text-muted-foreground">{row.status.replaceAll('_', ' ')}</span>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col text-xs">
                    <span>{row.reason}</span>
                    <span className="text-muted-foreground">{row.itemCondition}</span>
                  </div>
                </TableCell>
                <TableCell className="text-right tabular-nums text-xs">
                  {row.quantity} / {row.receivedQuantity} / {row.acceptedQuantity}
                </TableCell>
                <TableCell className="text-right tabular-nums text-xs">
                  {row.repairQuantity} / {row.disposalQuantity}
                  {row.disposedQuantity > 0 && <span className="block text-muted-foreground">disposed {row.disposedQuantity}</span>}
                </TableCell>
                <TableCell className="pr-4 text-xs">
                  <span>Returned by {row.returningName}</span>
                  <span className="block text-muted-foreground">Received by {row.receivedByName}</span>
                  {row.evidenceReference && <span className="block font-mono text-muted-foreground">{row.evidenceReference}</span>}
                  {row.inspectionNotes && <span className="block text-muted-foreground">{row.inspectionNotes}</span>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination {...returnPage} paramKey="returnPage" noun="returns" />
      </Section>

      <Section title="Stock adjustments" description="Approved, pending and rejected quantity corrections." empty={adjustments.length === 0}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Reference</TableHead>
              <TableHead>Date / status</TableHead>
              <TableHead>Direction / reason</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              <TableHead>Requested / decided by</TableHead>
              <TableHead className="pr-4">Explanation / ledger</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {adjustmentPage.rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="pl-4 font-mono text-xs">{row.reference}</TableCell>
                <TableCell>
                  <div className="flex flex-col text-xs">
                    <span>{formatDateTime(row.requestedAt)}</span>
                    <span className="text-muted-foreground">{row.status}</span>
                  </div>
                </TableCell>
                <TableCell className="text-xs">{row.direction} · {row.reason}</TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(row.quantity)}</TableCell>
                <TableCell className="text-xs">
                  {row.requestedByName}
                  {row.decidedByName && <span className="block text-muted-foreground">Decided by {row.decidedByName} {row.decidedAt ? `· ${formatDateTime(row.decidedAt)}` : ''}</span>}
                </TableCell>
                <TableCell className="pr-4 max-w-xs text-xs">
                  <span className="text-pretty">{row.explanation}</span>
                  {row.decisionComments && <span className="block text-muted-foreground">{row.decisionComments}</span>}
                  {row.transactionReference && <span className="block font-mono text-muted-foreground">{row.transactionReference}</span>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination {...adjustmentPage} paramKey="adjPage" noun="adjustments" />
      </Section>

      <Section title="Stock movement history" description="Append-only stock ledger for this item." empty={movements.length === 0}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Reference</TableHead>
              <TableHead>Date / type</TableHead>
              <TableHead>Branch / location</TableHead>
              <TableHead className="text-right">In / out</TableHead>
              <TableHead className="text-right">Balance after</TableHead>
              <TableHead>Related documents</TableHead>
              <TableHead className="pr-4">Performed by / note</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {movementPage.rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell className="pl-4 font-mono text-xs">{row.reference}</TableCell>
                <TableCell>
                  <div className="flex flex-col text-xs">
                    <span>{formatDateTime(row.performedAt)}</span>
                    <span className="text-muted-foreground">{row.transactionType.replaceAll('_', ' ')}</span>
                  </div>
                </TableCell>
                <TableCell className="text-xs">
                  {row.branchName}
                  <span className="block text-muted-foreground">{row.locationName}</span>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  <span className={row.direction === 'in' ? 'text-success' : 'text-critical'}>
                    {row.direction === 'in' ? '+' : '−'}{formatNumber(row.quantity)}
                  </span>
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatNumber(row.balanceAfter)}</TableCell>
                <TableCell className="text-xs">
                  {row.grvNumber && <span className="block">GRV {row.grvNumber}</span>}
                  {row.givNumber && <span className="block">GIV {row.givNumber}</span>}
                  {row.requestReference && <span className="block">REQ {row.requestReference}</span>}
                  {!row.grvNumber && !row.givNumber && !row.requestReference && '—'}
                </TableCell>
                <TableCell className="pr-4 max-w-xs text-xs">
                  {row.performedByName}
                  {row.note && <span className="block text-muted-foreground text-pretty">{row.note}</span>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination {...movementPage} paramKey="movePage" noun="ledger entries" />
      </Section>

      <Section title="Related fixed assets" description="Individual registered assets linked to this catalogue item." empty={fixedAssets.length === 0}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Asset</TableHead>
              <TableHead>Serial</TableHead>
              <TableHead>Status / condition</TableHead>
              <TableHead>Custodian / department</TableHead>
              <TableHead>Branch / location</TableHead>
              <TableHead className="pr-4 text-right">Cost</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {assetPage.rows.map((asset) => (
              <TableRow key={asset.id}>
                <TableCell className="pl-4">
                  <Link href={`/assets/${asset.id}`} className="font-mono text-xs text-brand hover:underline">
                    {asset.assetCode}
                  </Link>
                  <span className="block text-xs text-muted-foreground">{asset.name}</span>
                </TableCell>
                <TableCell className="font-mono text-xs">{asset.serialNumber ?? '—'}</TableCell>
                <TableCell className="text-xs">
                  {asset.status.replaceAll('_', ' ')}
                  <span className="block text-muted-foreground">{asset.conditionStatus}</span>
                </TableCell>
                <TableCell className="text-xs">
                  {asset.custodianName ?? 'Store custody'}
                  <span className="block text-muted-foreground">{asset.departmentName ?? '—'}</span>
                </TableCell>
                <TableCell className="text-xs">
                  {asset.branchName}
                  <span className="block text-muted-foreground">{asset.locationName ?? '—'}</span>
                </TableCell>
                <TableCell className="pr-4 text-right tabular-nums">{formatCurrency(asset.acquisitionCost)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination {...assetPage} paramKey="assetPage" noun="assets" />
      </Section>
    </div>
  )
}
