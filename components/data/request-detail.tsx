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
  locationId: string
  locationName: string
  onHandQuantity: number
  reservedQuantity: number
  available: number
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
  approvableLevel,
  canCancel,
  canFulfill,
}: {
  request: ItemRequest
  approvals: RequestApproval[]
  fulfillments: RequestFulfillment[]
  stockTransactions: StockTransaction[]
  issuableStock: IssueStockOption[]
  approvableLevel: 1 | 2 | null
  canCancel: boolean
  canFulfill: boolean
}) {
  const remaining = request.quantity - request.issuedQuantity
  const showIssueButton = canFulfill && remaining > 0 && issuableStock.length > 0

  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button variant="ghost" size="sm" className="text-brand">
            View
          </Button>
        }
      />
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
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
          <Detail label="Item">
            {request.itemCode} — {request.itemName}
          </Detail>
          <Detail label="Quantity">
            {formatNumber(request.quantity)} {request.unitOfMeasurement}
          </Detail>
          <Detail label="Issued / remaining">
            {formatNumber(request.issuedQuantity)} / {formatNumber(remaining)} {request.unitOfMeasurement}
          </Detail>
          <Detail label="Estimated cost">{formatCurrency(request.estimatedCost)}</Detail>
          <Detail label="Item type">{ITEM_TYPE_LABELS[request.itemType]}</Detail>
          <Detail label="Urgency">
            <Pill tone={request.urgency === 'urgent' ? 'warning' : 'neutral'}>
              {REQUEST_URGENCY_LABELS[request.urgency]}
            </Pill>
          </Detail>
          <Detail label="Required by">{request.neededBy.slice(0, 10)}</Detail>
          <Detail label="Delivery location">{request.deliveryLocationName ?? 'Branch store / collection'}</Detail>
          <Detail label="Submitted">{formatDateTime(request.submittedAt)}</Detail>
          <Detail label="Approval route">{request.requiredApprovalLevels} level{request.requiredApprovalLevels > 1 ? 's' : ''}</Detail>
          <div className="col-span-full flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">Business justification</dt>
            <dd className="text-sm text-pretty">{request.justification}</dd>
          </div>
        </dl>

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
              {remaining > 0 ? 'No stock issued yet.' : 'This request has been fully issued.'}
            </p>
          ) : (
            <ol className="flex flex-col gap-2">
              {fulfillments.map((fulfillment) => {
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
                        {fulfillment.reference} · {formatNumber(fulfillment.quantityIssued)} {request.unitOfMeasurement}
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
                  </li>
                )
              })}
            </ol>
          )}
          {canFulfill && remaining > 0 && issuableStock.length === 0 && (
            <p className="text-sm text-deep">No stock is available at locations you can issue from.</p>
          )}
        </section>

        {(approvableLevel || canCancel || showIssueButton) && (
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
                remaining={remaining}
                unitOfMeasurement={request.unitOfMeasurement}
                stock={issuableStock}
                trigger={<Button>Issue stock</Button>}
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
