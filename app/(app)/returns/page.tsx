import type { Metadata } from 'next'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { Pill, type Tone } from '@/components/data/status-badge'
import { CreateTrigger } from '@/components/data/triggers'
import { Button } from '@/components/ui/button'
import { ReturnForm } from '@/components/forms/return-form'
import {
  completeRepairAndReinspectAction,
  completeReturnRepairAction,
  decideReturnDisposalAction,
  executeReturnDisposalAction,
  receiveAndInspectReturnAction,
  recommendReturnForDisposalAction,
  resolveAwaitingReturnQuantityAction,
  resubmitEmployeeReturnAction,
  reviewEmployeeReturnAction,
  startReturnRepairAction,
} from '@/app/actions/returns'
import { EmployeeReturnForm, ReturnWorkflowAction } from '@/components/forms/return-lifecycle-forms'
import { can, requirePermission } from '@/lib/server/access'
import { listReturns, returnUserOptions } from '@/lib/server/queries-returns'
import { listEmployeeReturnSources, listLifecycleReturns } from '@/lib/server/queries-return-lifecycle'
import { listItems, scopedLocations } from '@/lib/server/queries'
import {
  RETURN_CONDITION_LABELS,
  RETURN_REASON_LABELS,
  RETURN_STATUS_LABELS,
  type ReturnStatus,
} from '@/lib/types'
import { formatDateTime, formatNumber } from '@/lib/format'
import { paginate, param, type SearchParams } from '@/lib/list-params'

export const metadata: Metadata = { title: 'Item returns' }

const STATUS_TONES: Record<ReturnStatus, Tone> = {
  restocked: 'success',
  under_inspection: 'warning',
  sent_for_repair: 'info',
  proposed_disposal: 'critical',
  pending_department_approval: 'warning',
  returned_for_correction: 'warning',
  rejected: 'critical',
  approved: 'info',
  received: 'info',
  partially_resolved: 'warning',
  returned_to_store: 'success',
  under_repair: 'info',
  repaired_pending_inspection: 'warning',
  awaiting_disposal_approval: 'warning',
  awaiting_disposal_execution: 'warning',
  disposed: 'success',
  closed: 'success',
  cancelled: 'critical',
}

export default async function ReturnsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('returns.view', 'returns')
  const canManage = can(ctx, 'returns.manage')
  const canCreate = can(ctx, 'returns.create')
  const canReview = can(ctx, 'returns.review')
  const canInspect = can(ctx, 'returns.inspect')
  const canRepair = can(ctx, 'returns.repair')

  const params = await searchParams
  const status = param(params, 'status')
  const [returns, lifecycleReturns, sources, items, locations, users] = await Promise.all([
    listReturns(ctx, { status }),
    listLifecycleReturns(ctx),
    canCreate ? listEmployeeReturnSources(ctx) : Promise.resolve([]),
    canManage ? listItems(ctx) : Promise.resolve([]),
    canManage ? scopedLocations(ctx) : Promise.resolve([]),
    canManage ? returnUserOptions(ctx) : Promise.resolve([]),
  ])

  const consumables = items.filter((item) => item.itemType === 'consumable' && item.status === 'active')
  const activeLocations = locations.filter((location) => location.status === 'active')
  const page = paginate(returns, param(params, 'page'), 10)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Item returns"
        description="Unused, damaged and clearance returns. Serviceable items go back to stock; damaged items stay under inspection."
        actions={
          <div className="flex flex-wrap gap-2">
            {canCreate && sources.length > 0 && (
              <EmployeeReturnForm sources={sources} trigger={<CreateTrigger label="Request return" />} />
            )}
            {canManage && consumables.length > 0 && activeLocations.length > 0 && (
              <ReturnForm
                items={consumables.map((item) => ({
                  id: item.id,
                  itemCode: item.itemCode,
                  name: item.name,
                  unitOfMeasurement: item.unitOfMeasurement,
                }))}
                locations={activeLocations.map((location) => ({ id: location.id, name: location.name }))}
                users={users}
                trigger={<CreateTrigger label="Record legacy return" />}
              />
            )}
          </div>
        }
      />

      <DataCard>
        <div className="border-b px-4 py-3">
          <h2 className="font-medium">Employee return workflow</h2>
          <p className="text-sm text-muted-foreground">
            Department Head approval, Asset Management Officer inspection, repair reinspection and separately approved disposal.
          </p>
        </div>
        {lifecycleReturns.length === 0 ? (
          <EmptyState title="No employee return requests" description="Requests from issued GIV lines and fixed assets will appear here." />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Reference</TableHead>
                  <TableHead>Item</TableHead>
                  <TableHead>Employee</TableHead>
                  <TableHead>Quantities</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-4">Authorized actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lifecycleReturns.map((row) => {
                  const pendingDisposal = row.disposalStatus === 'pending'
                  const approvedDisposal = row.disposalStatus === 'approved'
                  return (
                    <TableRow key={row.id}>
                      <TableCell className="pl-4 font-mono text-sm">{row.reference}</TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <span className="font-medium">{row.itemName}</span>
                          <span className="font-mono text-xs text-muted-foreground">{row.itemCode} · {row.returnType.replace('_', ' ')}</span>
                        </div>
                      </TableCell>
                      <TableCell>{row.requestedByName}</TableCell>
                      <TableCell className="tabular-nums">
                        <div>Requested {row.requestedQuantity} · received {row.receivedQuantity}</div>
                        <div className="text-xs text-muted-foreground">
                          accepted {row.acceptedQuantity} · repair {row.repairQuantity} · disposal {row.disposalQuantity} · awaiting {row.awaitingQuantity}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Pill tone={STATUS_TONES[row.status]}>{RETURN_STATUS_LABELS[row.status]}</Pill>
                        {row.departmentComments && <p className="mt-1 max-w-48 text-xs text-muted-foreground">{row.departmentComments}</p>}
                      </TableCell>
                      <TableCell className="pr-4">
                        <div className="flex max-w-[32rem] flex-wrap gap-1.5">
                          {canReview && ['pending_department_approval','returned_for_correction'].includes(row.status) && row.requestedBy !== ctx.user.id && (
                            <ReturnWorkflowAction
                              id={row.id}
                              title={`Review ${row.reference}`}
                              submitLabel="Save decision"
                              action={reviewEmployeeReturnAction}
                              trigger={<Button size="sm" variant="outline">Review</Button>}
                              fields={[
                                { name: 'decision', label: 'Decision', type: 'select', required: true,
                                  options: [
                                    { value: 'approved', label: 'Approve for Asset Management Officer receipt' },
                                    { value: 'returned_for_correction', label: 'Return for correction' },
                                    { value: 'rejected', label: 'Reject' },
                                  ] },
                                { name: 'comments', label: 'Comments (required for correction or rejection)', type: 'textarea' },
                              ]}
                            />
                          )}
                          {canCreate && row.status === 'returned_for_correction' && row.requestedBy === ctx.user.id && (
                            <ReturnWorkflowAction
                              id={row.id}
                              title={`Correct ${row.reference}`}
                              submitLabel="Resubmit"
                              action={resubmitEmployeeReturnAction}
                              trigger={<Button size="sm" variant="outline">Correct</Button>}
                              fields={[
                                { name: 'reason', label: 'Reason', type: 'select', required: true, defaultValue: row.reason,
                                  options: Object.entries(RETURN_REASON_LABELS).map(([value, label]) => ({ value, label })) },
                                { name: 'evidenceReference', label: 'Supporting evidence reference', defaultValue: row.evidenceReference ?? '' },
                                { name: 'notes', label: 'Correction notes', type: 'textarea' },
                              ]}
                            />
                          )}
                          {canInspect && ['approved','received'].includes(row.status) && (
                            <ReturnWorkflowAction
                              id={row.id}
                              title={`Receive and inspect ${row.reference}`}
                              description="Only accepted, serviceable quantities will be posted to available stock."
                              submitLabel="Record inspection"
                              action={receiveAndInspectReturnAction}
                              trigger={<Button size="sm" variant="outline">Inspect</Button>}
                              fields={[
                                { name: 'receivedQuantity', label: 'Quantity physically received', type: 'number', required: true, min: 1, step: 1, defaultValue: row.requestedQuantity },
                                { name: 'acceptedQuantity', label: 'Accepted and serviceable', type: 'number', required: true, min: 0, step: 1, defaultValue: 0 },
                                { name: 'repairQuantity', label: 'Send for repair', type: 'number', required: true, min: 0, step: 1, defaultValue: 0 },
                                { name: 'disposalQuantity', label: 'Propose for disposal', type: 'number', required: true, min: 0, step: 1, defaultValue: 0 },
                                { name: 'awaitingQuantity', label: 'Awaiting inspection/decision', type: 'number', required: true, min: 0, step: 1, defaultValue: 0 },
                                { name: 'condition', label: 'Condition', type: 'select', required: true, defaultValue: 'good',
                                  options: ['new','good','fair','poor','damaged'].map((value) => ({ value, label: value })) },
                                { name: 'evidenceReference', label: 'Inspection evidence reference' },
                                { name: 'notes', label: 'Inspection notes', type: 'textarea' },
                              ]}
                            />
                          )}
                          {canInspect && row.awaitingQuantity > 0 && (
                            <ReturnWorkflowAction
                              id={row.id}
                              title={`Resolve awaiting quantities for ${row.reference}`}
                              submitLabel="Save classification"
                              action={resolveAwaitingReturnQuantityAction}
                              trigger={<Button size="sm" variant="outline">Classify awaiting</Button>}
                              fields={[
                                { name: 'acceptedQuantity', label: 'Accepted and serviceable', type: 'number', required: true, min: 0, step: 1, defaultValue: 0 },
                                { name: 'repairQuantity', label: 'Send for repair', type: 'number', required: true, min: 0, step: 1, defaultValue: 0 },
                                { name: 'disposalQuantity', label: 'Propose for disposal', type: 'number', required: true, min: 0, step: 1, defaultValue: 0 },
                                { name: 'awaitingQuantity', label: 'Still awaiting decision', type: 'number', required: true, min: 0, step: 1, defaultValue: 0 },
                                { name: 'condition', label: 'Condition', type: 'select', required: true, defaultValue: 'good',
                                  options: ['new','good','fair','poor','damaged'].map((value) => ({ value, label: value })) },
                                { name: 'evidenceReference', label: 'Inspection evidence reference' },
                                { name: 'notes', label: 'Inspection notes', type: 'textarea' },
                              ]}
                            />
                          )}
                          {canRepair && row.repairQuantity > 0 && !row.repairId && (
                            <ReturnWorkflowAction
                              id={row.id}
                              title={`Dispatch repair for ${row.reference}`}
                              submitLabel="Dispatch repair"
                              action={startReturnRepairAction}
                              trigger={<Button size="sm" variant="outline">Manage repair</Button>}
                              fields={[
                                { name: 'vendor', label: 'Repairer/vendor' },
                                { name: 'description', label: 'Repair work required', required: true },
                                { name: 'expectedCompletion', label: 'Expected completion', type: 'date' },
                                { name: 'cost', label: 'Estimated cost (ETB)', type: 'number', required: true, min: 0, step: 0.01, defaultValue: 0 },
                              ]}
                            />
                          )}
                          {canRepair && row.repairId && ['sent_for_repair','under_repair'].includes(row.repairStatus ?? '') && (
                            <ReturnWorkflowAction
                              id={row.id}
                              title={`Record repair completion for ${row.reference}`}
                              submitLabel="Return for inspection"
                              action={completeReturnRepairAction}
                              trigger={<Button size="sm" variant="outline">Repair complete</Button>}
                              hidden={{ repairId: row.repairId }}
                              fields={[
                                { name: 'evidenceReference', label: 'Repair completion evidence', required: true },
                                { name: 'notes', label: 'Repair notes', type: 'textarea' },
                              ]}
                            />
                          )}
                          {canRepair && row.repairId && row.repairStatus === 're_inspection_required' && (
                            <ReturnWorkflowAction
                              id={row.id}
                              title={`Reinspect repaired quantities for ${row.reference}`}
                              submitLabel="Record reinspection"
                              action={completeRepairAndReinspectAction}
                              trigger={<Button size="sm" variant="outline">Reinspect</Button>}
                              hidden={{ repairId: row.repairId }}
                              fields={[
                                { name: 'acceptedQuantity', label: 'Accepted and serviceable', type: 'number', required: true, min: 0, step: 1, defaultValue: 0 },
                                { name: 'failedQuantity', label: 'Failed and proposed for disposal', type: 'number', required: true, min: 0, step: 1, defaultValue: 0 },
                                { name: 'evidenceReference', label: 'Reinspection evidence reference' },
                                { name: 'notes', label: 'Reinspection notes', type: 'textarea' },
                              ]}
                            />
                          )}
                          {can && can(ctx, 'returns.disposal.recommend') && row.disposalQuantity > 0 && (!row.disposalStatus || row.disposalStatus === 'rejected') && (
                            <ReturnWorkflowAction
                              id={row.id}
                              title={`Recommend disposal for ${row.reference}`}
                              submitLabel="Submit recommendation"
                              action={recommendReturnForDisposalAction}
                              trigger={<Button size="sm" variant="outline">Recommend disposal</Button>}
                              fields={[
                                { name: 'evidenceReference', label: 'Supporting evidence', required: true },
                                { name: 'notes', label: 'Reason and condition notes', type: 'textarea' },
                              ]}
                            />
                          )}
                          {can(ctx, 'returns.disposal.approve') && row.disposalQuantity > 0 && pendingDisposal && row.requestedBy !== ctx.user.id && (
                            <ReturnWorkflowAction
                              id={row.id}
                              title={`Decide disposal for ${row.reference}`}
                              submitLabel="Record decision"
                              action={decideReturnDisposalAction}
                              trigger={<Button size="sm" variant="outline">Disposal decision</Button>}
                              fields={[
                                { name: 'decision', label: 'Decision', type: 'select', required: true,
                                  options: [{ value: 'approved', label: 'Approve' }, { value: 'rejected', label: 'Reject' }] },
                                { name: 'comments', label: 'Decision comments', type: 'textarea', required: true },
                              ]}
                            />
                          )}
                          {can(ctx, 'returns.disposal.execute') && row.disposalQuantity > 0 && approvedDisposal && (
                            <ReturnWorkflowAction
                              id={row.id}
                              title={`Execute disposal for ${row.reference}`}
                              description="Execution requires approved authority decision and evidence. Proceeds and costs are entered in ETB."
                              submitLabel="Execute disposal"
                              action={executeReturnDisposalAction}
                              trigger={<Button size="sm" variant="outline">Execute disposal</Button>}
                              fields={[
                                { name: 'method', label: 'Disposal method', type: 'select', required: true, defaultValue: 'scrap',
                                  options: ['sale','donation','scrap','recycling','other'].map((value) => ({ value, label: value })) },
                                { name: 'evidenceReference', label: 'Execution evidence reference', required: true },
                                { name: 'proceedsAmount', label: 'Proceeds (ETB)', type: 'number', required: true, min: 0, step: 0.01, defaultValue: 0 },
                                { name: 'disposalCosts', label: 'Disposal costs (ETB)', type: 'number', required: true, min: 0, step: 0.01, defaultValue: 0 },
                                { name: 'notes', label: 'Execution notes', type: 'textarea' },
                              ]}
                            />
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </DataCard>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Total returns', value: returns.length },
          { label: 'Under inspection', value: returns.filter((row) => row.status === 'under_inspection').length },
          { label: 'Returned to stock', value: returns.filter((row) => row.status === 'restocked').length },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search returns..."
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: Object.entries(RETURN_STATUS_LABELS).map(([value, label]) => ({ value, label })),
            },
          ]}
        />

        {page.rows.length === 0 ? (
          <EmptyState
            filtered={Boolean(status)}
            title="No returns found"
            description={
              status ? 'Try a different status filter.' : 'Record a return when an employee hands items back.'
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Reference</TableHead>
                  <TableHead>Item</TableHead>
                  <TableHead>Returned by</TableHead>
                  <TableHead className="text-right">Quantity</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Condition</TableHead>
                  <TableHead>Received</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="pl-4 font-mono text-sm">{row.reference}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span className="font-medium">{row.itemName}</span>
                        <span className="font-mono text-xs text-muted-foreground">{row.itemCode}</span>
                      </div>
                    </TableCell>
                    <TableCell>{row.returningName}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatNumber(row.quantity)}{' '}
                      <span className="text-xs text-muted-foreground">{row.unitOfMeasurement}</span>
                    </TableCell>
                    <TableCell>{RETURN_REASON_LABELS[row.reason]}</TableCell>
                    <TableCell>{RETURN_CONDITION_LABELS[row.condition]}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{row.receivedByName}</span>
                        <span className="text-xs text-muted-foreground">{formatDateTime(row.returnedAt)}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Pill tone={STATUS_TONES[row.status]}>{RETURN_STATUS_LABELS[row.status]}</Pill>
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
              noun="returns"
            />
          </>
        )}
      </DataCard>
    </div>
  )
}
