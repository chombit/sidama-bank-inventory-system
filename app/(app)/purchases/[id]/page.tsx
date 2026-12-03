import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { ChevronLeft } from 'lucide-react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Pill } from '@/components/data/status-badge'
import { can, requirePermission } from '@/lib/server/access'
import { findPurchaseReceipt, findPurchaseReceiptItems } from '@/lib/server/queries-purchases'
import { updatePaymentStatus } from '@/app/actions/purchases'
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format'
import { PAYMENT_STATUS_LABELS } from '@/lib/types'

export const metadata: Metadata = { title: 'Purchase Receipt Details' }

export default async function PurchaseReceiptDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission('purchases.view', 'purchases')
  const canManage = can(ctx, 'purchases.manage')
  
  const { id } = await params
  const [receipt, lineItems] = await Promise.all([
    findPurchaseReceipt(id),
    findPurchaseReceiptItems(id),
  ])

  if (!receipt) notFound()

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="sm" render={<Link href="/purchases" />}>
          <ChevronLeft className="size-4" />
          Back to Purchases
        </Button>
      </div>

      {/* Receipt Details Card */}
      <Card>
        <CardHeader>
          <div className="flex items-start justify-between">
            <div>
              <CardTitle className="text-2xl">
                Purchase Receipt {receipt.receiptNumber}
              </CardTitle>
              <p className="text-sm text-muted-foreground mt-1">
                Created by {receipt.createdByName} on {formatDateTime(receipt.createdAt)}
              </p>
            </div>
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
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid gap-6 sm:grid-cols-2">
            <div className="space-y-3">
              <div>
                <div className="text-xs text-muted-foreground">Supplier</div>
                <div className="font-medium">{receipt.supplierName}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Purchase Date (የግዥ ቀን)</div>
                <div className="font-medium">{formatDate(receipt.purchaseDate)}</div>
              </div>
              {receipt.notes && (
                <div>
                  <div className="text-xs text-muted-foreground">Notes</div>
                  <div className="text-sm">{receipt.notes}</div>
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <div className="text-xs text-muted-foreground">Total Before VAT (ጠ/ዋጋ)</div>
                <div className="text-xl font-semibold">{formatCurrency(receipt.totalBeforeVat)} ETB</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">VAT 15% (ቫት)</div>
                <div className="text-lg font-medium text-muted-foreground">
                  {formatCurrency(receipt.vatAmount)} ETB
                </div>
              </div>
              <div className="border-t pt-3">
                <div className="text-xs text-muted-foreground">Total With VAT (ጠ/ከነ ቫት)</div>
                <div className="text-2xl font-bold text-brand">
                  {formatCurrency(receipt.totalWithVat)} ETB
                </div>
              </div>
            </div>
          </div>

          {canManage && (
            <div className="mt-6 flex items-center gap-3 border-t pt-4">
              <div className="text-sm font-medium">Update Payment Status:</div>
              <form action={updatePaymentStatus.bind(null, receipt.id, 'pending')}>
                <Select name="paymentStatus" defaultValue={receipt.paymentStatus}>
                  <SelectTrigger className="w-[180px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="pending">Pending</SelectItem>
                    <SelectItem value="partial">Partially Paid</SelectItem>
                    <SelectItem value="paid">Paid</SelectItem>
                  </SelectContent>
                </Select>
              </form>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Line Items */}
      <Card>
        <CardHeader>
          <CardTitle>Line Items ({lineItems.length})</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Item Code</TableHead>
                <TableHead>Item Name</TableHead>
                <TableHead className="text-right">Quantity</TableHead>
                <TableHead className="text-right">Unit Price (ያንዱ ዋጋ)</TableHead>
                <TableHead className="text-right">Subtotal</TableHead>
                <TableHead className="text-right">VAT (15%)</TableHead>
                <TableHead className="text-right pr-6">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {lineItems.map((item) => (
                <TableRow key={item.id}>
                  <TableCell className="pl-6">
                    <span className="font-mono text-sm">{item.itemCode}</span>
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{item.itemName}</div>
                    <div className="text-xs text-muted-foreground">{item.unitOfMeasurement}</div>
                  </TableCell>
                  <TableCell className="text-right font-mono">{item.quantity}</TableCell>
                  <TableCell className="text-right font-mono">
                    {formatCurrency(item.unitPrice)} ETB
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {formatCurrency(item.lineTotalBeforeVat)} ETB
                  </TableCell>
                  <TableCell className="text-right font-mono text-muted-foreground">
                    {formatCurrency(item.vatAmount)} ETB
                  </TableCell>
                  <TableCell className="text-right font-mono font-medium pr-6">
                    {formatCurrency(item.lineTotalWithVat)} ETB
                  </TableCell>
                </TableRow>
              ))}
              <TableRow className="bg-muted/30 font-medium">
                <TableCell colSpan={4} className="pl-6 text-right">
                  Grand Total:
                </TableCell>
                <TableCell className="text-right font-mono">
                  {formatCurrency(receipt.totalBeforeVat)} ETB
                </TableCell>
                <TableCell className="text-right font-mono">
                  {formatCurrency(receipt.vatAmount)} ETB
                </TableCell>
                <TableCell className="text-right font-mono font-semibold text-brand pr-6">
                  {formatCurrency(receipt.totalWithVat)} ETB
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
