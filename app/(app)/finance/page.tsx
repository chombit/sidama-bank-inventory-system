import type { Metadata } from 'next'
import { PageHeader } from '@/components/data/page-header'
import { DataCard } from '@/components/data/data-card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { FinanceActionDialog } from '@/components/forms/finance-workflow-forms'
import {
  approveFinancePolicyAction,
  retireFinancePolicyAction,
  calculateDepreciationAction,
  capitalizePendingAssetAction,
  createFinancePolicyAction,
  createFinancialPeriodAction,
  decideAssetValuationAction,
  exportUnpostedJournalAction,
  lockFinancialPeriodAction,
  postDepreciationRunAction,
  prepareAssetImpairmentAction,
  prepareAssetRevaluationAction,
  reviewAssetDisposalFinancialsAction,
  reverseDepreciationRunAction,
} from '@/app/actions/finance'
import { requirePermission, can } from '@/lib/server/access'
import {
  listAssetFinanceSummary,
  listAssetFinancialTransactions,
  listAssetValuations,
  listDepreciationRuns,
  listDisposalFinancialReview,
  listFinanceJournalExports,
  listFinancePolicies,
  listFinancialPeriods,
  listPendingCapitalizationEvents,
} from '@/lib/server/queries-finance'
import { formatNumber } from '@/lib/format'

export const metadata: Metadata = { title: 'Asset finance' }

const money = (value: number | null) => value === null ? '—' : `ETB ${formatNumber(Number(value))}`

export default async function FinancePage() {
  const ctx = await requirePermission('finance.assets.view', 'finance')
  const [
    assets,
    policies,
    periods,
    runs,
    transactions,
    valuations,
    disposals,
    pendingCapitalizations,
    journalExports,
  ] = await Promise.all([
    listAssetFinanceSummary(),
    listFinancePolicies(),
    listFinancialPeriods(),
    listDepreciationRuns(),
    listAssetFinancialTransactions(),
    listAssetValuations(),
    listDisposalFinancialReview(),
    listPendingCapitalizationEvents(),
    listFinanceJournalExports(),
  ])
  const canManagePolicy = can(ctx, 'finance.policy.manage')
  const canApprovePolicy = can(ctx, 'finance.policy.approve')
  const canDepreciate = can(ctx, 'finance.depreciation.manage')
  const canCapitalize = can(ctx, 'finance.capitalize')
  const canRevalue = can(ctx, 'finance.revaluation.manage')
  const canImpair = can(ctx, 'finance.impairment.manage')
  const canApproveValuation = can(ctx, 'finance.valuation.approve')
  const canReport = can(ctx, 'finance.reports.view')
  const openPeriods = periods.filter((period) => period.status === 'open')
  const activePolicies = policies.filter((policy) => policy.status === 'active' && !policy.demo)
  const capitalizedAssets = assets.filter((asset) => asset.capitalized)
  const depreciationPolicies = activePolicies.filter((policy) =>
    assets.some((asset) => asset.capitalized && asset.policyId === policy.id),
  )
  const transactionTotals = transactions.reduce<Record<string, { count: number; total: number }>>((totals, entry) => {
    const total = totals[entry.transactionType] ?? { count: 0, total: 0 }
    total.count += 1
    total.total += Number(entry.amount)
    totals[entry.transactionType] = total
    return totals
  }, {})

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Fixed asset finance"
        description="Auditable ETB subledger only. No Finance policy is assumed, and demo policies never authorize financial processing."
        actions={canManagePolicy ? (
          <FinanceActionDialog
            action={createFinancePolicyAction}
            title="Prepare a finance policy"
            description="This creates a draft only. An independent Approving Authority must approve it before it can authorize processing."
            submitLabel="Save draft policy"
            buttonLabel="New policy"
            fields={[
              { name: 'name', label: 'Policy name', required: true },
              { name: 'category', label: 'Asset category', hint: 'Leave blank for the default category policy.' },
              {
                name: 'method', label: 'Depreciation method', type: 'select', required: true, defaultValue: 'straight_line',
                options: [{ value: 'straight_line', label: 'Straight line' }, { value: 'declining_balance', label: 'Declining balance' }],
              },
              { name: 'usefulLifeMonths', label: 'Useful life (months)', type: 'number', required: true, min: 1, step: 1 },
              { name: 'residualPercent', label: 'Residual percent', type: 'number', required: true, min: 0, step: 0.01, defaultValue: 0 },
              { name: 'annualRate', label: 'Annual declining-balance rate (%)', type: 'number', min: 0, step: 0.01, defaultValue: 0 },
              {
                name: 'frequency', label: 'Calculation frequency', type: 'select', required: true, defaultValue: 'monthly',
                options: [{ value: 'monthly', label: 'Monthly' }, { value: 'quarterly', label: 'Quarterly' }, { value: 'annual', label: 'Annual' }],
              },
              {
                name: 'startConvention', label: 'Depreciation start convention', type: 'select', required: true, defaultValue: 'same_month',
                options: [{ value: 'same_month', label: 'Same month' }, { value: 'next_month', label: 'Next month' }],
              },
              {
                name: 'capitalizationThreshold', label: 'Capitalization threshold (ETB)', type: 'number', required: true,
                min: 0, step: 0.01, defaultValue: 0,
              },
            ]}
          />
        ) : undefined}
      />

      <DataCard>
        <div className="flex flex-col gap-3 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-medium">Acquisition capitalization queue</h2>
            <p className="text-sm text-muted-foreground">Each asset uses its single linked GRV/acquisition event. Historical values are never inferred.</p>
          </div>
        </div>
        {pendingCapitalizations.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">No pending acquisition capitalization events.</p>
        ) : (
          <Table>
            <TableHeader><TableRow>
              <TableHead className="pl-4">Asset / source</TableHead><TableHead>Category</TableHead>
              <TableHead>Acquisition date</TableHead><TableHead className="text-right">Verified cost</TableHead>
              {canCapitalize && <TableHead className="pr-4 text-right">Action</TableHead>}
            </TableRow></TableHeader>
            <TableBody>{pendingCapitalizations.map((event) => (
              <TableRow key={event.id}>
                <TableCell className="pl-4">
                  <span className="font-medium">{event.assetCode} · {event.assetName}</span>
                  <span className="block text-xs text-muted-foreground">{event.sourceType.toUpperCase()} / {event.sourceId}</span>
                </TableCell>
                <TableCell>{event.category}</TableCell>
                <TableCell>{event.acquisitionDate?.slice(0, 10) ?? '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{money(Number(event.acquisitionCost))}</TableCell>
                {canCapitalize && <TableCell className="pr-4 text-right">
                  <FinanceActionDialog
                    action={capitalizePendingAssetAction}
                    title="Capitalize fixed asset"
                    description="Uses the verified acquisition cost and linked source; this cannot create a duplicate capitalization."
                    submitLabel="Capitalize asset"
                    buttonLabel="Capitalize"
                    hidden={{ id: event.id }}
                  />
                </TableCell>}
              </TableRow>
            ))}</TableBody>
          </Table>
        )}
      </DataCard>

      <DataCard>
        <div className="border-b px-4 py-3">
          <h2 className="font-medium">Finance policies</h2>
          <p className="text-sm text-muted-foreground">Capitalization and depreciation remain blocked until an authorized Finance policy is prepared and independently approved.</p>
        </div>
        {policies.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">No Finance policy has been configured.</p>
        ) : (
          <Table>
            <TableHeader><TableRow>
              <TableHead className="pl-4">Policy</TableHead><TableHead>Category</TableHead><TableHead>Method</TableHead>
              <TableHead>Life / Rate</TableHead><TableHead>Frequency</TableHead><TableHead>Threshold</TableHead>
              <TableHead>Status</TableHead>{canApprovePolicy && <TableHead className="pr-4 text-right">Action</TableHead>}
            </TableRow></TableHeader>
            <TableBody>{policies.map((policy) => (
              <TableRow key={policy.id}>
                <TableCell className="pl-4">
                  <span className="font-medium">{policy.name}</span>
                  <span className="block text-xs text-muted-foreground">Prepared by {policy.preparedByName}</span>
                </TableCell>
                <TableCell>{policy.category ?? 'Default'}</TableCell>
                <TableCell className="capitalize">{policy.method.replaceAll('_', ' ')}</TableCell>
                <TableCell>{policy.method === 'straight_line'
                  ? `${policy.usefulLifeMonths} months`
                  : `${formatNumber(Number(policy.annualRate ?? 0))}% annual`}</TableCell>
                <TableCell className="capitalize">{policy.frequency}</TableCell>
                <TableCell>{money(Number(policy.capitalizationThreshold))}</TableCell>
                <TableCell>{policy.demo ? 'Demo (blocked)' : policy.status}</TableCell>
                {canApprovePolicy && <TableCell className="pr-4 text-right">
                  {!policy.demo && policy.status === 'draft' && (
                    <FinanceActionDialog
                      action={approveFinancePolicyAction}
                      title="Approve Finance policy"
                      description="Approval activates this non-demo policy. The backend prevents the preparer from approving their own policy."
                      submitLabel="Approve policy"
                      buttonLabel="Approve"
                      hidden={{ id: policy.id }}
                    />
                  )}
                  {!policy.demo && policy.status === 'active' && (
                    <FinanceActionDialog
                      action={retireFinancePolicyAction}
                      title="Retire Finance policy"
                      description="A retired policy can no longer authorize capitalization, depreciation, valuation or posting. Historical entries remain intact."
                      submitLabel="Retire policy"
                      buttonLabel="Retire"
                      hidden={{ id: policy.id }}
                    />
                  )}
                  {policy.approvedByName && <span className="text-xs text-muted-foreground">Approved by {policy.approvedByName}</span>}
                </TableCell>}
              </TableRow>
            ))}</TableBody>
          </Table>
        )}
      </DataCard>

      <DataCard>
        <div className="flex flex-col gap-3 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="font-medium">Financial periods</h2><p className="text-sm text-muted-foreground">Posting and valuation actions require a covering open period.</p></div>
          {canManagePolicy && <FinanceActionDialog
            action={createFinancialPeriodAction}
            title="Create financial period"
            submitLabel="Create open period"
            buttonLabel="New period"
            fields={[
              { name: 'label', label: 'Period label', required: true },
              { name: 'periodStart', label: 'Start date', type: 'date', required: true },
              { name: 'periodEnd', label: 'End date', type: 'date', required: true },
            ]}
          />}
        </div>
        {periods.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">No financial periods configured.</p>
        ) : (
          <Table>
            <TableHeader><TableRow>
              <TableHead className="pl-4">Period</TableHead><TableHead>Start</TableHead><TableHead>End</TableHead>
              <TableHead>Status</TableHead><TableHead>Locked by</TableHead>{canApprovePolicy && <TableHead className="pr-4 text-right">Action</TableHead>}
            </TableRow></TableHeader>
            <TableBody>{periods.map((period) => (
              <TableRow key={period.id}>
                <TableCell className="pl-4 font-medium">{period.label}</TableCell>
                <TableCell>{period.periodStart.slice(0, 10)}</TableCell><TableCell>{period.periodEnd.slice(0, 10)}</TableCell>
                <TableCell className="capitalize">{period.status}</TableCell>
                <TableCell>{period.lockedByName ?? '—'}</TableCell>
                {canApprovePolicy && <TableCell className="pr-4 text-right">
                  {period.status === 'open' && <FinanceActionDialog
                    action={lockFinancialPeriodAction}
                    title="Lock financial period"
                    description="A locked period cannot be used for new financial processing."
                    submitLabel="Lock period"
                    buttonLabel="Lock"
                    hidden={{ id: period.id }}
                  />}
                </TableCell>}
              </TableRow>
            ))}</TableBody>
          </Table>
        )}
      </DataCard>

      <DataCard>
        <div className="flex flex-col gap-3 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div><h2 className="font-medium">Depreciation runs</h2><p className="text-sm text-muted-foreground">A draft calculation is not a posting; posted rows remain immutable and are corrected with reversals.</p></div>
          {canDepreciate && <FinanceActionDialog
            action={calculateDepreciationAction}
            title="Calculate depreciation"
            description="Creates a draft run for capitalized assets covered by the selected active, non-demo category policy and open period."
            submitLabel="Prepare draft run"
            buttonLabel="Calculate"
            fields={[
              {
                name: 'policyId', label: 'Active policy', type: 'select', required: true,
                options: depreciationPolicies.map((policy) => ({ value: policy.id, label: `${policy.name} · ${policy.category ?? 'Default'}` })),
              },
              {
                name: 'periodId', label: 'Open period', type: 'select', required: true,
                options: openPeriods.map((period) => ({ value: period.id, label: `${period.label} (${period.periodStart.slice(0, 10)} – ${period.periodEnd.slice(0, 10)})` })),
              },
            ]}
          />}
        </div>
        {runs.length === 0 ? <p className="px-4 py-6 text-sm text-muted-foreground">No depreciation runs.</p> : (
          <Table>
            <TableHeader><TableRow>
              <TableHead className="pl-4">Reference</TableHead><TableHead>Policy / period</TableHead>
              <TableHead>Prepared by</TableHead><TableHead>Entries</TableHead><TableHead className="text-right">Total</TableHead>
              <TableHead>Status</TableHead>{canDepreciate && <TableHead className="pr-4 text-right">Actions</TableHead>}
            </TableRow></TableHeader>
            <TableBody>{runs.map((run) => (
              <TableRow key={run.id}>
                <TableCell className="pl-4 font-mono text-xs">{run.reference}</TableCell>
                <TableCell>{run.policyName}<span className="block text-xs text-muted-foreground">{run.periodStart.slice(0, 10)} – {run.periodEnd.slice(0, 10)}</span></TableCell>
                <TableCell>{run.preparedByName}</TableCell><TableCell>{run.entryCount}</TableCell>
                <TableCell className="text-right tabular-nums">{money(Number(run.totalAmount))}</TableCell>
                <TableCell className="capitalize">{run.status}</TableCell>
                {canDepreciate && <TableCell className="pr-4 text-right"><div className="flex justify-end gap-2">
                  {run.status === 'draft' && <FinanceActionDialog
                    action={postDepreciationRunAction}
                    title="Post depreciation run"
                    description="Posts auditable, immutable subledger entries as UNPOSTED journal rows. No external General Ledger is connected."
                    submitLabel="Post to subledger"
                    buttonLabel="Post"
                    hidden={{ id: run.id }}
                  />}
                  {run.status === 'posted' && <FinanceActionDialog
                    action={reverseDepreciationRunAction}
                    title="Reverse depreciation run"
                    description="Creates immutable reversal transactions in a currently open financial period."
                    submitLabel="Create reversal"
                    buttonLabel="Reverse"
                    hidden={{ id: run.id }}
                    fields={[{ name: 'reason', label: 'Reason for reversal', type: 'textarea', required: true }]}
                  />}
                </div></TableCell>}
              </TableRow>
            ))}</TableBody>
          </Table>
        )}
      </DataCard>

      <DataCard>
        <div className="border-b px-4 py-3">
          <h2 className="font-medium">Asset financial profiles and net book value</h2>
          <p className="text-sm text-muted-foreground">Assets without a verified approved capitalization event have no financial value shown.</p>
        </div>
        <Table>
          <TableHeader><TableRow>
            <TableHead className="pl-4">Asset</TableHead><TableHead>Category</TableHead><TableHead>Policy / method</TableHead>
            <TableHead>Life / start</TableHead><TableHead className="text-right">Acquisition cost</TableHead>
            <TableHead className="text-right">Accumulated depreciation</TableHead><TableHead className="pr-4 text-right">NBV</TableHead>
            {(canRevalue || canImpair) && <TableHead className="pr-4 text-right">Actions</TableHead>}
          </TableRow></TableHeader>
          <TableBody>{assets.map((asset) => (
            <TableRow key={asset.assetId}>
              <TableCell className="pl-4"><span className="font-medium">{asset.assetCode}</span><span className="ml-2 text-muted-foreground">{asset.assetName}</span></TableCell>
              <TableCell>{asset.category}</TableCell>
              <TableCell>{asset.policyName ?? 'Not capitalized'}{asset.method && <span className="block text-xs capitalize text-muted-foreground">{asset.method.replaceAll('_', ' ')}</span>}</TableCell>
              <TableCell>{asset.usefulLifeMonths ? `${asset.usefulLifeMonths} months` : '—'}<span className="block text-xs text-muted-foreground">{asset.depreciationStartDate?.slice(0, 10) ?? '—'}</span></TableCell>
              <TableCell className="text-right tabular-nums">{money(asset.acquisitionCost)}</TableCell>
              <TableCell className="text-right tabular-nums">{asset.capitalized ? money(Number(asset.accumulatedDepreciation)) : '—'}</TableCell>
              <TableCell className="pr-4 text-right tabular-nums">{money(asset.netBookValue)}</TableCell>
              {(canRevalue || canImpair) && <TableCell className="pr-4 text-right"><div className="flex justify-end gap-2">
                {asset.capitalized && canRevalue && <FinanceActionDialog
                  action={prepareAssetRevaluationAction}
                  title={`Prepare revaluation · ${asset.assetCode}`}
                  description="The Approving Authority must independently approve the requested upward or downward adjustment."
                  submitLabel="Prepare revaluation"
                  buttonLabel="Revalue"
                  hidden={{ assetId: asset.assetId }}
                  fields={[
                    { name: 'valuationDate', label: 'Valuation date', type: 'date', required: true },
                    { name: 'newValue', label: 'New carrying value (ETB)', type: 'number', required: true, min: 0, step: 0.01 },
                    { name: 'evidenceReference', label: 'Evidence reference' },
                    { name: 'reason', label: 'Reason', type: 'textarea', required: true },
                  ]}
                />}
                {asset.capitalized && canImpair && <FinanceActionDialog
                  action={prepareAssetImpairmentAction}
                  title={`Prepare impairment · ${asset.assetCode}`}
                  description="The Approving Authority must independently approve the impairment."
                  submitLabel="Prepare impairment"
                  buttonLabel="Impair"
                  hidden={{ assetId: asset.assetId }}
                  fields={[
                    { name: 'assessmentDate', label: 'Assessment date', type: 'date', required: true },
                    { name: 'impairmentAmount', label: 'Impairment amount (ETB)', type: 'number', required: true, min: 0.01, step: 0.01 },
                    { name: 'evidenceReference', label: 'Evidence reference' },
                    { name: 'reason', label: 'Reason', type: 'textarea', required: true },
                  ]}
                />}
              </div></TableCell>}
            </TableRow>
          ))}</TableBody>
        </Table>
      </DataCard>

      <DataCard>
        <div className="border-b px-4 py-3">
          <h2 className="font-medium">Revaluation and impairment approvals</h2>
          <p className="text-sm text-muted-foreground">Preparation is separate from Approving Authority decision; approved changes create UNPOSTED subledger rows.</p>
        </div>
        {valuations.length === 0 ? <p className="px-4 py-6 text-sm text-muted-foreground">No valuation requests.</p> : (
          <Table>
            <TableHeader><TableRow>
              <TableHead className="pl-4">Asset / type</TableHead><TableHead>Date</TableHead><TableHead>Prepared by</TableHead>
              <TableHead className="text-right">Adjustment</TableHead><TableHead>Evidence</TableHead><TableHead>Status</TableHead>
              {canApproveValuation && <TableHead className="pr-4 text-right">Decision</TableHead>}
            </TableRow></TableHeader>
            <TableBody>{valuations.map((valuation) => (
              <TableRow key={`${valuation.kind}-${valuation.id}`}>
                <TableCell className="pl-4"><span className="font-medium">{valuation.assetCode} · {valuation.assetName}</span><span className="block text-xs capitalize text-muted-foreground">{valuation.kind}</span></TableCell>
                <TableCell>{valuation.date.slice(0, 10)}</TableCell><TableCell>{valuation.requestedByName}</TableCell>
                <TableCell className="text-right tabular-nums">{money(Number(valuation.adjustment))}</TableCell>
                <TableCell>{valuation.evidenceReference ?? '—'}</TableCell><TableCell className="capitalize">{valuation.status}</TableCell>
                {canApproveValuation && <TableCell className="pr-4 text-right">
                  {valuation.status === 'pending' && <FinanceActionDialog
                    action={decideAssetValuationAction}
                    title={`Decide ${valuation.kind} request`}
                    description="The requester cannot approve their own valuation. Approval is blocked if the effective financial period is locked."
                    submitLabel="Record decision"
                    buttonLabel="Review"
                    hidden={{ id: valuation.id, kind: valuation.kind }}
                    fields={[
                      {
                        name: 'decision', label: 'Decision', type: 'select', required: true,
                        options: [{ value: 'approved', label: 'Approve' }, { value: 'rejected', label: 'Reject' }],
                      },
                      { name: 'comments', label: 'Decision comments', type: 'textarea', required: true },
                    ]}
                  />}
                </TableCell>}
              </TableRow>
            ))}</TableBody>
          </Table>
        )}
      </DataCard>

      <DataCard>
        <div className="border-b px-4 py-3">
          <h2 className="font-medium">Executed disposal financial review</h2>
          <p className="text-sm text-muted-foreground">Manual proceeds less disposal costs less NBV. Historical non-capitalized assets are recorded without invented values; tax treatment is excluded.</p>
        </div>
        {disposals.length === 0 ? <p className="px-4 py-6 text-sm text-muted-foreground">No executed disposals.</p> : (
          <Table>
            <TableHeader><TableRow>
              <TableHead className="pl-4">Reference / asset</TableHead><TableHead>Executed</TableHead>
              <TableHead className="text-right">Proceeds</TableHead><TableHead className="text-right">Costs</TableHead>
              <TableHead className="text-right">NBV</TableHead><TableHead className="text-right">Gain / loss</TableHead>
              <TableHead>Status</TableHead>{canCapitalize && <TableHead className="pr-4 text-right">Action</TableHead>}
            </TableRow></TableHeader>
            <TableBody>{disposals.map((disposal) => (
              <TableRow key={disposal.id}>
                <TableCell className="pl-4"><span className="font-medium">{disposal.reference}</span><span className="block text-xs text-muted-foreground">{disposal.assetCode} · {disposal.assetName}</span></TableCell>
                <TableCell>{disposal.disposedAt.slice(0, 10)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(Number(disposal.proceedsAmount))}</TableCell>
                <TableCell className="text-right tabular-nums">{money(Number(disposal.disposalCosts))}</TableCell>
                <TableCell className="text-right tabular-nums">{money(disposal.netBookValue)}</TableCell>
                <TableCell className="text-right tabular-nums">{money(disposal.gainLoss)}</TableCell>
                <TableCell className="capitalize">{disposal.financialStatus.replaceAll('_', ' ')}</TableCell>
                {canCapitalize && <TableCell className="pr-4 text-right">
                  {disposal.financialStatus === 'pending' && <FinanceActionDialog
                    action={reviewAssetDisposalFinancialsAction}
                    title={`Review disposal · ${disposal.reference}`}
                    description={disposal.capitalized
                      ? 'This creates an auditable financial subledger entry in the open disposal period.'
                      : 'No approved capitalization exists. The review will record the asset as not capitalized without creating values.'}
                    submitLabel="Record financial review"
                    buttonLabel="Review"
                    hidden={{ id: disposal.id }}
                  />}
                </TableCell>}
              </TableRow>
            ))}</TableBody>
          </Table>
        )}
      </DataCard>

      {canReport && <>
        <DataCard>
          <div className="flex flex-col gap-3 border-b px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div><h2 className="font-medium">Subledger transaction history</h2><p className="text-sm text-muted-foreground">Journal state is always UNPOSTED/exported; no GL integration is configured.</p></div>
            {can(ctx, 'reports.export') && <FinanceActionDialog
              action={exportUnpostedJournalAction}
              title="Export UNPOSTED journal"
              description="Creates an auditable journal batch and downloads its JSON rows. This export does not post to a General Ledger."
              submitLabel="Create and download export"
              buttonLabel="Export UNPOSTED"
              fields={[
                { name: 'periodStart', label: 'From date', type: 'date' },
                { name: 'periodEnd', label: 'Through date', type: 'date' },
              ]}
            />}
          </div>
          {transactions.length === 0 ? <p className="px-4 py-6 text-sm text-muted-foreground">No subledger transactions.</p> : (
            <Table>
              <TableHeader><TableRow>
                <TableHead className="pl-4">Date / asset</TableHead><TableHead>Type / source</TableHead>
                <TableHead>Description</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Status</TableHead>
              </TableRow></TableHeader>
              <TableBody>{transactions.map((entry) => (
                <TableRow key={entry.id}>
                  <TableCell className="pl-4">{entry.effectiveDate.slice(0, 10)}<span className="block text-xs text-muted-foreground">{entry.assetCode} · {entry.assetName}</span></TableCell>
                  <TableCell>{entry.transactionType}<span className="block text-xs text-muted-foreground">{entry.sourceType} / {entry.sourceId}</span></TableCell>
                  <TableCell className="max-w-sm truncate" title={entry.description}>{entry.description}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(Number(entry.amount))}</TableCell>
                  <TableCell className="capitalize">{entry.glStatus}</TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          )}
        </DataCard>

        <DataCard>
          <div className="border-b px-4 py-3">
            <h2 className="font-medium">Financial reports and journal exports</h2>
            <p className="text-sm text-muted-foreground">ETB totals from the auditable asset subledger; export files remain explicitly UNPOSTED.</p>
          </div>
          <div className="grid gap-4 p-4 sm:grid-cols-2">
            <div className="rounded-lg border p-4">
              <h3 className="text-sm font-medium">Transaction totals</h3>
              {Object.entries(transactionTotals).map(([type, totals]) => (
                <div key={type} className="mt-2 flex justify-between text-sm">
                  <span>{type} ({totals.count})</span>
                  <span className="tabular-nums">{money(totals.total)}</span>
                </div>
              ))}
              <p className="mt-3 border-t pt-2 text-xs text-muted-foreground">{transactions.length} transaction(s) in the subledger.</p>
            </div>
            <div className="rounded-lg border p-4">
              <h3 className="text-sm font-medium">Journal exports</h3>
              {journalExports.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No journal exports.</p> : journalExports.map((entry) => (
                <div key={entry.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 border-b pb-2 text-sm last:border-0">
                  <span><span className="font-mono text-xs">{entry.reference}</span><span className="block text-xs text-muted-foreground">{entry.transactionCount} rows · {entry.exportedByName} · {entry.exportedAt.slice(0, 10)}</span></span>
                  <span className="flex items-center gap-2">
                    <span className="text-xs uppercase">{entry.status.replaceAll('_', ' ')}</span>
                    <a className="text-primary underline underline-offset-2" href={`/api/finance/journal-exports/${entry.id}`}>Download</a>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </DataCard>
      </>}

      {!canReport && <p className="text-sm text-muted-foreground">You do not have permission to view financial reports or export journal rows.</p>}

      {capitalizedAssets.length === 0 && <p className="text-xs text-muted-foreground">No assets currently have an approved financial profile.</p>}
      {activePolicies.length === 0 && <p className="text-xs text-muted-foreground">No approved non-demo policy is active; financial processing remains blocked.</p>}
    </div>
  )
}
