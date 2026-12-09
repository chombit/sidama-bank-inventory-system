import type { Metadata } from 'next'
import Link from 'next/link'
import { Check, Wrench, X } from 'lucide-react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { Pill, type Tone } from '@/components/data/status-badge'
import { CreateTrigger } from '@/components/data/triggers'
import {
  DecisionButtons,
  MaintenanceAdvanceForm,
  MaintenanceReportForm,
  MaintenanceReviewForm,
} from '@/components/forms/asset-forms'
import { decideMaintenanceAction } from '@/app/actions/assets'
import { can, requirePermission } from '@/lib/server/access'
import { MAINTENANCE_APPROVAL_THRESHOLD, listAssetMaintenance } from '@/lib/server/queries-asset-maintenance'
import { listAssets } from '@/lib/server/queries-assets'
import { formatCurrency, formatDateTime } from '@/lib/format'
import { paginate, param, type SearchParams } from '@/lib/list-params'
import { MAINTENANCE_ROUTE_LABELS, MAINTENANCE_STATUS_LABELS, type MaintenanceStatus } from '@/lib/types'

export const metadata: Metadata = { title: 'Asset maintenance' }

const STATUS_TONES: Record<MaintenanceStatus, Tone> = {
  requested: 'info',
  pending_authority: 'warning',
  approved: 'info',
  in_repair: 'warning',
  repaired: 'success',
  returned: 'success',
  unrepairable: 'critical',
  rejected: 'critical',
}

export default async function MaintenancePage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('assets.view', 'asset_maintenance')
  const canMaintain = can(ctx, 'assets.maintenance')
  const canApprove = ctx.user.roleId === 'approving_authority'

  const params = await searchParams
  const status = param(params, 'status')
  const search = param(params, 'q')
  const [records, assets] = await Promise.all([
    listAssetMaintenance(ctx, { status, search }),
    canMaintain ? listAssets(ctx) : Promise.resolve([]),
  ])

  const reportable = assets.filter(
    (asset) => !['reported_missing', 'written_off_lost', 'disposed', 'transfer_pending', 'under_maintenance'].includes(asset.status),
  )
  const page = paginate(records, param(params, 'page'), 10)
  const pendingAuthority = records.filter((row) => row.status === 'pending_authority').length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Asset maintenance"
        description={`Fault reporting, diagnosis and repair. Repairs above ${formatCurrency(MAINTENANCE_APPROVAL_THRESHOLD)} need Approving Authority clearance.`}
        actions={
          reportable.length > 0 && (
            <MaintenanceReportForm assets={reportable} trigger={<CreateTrigger label="Report fault" />} />
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Maintenance requests', value: records.length },
          { label: 'Awaiting authority', value: pendingAuthority },
          { label: 'In repair', value: records.filter((row) => row.status === 'in_repair').length },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search repairs, assets or reporters..."
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: Object.entries(MAINTENANCE_STATUS_LABELS).map(([value, label]) => ({ value, label })),
            },
          ]}
        />

        {page.rows.length === 0 ? (
          <EmptyState
            filtered={Boolean(status || search)}
            title="No maintenance requests found"
            description={
              status || search
                ? 'Try a different search or filter.'
                : 'Report a fault from an asset record to start the repair workflow.'
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Reference</TableHead>
                  <TableHead>Asset</TableHead>
                  <TableHead>Fault</TableHead>
                  <TableHead>Route</TableHead>
                  <TableHead className="text-right">Estimated cost</TableHead>
                  <TableHead>Reported</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-64 pr-4">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="pl-4 font-mono text-sm">{row.reference}</TableCell>
                    <TableCell>
                      <Link href={`/assets/${row.assetId}`} className="flex flex-col hover:underline">
                        <span className="font-medium">{row.assetName}</span>
                        <span className="font-mono text-xs text-muted-foreground">{row.assetCode}</span>
                      </Link>
                    </TableCell>
                    <TableCell className="max-w-64">
                      <p className="truncate">{row.faultDescription}</p>
                      {row.diagnosis && <p className="truncate text-xs text-muted-foreground">{row.diagnosis}</p>}
                    </TableCell>
                    <TableCell>{row.route ? MAINTENANCE_ROUTE_LABELS[row.route] : '—'}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrency(row.estimatedCost)}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{row.reportedByName}</span>
                        <span className="text-xs text-muted-foreground">{formatDateTime(row.reportedAt)}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Pill tone={STATUS_TONES[row.status]}>{MAINTENANCE_STATUS_LABELS[row.status]}</Pill>
                    </TableCell>
                    <TableCell className="pr-4">
                      <div className="flex flex-wrap items-center gap-2">
                        {canMaintain && row.status === 'requested' && (
                          <MaintenanceReviewForm
                            id={row.id}
                            trigger={
                              <Button variant="outline" size="sm">
                                <Wrench aria-hidden="true" />
                                Review
                              </Button>
                            }
                          />
                        )}
                        {canApprove && row.status === 'pending_authority' && (
                          <DecisionButtons action={decideMaintenanceAction} id={row.id} />
                        )}
                        {canMaintain && row.status === 'approved' && (
                          <MaintenanceAdvanceForm
                            id={row.id}
                            status="in_repair"
                            trigger={
                              <Button size="sm" variant="outline">
                                <Check aria-hidden="true" />
                                Start repair
                              </Button>
                            }
                          />
                        )}
                        {canMaintain && row.status === 'in_repair' && (
                          <>
                            <MaintenanceAdvanceForm
                              id={row.id}
                              status="repaired"
                              trigger={
                                <Button size="sm">
                                  <Check aria-hidden="true" />
                                  Repaired
                                </Button>
                              }
                            />
                            <MaintenanceAdvanceForm
                              id={row.id}
                              status="unrepairable"
                              trigger={
                                <Button size="sm" variant="outline">
                                  <X aria-hidden="true" />
                                  Unrepairable
                                </Button>
                              }
                            />
                          </>
                        )}
                        {canMaintain && row.status === 'repaired' && (
                          <MaintenanceAdvanceForm
                            id={row.id}
                            status="returned"
                            trigger={<Button size="sm">Return to custodian</Button>}
                          />
                        )}
                      </div>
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
              noun="maintenance requests"
            />
          </>
        )}
      </DataCard>
    </div>
  )
}
