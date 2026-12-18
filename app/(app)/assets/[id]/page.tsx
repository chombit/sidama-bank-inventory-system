import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, ClipboardList, FileWarning, Send, Wrench } from 'lucide-react'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { DetailTabs } from '@/components/data/detail-tabs'
import { Pagination } from '@/components/data/pagination'
import { Pill, type Tone } from '@/components/data/status-badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  AssetTransferForm,
  DisposalRequestForm,
  LossReportForm,
  MaintenanceReportForm,
} from '@/components/forms/asset-forms'
import { can, requirePermission } from '@/lib/server/access'
import { assetCustodianOptions, assetHistory, assetLocationOptions, findAsset } from '@/lib/server/queries-assets'
import {
  assetAuditTrail,
  assetDisposalHistory,
  assetFinanceDocuments,
  assetGivDocuments,
  assetLossHistory,
  assetMaintenanceHistory,
  assetSerialRecords,
  assetTransferHistory,
} from '@/lib/server/queries-asset-details'
import { listDepartments } from '@/lib/server/queries'
import { paginate, param, type SearchParams } from '@/lib/list-params'
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/format'
import {
  ASSET_CONDITION_LABELS,
  ASSET_STATUS_LABELS,
  type AssetStatus,
} from '@/lib/types'

export const metadata: Metadata = { title: 'Asset details' }

const STATUS_TONES: Record<AssetStatus, Tone> = {
  in_stock: 'neutral',
  assigned: 'success',
  transfer_pending: 'info',
  under_maintenance: 'warning',
  pending_inspection: 'warning',
  pending_disposal: 'warning',
  reported_missing: 'critical',
  written_off_lost: 'critical',
  disposed: 'neutral',
  pending_acknowledgement: 'warning',
}

const BLOCKED: AssetStatus[] = [
  'reported_missing',
  'written_off_lost',
  'disposed',
  'transfer_pending',
  'under_maintenance',
  'pending_acknowledgement',
]

function jsonSummary(value: unknown) {
  if (value == null) return '—'
  if (typeof value !== 'object') return String(value)
  const record = value as Record<string, unknown>
  const parts = ['status', 'decision', 'reference', 'quantity', 'amount', 'custodian', 'acknowledgementReference']
    .filter((key) => record[key] != null)
    .map((key) => `${key}: ${String(record[key])}`)
  return parts.length ? parts.join(' · ') : JSON.stringify(record).slice(0, 240)
}

function statusOf(value: unknown) {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const status = record.status ?? record.decision
  return status == null ? null : String(status)
}

export default async function AssetDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: SearchParams
}) {
  const ctx = await requirePermission('assets.view', 'assets')
  const { id } = await params
  const sp = await searchParams
  const asset = await findAsset(id)
  if (!asset) notFound()

  // Match the register's scope rules on direct URL access too.
  const inScope = can(ctx, 'scope.all_branches')
    ? true
    : can(ctx, 'scope.department')
      ? asset.departmentId === ctx.user.departmentId
      : asset.branchId === ctx.user.branchId
  if (!inScope) notFound()

  const [history, transfers, maintenance, disposals, losses, auditTrail, givDocuments, financeDocuments, serialRecords, departments, locations, custodians] =
    await Promise.all([
      assetHistory(asset.id),
      assetTransferHistory(asset.id),
      assetMaintenanceHistory(asset.id),
      assetDisposalHistory(asset.id),
      assetLossHistory(asset.id),
      assetAuditTrail(asset.id),
      assetGivDocuments(asset.id),
      assetFinanceDocuments(asset.id),
      assetSerialRecords(asset.id),
      can(ctx, 'assets.transfer') ? listDepartments(ctx) : Promise.resolve([]),
      can(ctx, 'assets.transfer') ? assetLocationOptions(ctx) : Promise.resolve([]),
      can(ctx, 'assets.transfer') ? assetCustodianOptions(ctx) : Promise.resolve([]),
    ])

  const eventPage = paginate(history, param(sp, 'eventPage'))
  const transferPage = paginate(transfers, param(sp, 'transferPage'))
  const maintenancePage = paginate(maintenance, param(sp, 'maintenancePage'))
  const disposalPage = paginate(disposals, param(sp, 'disposalPage'))
  const lossPage = paginate(losses, param(sp, 'lossPage'))
  const auditPage = paginate(auditTrail, param(sp, 'auditPage'))

  const blocked = BLOCKED.includes(asset.status)
  const transferable = can(ctx, 'assets.transfer') && !blocked
  const branchDepartments = departments.filter((department) => department.branchId === asset.branchId)
  const branchLocations = locations.filter((location) => location.branchId === asset.branchId)
  const branchCustodians = custodians.filter((user) => user.branchId === asset.branchId)

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/assets" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Fixed asset register
        </Link>
      </div>

      <PageHeader
        title={`${asset.assetCode} — ${asset.name}`}
        description={`${asset.category}${asset.makeModel ? ` · ${asset.makeModel}` : ''}${asset.serialNumber ? ` · S/N ${asset.serialNumber}` : ''}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {transferable && (
              <AssetTransferForm
                assets={[asset]}
                departments={branchDepartments.map((department) => ({ id: department.id, name: department.name }))}
                locations={branchLocations.map((location) => ({ id: location.id, name: location.name }))}
                users={branchCustodians.map((user) => ({ id: user.id, fullName: user.fullName }))}
                trigger={
                  <Button variant="outline">
                    <Send aria-hidden="true" />
                    Transfer
                  </Button>
                }
              />
            )}
            {!blocked && (
              <MaintenanceReportForm
                assets={[asset]}
                trigger={
                  <Button variant="outline">
                    <Wrench aria-hidden="true" />
                    Report fault
                  </Button>
                }
              />
            )}
            {!blocked && (
              <LossReportForm
                assets={[asset]}
                trigger={
                  <Button variant="outline">
                    <FileWarning aria-hidden="true" />
                    Report loss
                  </Button>
                }
              />
            )}
            {can(ctx, 'assets.dispose') && !blocked && (
              <DisposalRequestForm
                assets={[asset]}
                trigger={
                  <Button variant="outline">
                    <ClipboardList aria-hidden="true" />
                    Request disposal
                  </Button>
                }
              />
            )}
          </div>
        }
      />
      <DetailTabs basePath={`/assets/${asset.id}`} active="overview" />

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="xl:col-span-2" aria-labelledby="history-heading">
          <DataCard>
            <div className="border-b px-4 py-3">
              <h2 id="history-heading" className="font-medium">
                Custody and lifecycle history
              </h2>
              <p className="text-sm text-muted-foreground">Append-only record of every movement and decision.</p>
            </div>
            {history.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">No lifecycle events recorded.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Event</TableHead>
                    <TableHead>Held by</TableHead>
                    <TableHead>Department / location</TableHead>
                    <TableHead>Condition</TableHead>
                    <TableHead>Performed</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {eventPage.rows.map((event) => (
                    <TableRow key={event.id}>
                      <TableCell className="pl-4">
                        <div className="flex flex-col">
                          <span className="capitalize">{event.eventType.replaceAll('_', ' ')}</span>
                          {event.acknowledgementReference && (
                            <span className="text-xs text-muted-foreground">
                              Ack. {event.acknowledgementReference}
                            </span>
                          )}
                          {event.details && <span className="text-xs text-muted-foreground">{event.details}</span>}
                        </div>
                      </TableCell>
                      <TableCell>
                        {event.toName ?? event.fromName ?? '—'}
                        {event.fromName && event.toName && event.fromName !== event.toName && (
                          <span className="block text-xs text-muted-foreground">from {event.fromName}</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <span>{event.departmentName ?? '—'}</span>
                          <span className="text-xs text-muted-foreground">{event.locationName ?? ''}</span>
                        </div>
                      </TableCell>
                      <TableCell>{event.conditionStatus ? ASSET_CONDITION_LABELS[event.conditionStatus] : '—'}</TableCell>
                      <TableCell>
                        <div className="flex flex-col">
                          <span>{event.performedByName}</span>
                          <span className="text-xs text-muted-foreground">{formatDateTime(event.performedAt)}</span>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {history.length > 0 && <Pagination {...eventPage} paramKey="eventPage" noun="asset events" />}
          </DataCard>
        </section>

        <section aria-labelledby="details-heading">
          <DataCard>
            <div className="border-b px-4 py-3">
              <h2 id="details-heading" className="font-medium">
                Asset details
              </h2>
            </div>
            <dl className="divide-y text-sm">
              {[
                { label: 'Status', value: <Pill tone={STATUS_TONES[asset.status]}>{ASSET_STATUS_LABELS[asset.status]}</Pill> },
                { label: 'Condition', value: ASSET_CONDITION_LABELS[asset.conditionStatus] },
                { label: 'Custodian', value: asset.custodianName ?? 'Store custody' },
                ...(asset.status === 'pending_acknowledgement'
                  ? [
                      { label: 'Assignment', value: 'Pending employee acknowledgement' },
                      { label: 'Assigned by', value: asset.custodyAssignedByName ?? '—' },
                      { label: 'Assigned at', value: asset.custodyAssignedAt ? formatDateTime(asset.custodyAssignedAt) : '—' },
                      { label: 'Assignment reason', value: asset.custodyAssignmentReason ?? '—' },
                      { label: 'Assignment reference', value: asset.custodyAssignmentReference ?? '—' },
                    ]
                  : []),
                ...(asset.custodyAcknowledgedAt
                  ? [
                      { label: 'Acknowledged by', value: asset.custodyAcknowledgedByName ?? '—' },
                      { label: 'Acknowledged at', value: formatDateTime(asset.custodyAcknowledgedAt) },
                      { label: 'Acknowledgement reference', value: asset.custodyAcknowledgementReference ?? '—' },
                    ]
                  : []),
                { label: 'Department', value: asset.departmentName ?? '—' },
                { label: 'Location', value: asset.locationName ?? '—' },
                { label: 'Acquired', value: asset.acquisitionDate ? formatDate(asset.acquisitionDate) : '—' },
                { label: 'Acquisition cost', value: formatCurrency(asset.acquisitionCost) },
                { label: 'Source GRV', value: asset.grvNumber ?? '—' },
                { label: 'Catalogue item', value: asset.itemCode ?? '—' },
                { label: 'Registered by', value: `${asset.createdByName} on ${formatDate(asset.createdAt)}` },
              ].map((row) => (
                <div key={row.label} className="flex items-start justify-between gap-3 px-4 py-2.5">
                  <dt className="text-muted-foreground">{row.label}</dt>
                  <dd className="text-right">{row.value}</dd>
                </div>
              ))}
              {asset.notes && (
                <div className="px-4 py-2.5">
                  <dt className="text-muted-foreground">Notes</dt>
                  <dd className="mt-1">{asset.notes}</dd>
                </div>
              )}
            </dl>
          </DataCard>
        </section>
      </div>

      <div className="flex flex-col gap-6">
        <section>
          <DataCard>
            <div className="border-b px-4 py-3">
              <h2 className="font-medium">Related documents</h2>
              <p className="text-sm text-muted-foreground">References already stored against this asset. No document is invented when the database has none.</p>
            </div>
            {!asset.grvId && !asset.itemId && givDocuments.length === 0 && financeDocuments.length === 0 ? (
              <EmptyState title="No related documents recorded" />
            ) : (
              <ul className="divide-y text-sm">
                {asset.grvId && (
                  <li className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span>Goods Receiving Voucher</span>
                    <Link href={`/grv/${asset.grvId}`} className="font-mono text-brand hover:underline">{asset.grvNumber}</Link>
                  </li>
                )}
                {asset.itemId && (
                  <li className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span>Catalogue item</span>
                    <Link href={`/items/${asset.itemId}`} className="font-mono text-brand hover:underline">{asset.itemCode}</Link>
                  </li>
                )}
                {givDocuments.map((document) => (
                  <li key={document.givId} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <span>Goods Issue Voucher {document.requestReference ? `· ${document.requestReference}` : ''}</span>
                    <Link href={`/giv/${document.givId}`} className="font-mono text-brand hover:underline">{document.givNumber}</Link>
                  </li>
                ))}
                {financeDocuments.map((document) => (
                  <li key={`${document.kind}-${document.reference}`} className="flex items-start justify-between gap-3 px-4 py-2.5">
                    <span>
                      {document.kind}
                      {document.description ? <span className="block text-xs text-muted-foreground">{document.description}</span> : null}
                    </span>
                    <span className="text-right text-xs">
                      <span className="block font-mono">{document.reference}</span>
                      <span className="text-muted-foreground">
                        {document.status}
                        {document.amount != null ? ` · ${formatCurrency(Number(document.amount))}` : ''}
                        {document.date ? ` · ${formatDate(document.date)}` : ''}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </DataCard>
        </section>

        <section>
          <DataCard>
            <div className="border-b px-4 py-3">
              <h2 className="font-medium">Serial records</h2>
              <p className="text-sm text-muted-foreground">Individual serial custody linked to this asset’s serial number.</p>
            </div>
            {serialRecords.length === 0 ? (
              <EmptyState title="No matching serial record" description="The asset has no serial number, or no serial register row matches it." />
            ) : (
              <Table>
                <TableHeader><TableRow><TableHead className="pl-4">Serial</TableHead><TableHead>Status</TableHead><TableHead>Custodian / location</TableHead><TableHead>Dates</TableHead><TableHead className="pr-4">Documents / notes</TableHead></TableRow></TableHeader>
                <TableBody>
                  {serialRecords.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="pl-4 font-mono text-xs">{row.serialNumber}</TableCell>
                      <TableCell>{row.status}</TableCell>
                      <TableCell className="text-xs">{row.currentUserName ?? '—'}<span className="block text-muted-foreground">{row.currentLocationName ?? 'No location'}</span></TableCell>
                      <TableCell className="text-xs">Issued: {row.issueDate ? formatDate(row.issueDate) : '—'}</TableCell>
                      <TableCell className="pr-4 text-xs">GRV: {row.grvId ?? '—'}<span className="block">GIV: {row.givId ?? '—'}</span>{row.notes && <span className="block text-muted-foreground">{row.notes}</span>}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </DataCard>
        </section>

        <section>
          <DataCard>
            <div className="border-b px-4 py-3"><h2 className="font-medium">Transfer history</h2><p className="text-sm text-muted-foreground">Custody transfers requested, approved and received for this asset.</p></div>
            {transfers.length === 0 ? <EmptyState title="No transfers recorded" /> : (
              <>
                <Table>
                  <TableHeader><TableRow><TableHead className="pl-4">Reference / status</TableHead><TableHead>From → to</TableHead><TableHead>Department / location</TableHead><TableHead>Timeline</TableHead><TableHead className="pr-4">Acknowledgement / comments</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {transferPage.rows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="pl-4 text-xs"><span className="font-mono">{row.reference}</span><span className="block text-muted-foreground">{row.status.replaceAll('_', ' ')}</span></TableCell>
                        <TableCell className="text-xs">{row.fromName ?? 'Store'} → {row.toName}{row.toEmployeeNumber && <span className="block text-muted-foreground">{row.toEmployeeNumber}</span>}</TableCell>
                        <TableCell className="text-xs">{row.fromDepartmentName ?? '—'} → {row.toDepartmentName}<span className="block text-muted-foreground">{row.toLocationName ?? 'No location'}</span></TableCell>
                        <TableCell className="text-xs">Requested {formatDateTime(row.initiatedAt)} by {row.initiatedByName}{row.receivingApprovedAt && <span className="block">Approved {formatDateTime(row.receivingApprovedAt)} by {row.receivingApprovedByName}</span>}{row.receivedAt && <span className="block">Received {formatDateTime(row.receivedAt)} by {row.receivedByName}</span>}</TableCell>
                        <TableCell className="pr-4 max-w-xs text-xs">{row.acknowledgementReference ?? 'No acknowledgement'}<span className="block text-muted-foreground">{row.reason}</span>{row.decisionComments && <span className="block text-muted-foreground">{row.decisionComments}</span>}{row.notes && <span className="block text-muted-foreground">{row.notes}</span>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Pagination {...transferPage} paramKey="transferPage" noun="transfers" />
              </>
            )}
          </DataCard>
        </section>

        <section>
          <DataCard>
            <div className="border-b px-4 py-3"><h2 className="font-medium">Maintenance and repair history</h2><p className="text-sm text-muted-foreground">Faults, approvals, repair costs and reinspection.</p></div>
            {maintenance.length === 0 ? <EmptyState title="No maintenance records" /> : (
              <>
                <Table>
                  <TableHeader><TableRow><TableHead className="pl-4">Reference / status</TableHead><TableHead>Reported</TableHead><TableHead>Fault / diagnosis</TableHead><TableHead>Route / vendor</TableHead><TableHead className="text-right">Costs</TableHead><TableHead className="pr-4">Approval / completion</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {maintenancePage.rows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="pl-4 text-xs"><span className="font-mono">{row.reference}</span><span className="block text-muted-foreground">{row.status.replaceAll('_', ' ')}</span></TableCell>
                        <TableCell className="text-xs">{row.reportedByName}<span className="block text-muted-foreground">{formatDateTime(row.reportedAt)}</span></TableCell>
                        <TableCell className="max-w-xs text-xs">{row.faultDescription}{row.diagnosis && <span className="block text-muted-foreground">{row.diagnosis}</span>}</TableCell>
                        <TableCell className="text-xs">{row.route ?? '—'}<span className="block text-muted-foreground">{row.vendor ?? 'No vendor'}</span></TableCell>
                        <TableCell className="text-right text-xs tabular-nums">Est. {formatCurrency(Number(row.estimatedCost))}<span className="block">Repair {formatCurrency(Number(row.repairCost))}</span></TableCell>
                        <TableCell className="pr-4 text-xs">{row.approvedByName ? `${row.approvedByName} · ${row.approvedAt ? formatDateTime(row.approvedAt) : ''}` : 'Not approved'}{row.completedAt && <span className="block text-muted-foreground">Completed {formatDateTime(row.completedAt)} by {row.completedByName}</span>}{row.acknowledgementReference && <span className="block font-mono text-muted-foreground">{row.acknowledgementReference}</span>}{row.notes && <span className="block text-muted-foreground">{row.notes}</span>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Pagination {...maintenancePage} paramKey="maintenancePage" noun="maintenance records" />
              </>
            )}
          </DataCard>
        </section>

        <section>
          <DataCard>
            <div className="border-b px-4 py-3"><h2 className="font-medium">Disposal history</h2><p className="text-sm text-muted-foreground">Disposal requests, approval and execution evidence.</p></div>
            {disposals.length === 0 ? <EmptyState title="No disposal records" /> : (
              <>
                <Table>
                  <TableHeader><TableRow><TableHead className="pl-4">Reference / status</TableHead><TableHead>Requested</TableHead><TableHead>Reason / inspection</TableHead><TableHead>Method</TableHead><TableHead className="pr-4">Decision / execution</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {disposalPage.rows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="pl-4 text-xs"><span className="font-mono">{row.reference}</span><span className="block text-muted-foreground">{row.status}</span></TableCell>
                        <TableCell className="text-xs">{row.requestedByName}<span className="block text-muted-foreground">{formatDateTime(row.requestedAt)}</span></TableCell>
                        <TableCell className="max-w-xs text-xs">{row.reason}{row.inspectionResults && <span className="block text-muted-foreground">{row.inspectionResults}</span>}</TableCell>
                        <TableCell className="text-xs">Proposed: {row.proposedMethod}<span className="block">Final: {row.method ?? '—'}</span></TableCell>
                        <TableCell className="pr-4 text-xs">{row.decidedByName ? `${row.decidedByName} · ${row.decidedAt ? formatDateTime(row.decidedAt) : ''}` : 'Pending'}<span className="block text-muted-foreground">{row.decisionComments}</span>{row.disposedAt && <span className="block">Disposed {formatDateTime(row.disposedAt)} by {row.disposedByName}</span>}{row.evidenceReference && <span className="block font-mono text-muted-foreground">{row.evidenceReference}</span>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Pagination {...disposalPage} paramKey="disposalPage" noun="disposals" />
              </>
            )}
          </DataCard>
        </section>

        <section>
          <DataCard>
            <div className="border-b px-4 py-3"><h2 className="font-medium">Loss and missing history</h2><p className="text-sm text-muted-foreground">Reported losses, investigations and decisions.</p></div>
            {losses.length === 0 ? <EmptyState title="No loss records" /> : (
              <>
                <Table>
                  <TableHeader><TableRow><TableHead className="pl-4">Reference / status</TableHead><TableHead>Type / reported</TableHead><TableHead>Circumstances / findings</TableHead><TableHead className="pr-4">Decision</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {lossPage.rows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="pl-4 text-xs"><span className="font-mono">{row.reference}</span><span className="block text-muted-foreground">{row.status}</span></TableCell>
                        <TableCell className="text-xs">{row.lossType}<span className="block text-muted-foreground">{row.reportedByName} · {formatDateTime(row.reportedAt)}</span></TableCell>
                        <TableCell className="max-w-xs text-xs">{row.circumstances}{row.investigationFindings && <span className="block text-muted-foreground">{row.investigationFindings}</span>}{row.responsibleParty && <span className="block">Responsible: {row.responsibleParty}</span>}</TableCell>
                        <TableCell className="pr-4 text-xs">{row.decidedByName ?? 'Pending'}<span className="block text-muted-foreground">{row.decidedAt ? formatDateTime(row.decidedAt) : ''}</span>{row.decisionReference && <span className="block font-mono text-muted-foreground">{row.decisionReference}</span>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Pagination {...lossPage} paramKey="lossPage" noun="loss records" />
              </>
            )}
          </DataCard>
        </section>

        <section>
          <DataCard>
            <div className="border-b px-4 py-3"><h2 className="font-medium">Audit trail</h2><p className="text-sm text-muted-foreground">Application audit events for this asset and its transfer, maintenance, disposal and loss records.</p></div>
            {auditTrail.length === 0 ? <EmptyState title="No audit events recorded" /> : (
              <>
                <Table>
                  <TableHeader><TableRow><TableHead className="pl-4">Time / user</TableHead><TableHead>Action / entity</TableHead><TableHead>Previous → new</TableHead><TableHead className="pr-4">Details / IP</TableHead></TableRow></TableHeader>
                  <TableBody>
                    {auditPage.rows.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="pl-4 text-xs">{formatDateTime(row.timestamp)}<span className="block text-muted-foreground">{row.username ?? 'system'}</span></TableCell>
                        <TableCell className="text-xs">{row.action}<span className="block font-mono text-muted-foreground">{row.entityType} · {row.entityId ?? '—'}</span></TableCell>
                        <TableCell className="text-xs">{statusOf(row.oldValue) ?? '—'} → {statusOf(row.newValue) ?? '—'}</TableCell>
                        <TableCell className="pr-4 max-w-md text-xs"><span className="block text-muted-foreground">{jsonSummary(row.oldValue)}</span><span className="block">{jsonSummary(row.newValue)}</span>{row.ipAddress && <span className="block font-mono text-muted-foreground">{row.ipAddress}</span>}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Pagination {...auditPage} paramKey="auditPage" noun="audit events" />
              </>
            )}
          </DataCard>
        </section>
      </div>
    </div>
  )
}
