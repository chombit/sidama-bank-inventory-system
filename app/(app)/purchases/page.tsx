import type { Metadata } from 'next'
import Link from 'next/link'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pill } from '@/components/data/status-badge'
import { CreateTrigger } from '@/components/data/triggers'
import { PurchaseReceiptDialog } from '@/components/forms/purchase-receipt-form'
import { can, requirePermission } from '@/lib/server/access'
import { listPurchaseReceipts, getNextReceiptNumber } from '@/lib/server/queries-purchases'
import { listSuppliers } from '@/lib/server/queries-suppliers'
import { listItems } from '@/lib/server/queries'
import { formatCurrency, formatDate } from '@/lib/format'
import { PAYMENT_STATUS_LABELS } from '@/lib/types'

export const metadata: Metadata = { title: 'Purchase Receipts' }

interface SearchParams {
  supplierId?: string
  paymentStatus?: string
  search?: string
}

export default async function PurchaseReceiptsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await requirePermission('purchases.view', 'purchases')
  const canManage = can(ctx, 'purchases.manage')

  const params = await searchParams
  const filters = {
    supplierId: params.supplierId,
    paymentStatus: params.paymentStatus,
    search: params.search,
  }

  const [receipts, suppliers, items, nextReceiptNumber] = await Promise.all([
    listPurchaseReceipts(filters),
    listSuppliers({ status: 'active' }),
    listItems(ctx),
    canManage ? getNextReceiptNumber() : Promise.resolve(''),
  ])

  return (
    <>
      <PageHeader
        title="Purchase Receipts"
        description="Track all purchases with automatic VAT calculation (ግዥ ደረሰኝ)."
        actions={
          canManage && (
            <PurchaseReceiptDialog
              trigger={<CreateTrigger label="New purchase" />}
              suppliers={suppliers}
              items={items}
              nextReceiptNumber={nextReceiptNumber}
            />
          )
        }
      />

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search receipts or suppliers..."
          filters={[
            {
              key: 'paymentStatus',
              label: 'Payment status',
              options: [
                { value: 'pending', label: 'Pending' },
                { value: 'partial', label: 'Partially paid' },
                { value: 'paid', label: 'Paid' },
              ],
            },
          ]}
        />

        {receipts.length === 0 ? (
          <EmptyState
            filtered={Boolean(filters.paymentStatus || filters.search || filters.supplierId)}
            title="No purchase receipts found"
            description={
              filters.paymentStatus || filters.search
                ? 'Try adjusting your filters.'
                : 'Get started by creating your first purchase receipt.'
            }
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Receipt no.</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Before VAT</TableHead>
                <TableHead className="text-right">VAT 15%</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Payment</TableHead>
                <TableHead className="w-16 pr-4" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {receipts.map((receipt) => (
                <TableRow key={receipt.id}>
                  <TableCell className="pl-4">
                    <Link
                      href={`/purchases/${receipt.id}`}
                      className="font-mono text-sm font-medium text-brand hover:underline"
                    >
                      {receipt.receiptNumber}
                    </Link>
                    <div className="text-xs text-muted-foreground">by {receipt.createdByName}</div>
                  </TableCell>
                  <TableCell>{receipt.supplierName}</TableCell>
                  <TableCell>{formatDate(receipt.purchaseDate)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatCurrency(receipt.totalBeforeVat)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {formatCurrency(receipt.vatAmount)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums font-medium">
                    {formatCurrency(receipt.totalWithVat)}
                  </TableCell>
                  <TableCell>
                    <Pill
                      tone={
                        receipt.paymentStatus === 'paid'
                          ? 'success'
                          : receipt.paymentStatus === 'partial'
                          ? 'warning'
                          : 'neutral'
                      }
                    >
                      {PAYMENT_STATUS_LABELS[receipt.paymentStatus]}
                    </Pill>
                  </TableCell>
                  <TableCell className="pr-4">
                    <Link href={`/purchases/${receipt.id}`} className="text-sm text-brand hover:underline">
                      View →
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </DataCard>
    </>
  )
}
