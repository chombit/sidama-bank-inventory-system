import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, CheckCircle, Trash2, XCircle } from 'lucide-react'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { Pill, type Tone } from '@/components/data/status-badge'
import { can, canAccessBranch, requirePermission } from '@/lib/server/access'
import { findLocation } from '@/lib/server/db'
import { findGRV, type GRVRecordStatus } from '@/lib/server/queries-grv'
import { completeGRVAction, cancelGRVAction, deleteGRVAction } from '@/app/actions/grv'
import { GRV_STATUS_LABELS } from '@/lib/types'
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format'

export const metadata: Metadata = { title: 'GRV Details' }

const STATUS_TONES: Record<GRVRecordStatus, Tone> = {
  pending: 'warning',
  inspected: 'info',
  accepted: 'success',
  rejected: 'critical',
}

async function ActionButtons({
  grvId,
  status,
  canManage,
}: {
  grvId: string
  status: GRVRecordStatus
  canManage: boolean
}) {
  if (!canManage) return null

  async function handleComplete() {
    'use server'
    await completeGRVAction(grvId)
  }

  async function handleCancel() {
    'use server'
    await cancelGRVAction(grvId)
  }

  async function handleDelete() {
    'use server'
    await deleteGRVAction(grvId)
  }

  return (
    <div className="flex flex-wrap gap-2">
      {(status === 'pending' || status === 'inspected') && (
        <>
          <form action={handleComplete}>
            <Button type="submit" size="sm">
              <CheckCircle className="size-4" />
              Accept
            </Button>
          </form>
          <form action={handleCancel}>
            <Button type="submit" variant="outline" size="sm">
              <XCircle className="size-4" />
              Reject
            </Button>
          </form>
        </>
      )}
      {status !== 'accepted' && (
        <form action={handleDelete}>
          <Button type="submit" variant="destructive" size="sm">
            <Trash2 className="size-4" />
            Delete
          </Button>
        </form>
      )}
    </div>
  )
}

export default async function GRVDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission('grv.view', 'grv')
  const canManage = can(ctx, 'grv.manage')

  const { id } = await params
  const grv = await findGRV(id)
  if (!grv) notFound()

  const location = await findLocation(grv.locationId)
  if (
    !location ||
    !canAccessBranch(ctx, location.branchId) ||
    (can(ctx, 'scope.own_locations') && location.custodianUserId !== ctx.user.id)
  ) {
    notFound()
  }

  const totalQuantity = grv.items.reduce((sum, item) => sum + item.quantity, 0)
  const hasUnitPrices = grv.items.some((item) => item.unitPrice != null)
  const totalValue = grv.items.reduce(
    (sum, item) => sum + item.quantity * (item.unitPrice ?? 0),
    0,
  )

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" render={<Link href="/grv" />} aria-label="Back to GRVs">
            <ArrowLeft className="size-5" />
          </Button>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-semibold tracking-tight text-deep">{grv.grvNumber}</h1>
              <Pill tone={STATUS_TONES[grv.status]}>{GRV_STATUS_LABELS[grv.status]}</Pill>
            </div>
            <p className="text-sm text-muted-foreground">
              ገቢ ደረሰኝ - Goods Receiving Voucher
            </p>
          </div>
        </div>
        <ActionButtons grvId={grv.id} status={grv.status} canManage={canManage} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>GRV Details</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div>
              <p className="text-sm text-muted-foreground">GRV Number</p>
              <p className="font-medium">{grv.grvNumber}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Received Date</p>
              <p className="font-medium">{formatDate(grv.receivedDate)}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Location</p>
              <p className="font-medium">{grv.locationName}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Received By</p>
              <p className="font-medium">{grv.receivedByName}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Inspected By</p>
              <p className="font-medium">{grv.inspectedByName || '—'}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Supplier</p>
              <p className="font-medium">{grv.supplierName || '—'}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Purchase Receipt</p>
              {grv.receiptId && grv.receiptNumber ? (
                <Link
                  href={`/purchases/${grv.receiptId}`}
                  className="font-medium text-brand hover:underline"
                >
                  {grv.receiptNumber}
                </Link>
              ) : (
                <p className="font-medium">—</p>
              )}
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Created At</p>
              <p className="font-medium">{formatDateTime(grv.createdAt)}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Last Updated</p>
              <p className="font-medium">{formatDateTime(grv.updatedAt)}</p>
            </div>
          </div>

          {grv.inspectionNotes && (
            <>
              <Separator className="my-4" />
              <div>
                <p className="mb-1 text-sm text-muted-foreground">Inspection Notes</p>
                <p className="text-sm">{grv.inspectionNotes}</p>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Items Received</CardTitle>
          <CardDescription>የተቀበሉ እቃዎች - Received Items</CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Item Code</TableHead>
                <TableHead>Item Name</TableHead>
                <TableHead className="text-right">Quantity</TableHead>
                <TableHead>Unit</TableHead>
                <TableHead className="text-right">Unit Price</TableHead>
                <TableHead>Serial Numbers</TableHead>
                <TableHead className="pr-6">Condition Notes</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {grv.items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">
                    No items recorded on this GRV.
                  </TableCell>
                </TableRow>
              ) : (
                grv.items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="pl-6 font-mono text-sm">{item.itemCode}</TableCell>
                    <TableCell>{item.itemName}</TableCell>
                    <TableCell className="text-right tabular-nums">{item.quantity}</TableCell>
                    <TableCell>{item.unitOfMeasurement}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {item.unitPrice != null ? formatCurrency(item.unitPrice) : '—'}
                    </TableCell>
                    <TableCell className="max-w-56 whitespace-normal text-sm">
                      {item.serialNumbers?.length ? item.serialNumbers.join(', ') : '—'}
                    </TableCell>
                    <TableCell className="max-w-64 whitespace-normal text-sm">
                      {item.conditionNotes || '—'}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={2} className="pl-6 text-right">
                  Totals
                </TableCell>
                <TableCell className="text-right tabular-nums">{totalQuantity}</TableCell>
                <TableCell />
                <TableCell className="text-right tabular-nums">
                  {hasUnitPrices ? formatCurrency(totalValue) : '—'}
                </TableCell>
                <TableCell colSpan={2} className="pr-6" />
              </TableRow>
            </TableFooter>
          </Table>
          {!hasUnitPrices && (
            <p className="px-6 pt-3 text-xs text-muted-foreground">
              Unit prices are shown when the GRV is linked to a purchase receipt.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
