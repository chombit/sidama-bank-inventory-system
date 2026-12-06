import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Pill } from '@/components/data/status-badge'
import { RequestStatusBadge } from '@/components/data/request-status-badge'
import { RequestDecisionForm } from '@/components/forms/request-decision-form'
import { RequestIssueForm } from '@/components/forms/request-issue-form'
import { CancelRequestForm } from '@/components/forms/cancel-request-form'
import { CancelOutstandingForm } from '@/components/forms/cancel-outstanding-form'
import { UnlistedReceiptForm } from '@/components/forms/unlisted-receipt-form'
import { approvalLevelLabel } from '@/lib/approvals'
import { formatCurrency, formatDateTime, formatNumber } from '@/lib/format'
import {
  ITEM_TYPE_LABELS,
  REQUEST_URGENCY_LABELS,
  type ItemRequest,
  type RequestApproval,
  type RequestFulfillment,
  type StockTransaction,
} from '@/lib/types'

interface IssueStockOption {
  itemId: string
  itemCode: string
  itemName: string
  locationId: string
  locationName: string
  onHandQuantity: number
  reservedQuantity: number
  available: number
}

interface UnlistedLineOption {
  lineId: string
  requestReference: string
  itemName: string
  unitOfMeasurement: string
  remainingQuantity: number
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

export function RequestDetail({
  request,
  approvals,
  fulfillments,
  stockTransactions,
  issuableStock,
  unlistedTargets,
  receivingLocations,
  approvableLevel,
  canCancel,
  canFulfill,
  canCancelOutstanding,
  canReceiveUnlisted,
}: {
  request: ItemRequest
  approvals: RequestApproval[]
  fulfillments: RequestFulfillment[]
  stockTransactions: StockTransaction[]
  issuableStock: IssueStockOption[]
  unlistedTargets: UnlistedLineOption[]
  receivingLocations: { id: string; name: string }[]
  approvableLevel: 1 | 2 | null
  canCancel: boolean
  canFulfill: boolean
  canCancelOutstanding: boolean
  canReceiveUnlisted: boolean
}) {
  const stockLines = request.lines.filter((line) => line.requiresStock)
  const completedStockLines = stockLines.filter(
    (line) => line.issuedQuantity + line.cancelledQuantity >= line.quantity,
  )
  const showCancelOutstanding =
    canCancelOutstanding &&
    (request.status === 'approved' || request.status === 'partially_issued') &&
    stockLines.some((line) => line.remainingQuantity > 0)
  const hasIssuableLine = request.lines.some(
    (line) =>
      line.requiresStock &&
      line.itemId &&
      line.remainingQuantity > 0 &&
      issuableStock.some((option) => option.itemId === line.itemId),
  )
  const showIssueButton = canFulfill && hasIssuableLine
  const showUnlistedReceipt = canReceiveUnlisted && unlistedTargets.length > 0 && receivingLocations.length > 0

  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button variant="ghost" size="sm" className="text-brand">
            View
          </Button>
        }
      />
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="font-mono">{request.reference}</DialogTitle>
            <RequestStatusBadge status={request.status} />
          </div>
          <DialogDescription>
            Raised by {request.requesterName} · {request.branchName}
            {request.departmentName ? ` / ${request.departmentName}` : ''}
          </DialogDescription>
        </DialogHeader>

        <dl className="grid grid-cols-2 gap-4 rounded-lg border bg-muted/30 p-3 sm:grid-cols-3">
          <Detail label="Requested lines">{formatNumber(request.lines.length)}</Detail>
          <Detail label="Estimated cost">{formatCurrency(request.totalEstimatedCost)}</Detail>
          <Detail label="Stock issued">
            {formatNumber(completedStockLines.length)} of {formatNumber(stockLines.length)} line
            {stockLines.length === 1 ? '' : 's'} complete
          </Detail>
          <Detail label="Urgency">
            <Pill tone={request.urgency === 'urgent' ? 'warning' : 'neutral'}>
              {REQUEST_URGENCY_LABELS[request.urgency]}
            </Pill>
          </Detail>
          <Detail label="Required by">{request.neededBy.slice(0, 10)}</Detail>
          <Detail label="Delivery location">{request.deliveryLocationName ?? 'Branch store / collection'}</Detail>
          <Detail label="Submitted">{formatDateTime(request.submittedAt)}</Detail>
          <Detail label="Approval route">
            {request.requiredApprovalLevels} level{request.requiredApprovalLevels > 1 ? 's' : ''}
          </Detail>
          <div className="col-span-full flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">Business justification</dt>
            <dd className="text-sm text-pretty">{request.justification}</dd>
          </div>
        </dl>

        <section aria-labelledby="request-lines" className="flex flex-col gap-2">
          <h3 id="request-lines" className="text-sm font-medium">
            Requested lines
          </h3>
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-2 text-left font-medium">#</th>
                  <th scope="col" className="px-3 py-2 text-left font-medium">Item</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Requested</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Issued</th>
                  <th scope="col" className="px-3 py-2 text-right font-medium">Estimate</th>
                </tr>
              </thead>
              <tbody>
                {request.lines.map((line) => (
                  <tr key={line.id} className="border-t align-top">
                    <td className="px-3 py-2 text-muted-foreground">{line.lineNumber}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium">{line.itemName}</div>
                      <div className="text-xs text-muted-foreground">
                        {line.itemId ? line.itemCode : 'Unlisted'} · {line.unitOfMeasurement}
                        {line.itemType ? ` · ${ITEM_TYPE_LABELS[line.itemType]}` : ''}
                        {line.requiresStock ? '' : ' · Procured outside stock'}
                      </div>
                      {line.description && (
                        <div className="text-xs text-muted-foreground text-pretty">{line.description}</div>
                      )}
                      {line.alreadyOrderedReference && (
                        <div className="text-xs text-muted-foreground">
                          Already ordered: <span className="font-mono">{line.alreadyOrderedReference}</span>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatNumber(line.quantity)} {line.unitOfMeasurement}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {line.requiresStock ? (
                        <div className="flex flex-col items-end">
                          <span>
                            {formatNumber(line.issuedQuantity)} / {formatNumber(line.remainingQuantity)} left
                          </span>
                          {line.cancelledQuantity > 0 && (
                            <span className="text-xs text-muted-foreground">
                              {formatNumber(line.cancelledQuantity)} cancelled
                            </span>
                          )}
                          {line.cancellationReason && (
                            <span className="max-w-48 text-xs text-muted-foreground text-pretty">
                              {line.cancellationReason}
                            </span>
                          )}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(line.estimatedCost)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t bg-muted/30 font-medium">
                <tr>
                  <td className="px-3 py-2" colSpan={4}>
                    Total estimated cost
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatCurrency(request.totalEstimatedCost)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        <section aria-labelledby="approval-trail" className="flex flex-col gap-2">
          <h3 id="approval-trail" className="text-sm font-medium">
            Approval trail
          </h3>
          {approvals.length === 0 ? (
            <p className="text-sm text-muted-foreground">No decisions recorded yet.</p>
          ) : (
            <ol className="flex flex-col gap-2">
              {approvals.map((approval) => (
                <li key={approval.id} className="rounded-lg border px-3 py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium">
                      Level {approval.level} · {approval.decision === 'approved' ? 'Approved' : 'Rejected'}
                    </span>
                    <time dateTime={approval.decidedAt} className="text-xs text-muted-foreground">
                      {formatDateTime(approval.decidedAt)}
                    </time>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {approval.approverName} · {approval.approverRole.replaceAll('_', ' ')}
                  </p>
                  {approval.comments && <p className="mt-1 text-sm text-pretty">{approval.comments}</p>}
                </li>
              ))}
            </ol>
          )}
        </section>

        <section aria-labelledby="fulfillment-trail" className="flex flex-col gap-2">
          <h3 id="fulfillment-trail" className="text-sm font-medium">
            Fulfillment trail
          </h3>
          {fulfillments.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {stockLines.some((line) => line.remainingQuantity > 0)
                ? 'No stock issued yet.'
                : 'No stock-backed lines on this request.'}
            </p>
          ) : (
            <ol className="flex flex-col gap-2">
              {fulfillments.map((fulfillment) => {
                const line = fulfillment.lineId
                  ? request.lines.find((requestLine) => requestLine.id === fulfillment.lineId)
                  : undefined
                const movement = stockTransactions.find(
                  (tx) =>
                    tx.transactionType === 'REQUEST_ISSUE' &&
                    tx.quantity === fulfillment.quantityIssued &&
                    tx.performedAt === fulfillment.issuedAt,
                )
                return (
                  <li key={fulfillment.id} className="rounded-lg border px-3 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium">
                        {fulfillment.reference} · {formatNumber(fulfillment.quantityIssued)}{' '}
                        {line?.unitOfMeasurement ?? 'unit'}
                        {line ? ` · ${line.itemName}` : ''}
                      </span>
                      <time dateTime={fulfillment.issuedAt} className="text-xs text-muted-foreground">
                        {formatDateTime(fulfillment.issuedAt)}
                      </time>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {fulfillment.locationName} · issued by {fulfillment.issuedByName}
                    </p>
                    {fulfillment.note && <p className="mt-1 text-sm text-pretty">{fulfillment.note}</p>}
                    {movement && (
                      <p className="mt-1 font-mono text-xs text-muted-foreground">
                        Stock ledger {movement.reference} · balance after {formatNumber(movement.balanceAfter)}
                      </p>
                    )}
                    {fulfillment.acknowledgementReference ? (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Acknowledgement: <span className="font-mono">{fulfillment.acknowledgementReference}</span>
                      </p>
                    ) : (
                      <p className="mt-1 text-xs text-warning">Signed acknowledgement outstanding</p>
                    )}
                  </li>
                )
              })}
            </ol>
          )}
          {canFulfill && stockLines.some((line) => line.remainingQuantity > 0) && issuableStock.length === 0 && (
            <p className="text-sm text-deep">No stock is available at locations you can issue from.</p>
          )}
        </section>

        {(approvableLevel || canCancel || showIssueButton || showCancelOutstanding || showUnlistedReceipt) && (
          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            {approvableLevel && (
              <>
                <span className="mr-auto text-xs text-muted-foreground">
                  You are reviewing at {approvalLevelLabel(approvableLevel).toLowerCase()}.
                </span>
                <RequestDecisionForm
                  requestId={request.id}
                  reference={request.reference}
                  decision="rejected"
                  trigger={<Button variant="outline">Reject</Button>}
                />
                <RequestDecisionForm
                  requestId={request.id}
                  reference={request.reference}
                  decision="approved"
                  trigger={<Button>Approve</Button>}
                />
              </>
            )}
            {showIssueButton && (
              <RequestIssueForm
                requestId={request.id}
                reference={request.reference}
                lines={request.lines}
                stock={issuableStock}
                trigger={<Button>Issue stock</Button>}
              />
            )}
            {showUnlistedReceipt && (
              <UnlistedReceiptForm
                requestId={request.id}
                lines={unlistedTargets}
                locations={receivingLocations}
                trigger={<Button variant="outline">Register unlisted receipt</Button>}
              />
            )}
            {showCancelOutstanding && (
              <CancelOutstandingForm
                requestId={request.id}
                reference={request.reference}
                lines={request.lines}
                trigger={<Button variant="outline">Cancel outstanding balance</Button>}
              />
            )}
            {canCancel && (
              <CancelRequestForm
                requestId={request.id}
                reference={request.reference}
                trigger={<Button variant="ghost">Cancel request</Button>}
              />
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
