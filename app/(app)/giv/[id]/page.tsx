import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft, CheckCircle2 } from 'lucide-react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Pill } from '@/components/data/status-badge'
import { AcknowledgementForm } from '@/components/forms/acknowledgement-form'
import { can, canAccessBranch, requireSession } from '@/lib/server/access'
import { findLocation } from '@/lib/server/db'
import { findGIV } from '@/lib/server/queries-giv'
import { formatDate, formatNumber } from '@/lib/format'

export const metadata: Metadata = { title: 'GIV Details' }

export default async function GIVDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireSession()
  const { id } = await params
  const giv = await findGIV(id)
  if (!giv) notFound()

  const location = await findLocation(giv.locationId)
  const sameBranch = location ? canAccessBranch(ctx, location.branchId) : false
  const inCustody =
    !can(ctx, 'scope.own_locations') || (location ? location.custodianUserId === ctx.user.id : false)
  const isRecipient = giv.issuedToUser === ctx.user.id
  const canViewGiv = can(ctx, 'giv.view') && sameBranch && inCustody
  if (!canViewGiv && !isRecipient) notFound()
  const canAcknowledge = isRecipient && !giv.acknowledgementReference
  const issuedQuantity = giv.items.reduce((sum, line) => sum + line.quantity, 0)

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <Link href="/giv" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Goods issue vouchers
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-2xl font-semibold">{giv.givNumber}</h1>
            {giv.acknowledgementReference ? (
              <Pill tone="success">Acknowledged</Pill>
            ) : (
              <Pill tone="warning">Acknowledgement outstanding</Pill>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Issued {formatDate(giv.issueDate)}
            {giv.requestReference ? (
              <>
                {' '}
                against request <span className="font-mono">{giv.requestReference}</span>
              </>
            ) : null}
          </p>
        </div>
        {canAcknowledge && (
          <AcknowledgementForm
            givId={giv.id}
            givNumber={giv.givNumber}
            reference={giv.acknowledgementReference}
            issuedQuantity={issuedQuantity}
            trigger={
              <Button>
                <CheckCircle2 className="size-4" aria-hidden="true" />
                Acknowledge receipt
              </Button>
            }
          />
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Issue details</CardTitle>
            <CardDescription>Who received the stock and from where it was issued.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Recipient</dt>
                <dd>{giv.issuedToUserName ?? giv.issuedToName ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Department</dt>
                <dd>{giv.departmentName ?? '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Issuing store</dt>
                <dd>{giv.locationName}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Issued by</dt>
                <dd>{giv.issuedByName}</dd>
              </div>
              <div className="col-span-2">
                <dt className="text-xs text-muted-foreground">Purpose</dt>
                <dd className="text-pretty">{giv.purpose ?? '—'}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Employee acknowledgement</CardTitle>
            <CardDescription>
              The recipient confirms the quantity actually received. Without it the issue remains outstanding.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {giv.acknowledgementReference ? (
              <div className="flex flex-col gap-1 text-sm">
                <p>
                  Recorded reference: <span className="font-mono">{giv.acknowledgementReference}</span>
                </p>
                {giv.receivedQuantity != null && (
                  <p className="text-muted-foreground">
                    Received {formatNumber(giv.receivedQuantity)} of {formatNumber(issuedQuantity)} unit(s).
                  </p>
                )}
                {giv.acknowledgedAt && (
                  <p className="text-xs text-muted-foreground">
                    Acknowledged by the recipient on {formatDate(giv.acknowledgedAt)}.
                  </p>
                )}
              </div>
            ) : isRecipient ? (
              <p className="text-sm text-muted-foreground">
                No acknowledgement recorded yet. Use the button above to confirm what you received.
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                Awaiting acknowledgement from the employee who received the items.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Items issued</CardTitle>
          <CardDescription>{formatNumber(giv.items.length)} line(s) on this voucher.</CardDescription>
        </CardHeader>
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Item</TableHead>
                <TableHead className="text-right">Quantity</TableHead>
                <TableHead>Serial numbers</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {giv.items.map((line) => (
                <TableRow key={line.id}>
                  <TableCell className="pl-6">
                    <div className="flex flex-col">
                      <span className="font-medium">{line.itemName}</span>
                      <span className="font-mono text-xs text-muted-foreground">{line.itemCode}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatNumber(line.quantity)}{' '}
                    <span className="text-xs text-muted-foreground">{line.unitOfMeasurement}</span>
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {line.serialNumbers?.length ? line.serialNumbers.join(', ') : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
