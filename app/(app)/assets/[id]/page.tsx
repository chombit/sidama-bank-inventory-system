import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, ClipboardList, FileWarning, Send, Wrench } from 'lucide-react'
import { PageHeader } from '@/components/data/page-header'
import { DataCard } from '@/components/data/data-card'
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
import { listDepartments } from '@/lib/server/queries'
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format'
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
  reported_missing: 'critical',
  written_off_lost: 'critical',
  disposed: 'neutral',
}

const BLOCKED: AssetStatus[] = ['reported_missing', 'written_off_lost', 'disposed', 'transfer_pending', 'under_maintenance']

export default async function AssetDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission('assets.view', 'assets')
  const { id } = await params
  const asset = await findAsset(id)
  if (!asset) notFound()

  const [history, departments, locations, custodians] = await Promise.all([
    assetHistory(asset.id),
    can(ctx, 'assets.transfer') ? listDepartments(ctx) : Promise.resolve([]),
    can(ctx, 'assets.transfer') ? assetLocationOptions(ctx) : Promise.resolve([]),
    can(ctx, 'assets.transfer') ? assetCustodianOptions(ctx) : Promise.resolve([]),
  ])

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
                  {history.map((event) => (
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
    </div>
  )
}
