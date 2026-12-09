import type { Metadata } from 'next'
import Link from 'next/link'
import { Search, ShieldCheck } from 'lucide-react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { Pill, type Tone } from '@/components/data/status-badge'
import { CreateTrigger } from '@/components/data/triggers'
import { LossDecisionForm, LossInvestigateForm, LossReportForm } from '@/components/forms/asset-forms'
import { can, requirePermission } from '@/lib/server/access'
import { listAssetLosses } from '@/lib/server/queries-asset-losses'
import { listAssets } from '@/lib/server/queries-assets'
import { formatDateTime } from '@/lib/format'
import { paginate, param, type SearchParams } from '@/lib/list-params'
import { ASSET_LOSS_STATUS_LABELS, ASSET_LOSS_TYPE_LABELS, type AssetLossStatus } from '@/lib/types'

export const metadata: Metadata = { title: 'Lost and missing assets' }

const STATUS_TONES: Record<AssetLossStatus, Tone> = {
  reported: 'warning',
  investigating: 'info',
  recovered: 'success',
  written_off: 'critical',
}

export default async function AssetLossesPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('assets.view', 'asset_losses')
  const canInvestigate = can(ctx, 'assets.manage')
  const canDecide = ctx.user.roleId === 'approving_authority'

  const params = await searchParams
  const status = param(params, 'status')
  const search = param(params, 'q')
  const [records, assets] = await Promise.all([
    listAssetLosses(ctx, { status, search }),
    listAssets(ctx),
  ])

  const reportable = assets.filter((asset) => !['reported_missing', 'written_off_lost', 'disposed'].includes(asset.status))
  const page = paginate(records, param(params, 'page'), 10)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Lost, missing and stolen assets"
        description="A reported loss blocks the asset from transfer, repair and disposal. The Approving Authority writes off or records recovery."
        actions={
          reportable.length > 0 && <LossReportForm assets={reportable} trigger={<CreateTrigger label="Report loss" />} />
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Open loss cases', value: records.filter((row) => ['reported', 'investigating'].includes(row.status)).length },
          { label: 'Recovered', value: records.filter((row) => row.status === 'recovered').length },
          { label: 'Written off', value: records.filter((row) => row.status === 'written_off').length },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search cases, assets or reporters..."
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: Object.entries(ASSET_LOSS_STATUS_LABELS).map(([value, label]) => ({ value, label })),
            },
          ]}
        />

        {page.rows.length === 0 ? (
          <EmptyState
            filtered={Boolean(status || search)}
            title="No loss cases found"
            description={
              status || search
                ? 'Try a different search or filter.'
                : 'Report a lost or stolen asset from its record to start an investigation.'
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Reference</TableHead>
                  <TableHead>Asset</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Circumstances</TableHead>
                  <TableHead>Reported</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-56 pr-4">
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
                    <TableCell>{ASSET_LOSS_TYPE_LABELS[row.lossType]}</TableCell>
                    <TableCell className="max-w-72">
                      <p className="truncate">{row.circumstances}</p>
                      {row.investigationFindings && (
                        <p className="truncate text-xs text-muted-foreground">{row.investigationFindings}</p>
                      )}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{row.reportedByName}</span>
                        <span className="text-xs text-muted-foreground">{formatDateTime(row.reportedAt)}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Pill tone={STATUS_TONES[row.status]}>{ASSET_LOSS_STATUS_LABELS[row.status]}</Pill>
                    </TableCell>
                    <TableCell className="pr-4">
                      <div className="flex flex-wrap items-center gap-2">
                        {canInvestigate && ['reported', 'investigating'].includes(row.status) && (
                          <LossInvestigateForm
                            id={row.id}
                            trigger={
                              <Button variant="outline" size="sm">
                                <Search aria-hidden="true" />
                                Investigate
                              </Button>
                            }
                          />
                        )}
                        {canDecide && ['reported', 'investigating'].includes(row.status) && (
                          <LossDecisionForm
                            id={row.id}
                            trigger={
                              <Button size="sm">
                                <ShieldCheck aria-hidden="true" />
                                Decide
                              </Button>
                            }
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
              noun="loss cases"
            />
          </>
        )}
      </DataCard>
    </div>
  )
}
