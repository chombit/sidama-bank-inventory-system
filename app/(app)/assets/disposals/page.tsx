import type { Metadata } from 'next'
import Link from 'next/link'
import { Check, Trash2 } from 'lucide-react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { Pill, type Tone } from '@/components/data/status-badge'
import { CreateTrigger } from '@/components/data/triggers'
import { DecisionButtons, DisposalCompleteForm, DisposalRequestForm } from '@/components/forms/asset-forms'
import { decideDisposalAction } from '@/app/actions/assets'
import { can, requirePermission } from '@/lib/server/access'
import { listAssetDisposals } from '@/lib/server/queries-asset-disposals'
import { listAssets } from '@/lib/server/queries-assets'
import { formatDateTime } from '@/lib/format'
import { paginate, param, type SearchParams } from '@/lib/list-params'
import { DISPOSAL_METHOD_LABELS, DISPOSAL_STATUS_LABELS, type DisposalStatus } from '@/lib/types'

export const metadata: Metadata = { title: 'Asset disposals' }

const STATUS_TONES: Record<DisposalStatus, Tone> = {
  pending: 'warning',
  approved: 'info',
  rejected: 'critical',
  completed: 'success',
}

export default async function DisposalsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('assets.view', 'asset_disposals')
  const canDispose = can(ctx, 'assets.dispose')
  const canApprove = ctx.user.roleId === 'approving_authority'

  const params = await searchParams
  const status = param(params, 'status')
  const search = param(params, 'q')
  const [records, assets] = await Promise.all([
    listAssetDisposals(ctx, { status, search }),
    canDispose ? listAssets(ctx) : Promise.resolve([]),
  ])

  const disposable = assets.filter((asset) => !['disposed', 'written_off_lost'].includes(asset.status))
  const page = paginate(records, param(params, 'page'), 10)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Asset disposals"
        description="Disposals need Approving Authority approval, and the requester cannot approve their own request. The Asset ID is retired but never reused."
        actions={
          canDispose &&
          disposable.length > 0 && <DisposalRequestForm assets={disposable} trigger={<CreateTrigger label="Request disposal" />} />
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Disposal requests', value: records.length },
          { label: 'Awaiting approval', value: records.filter((row) => row.status === 'pending').length },
          { label: 'Disposed', value: records.filter((row) => row.status === 'completed').length },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search disposals..."
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: Object.entries(DISPOSAL_STATUS_LABELS).map(([value, label]) => ({ value, label })),
            },
          ]}
        />

        {page.rows.length === 0 ? (
          <EmptyState
            filtered={Boolean(status || search)}
            title="No disposal requests found"
            description={
              status || search
                ? 'Try a different search or filter.'
                : 'Raise a disposal request from an asset record when it is beyond repair.'
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Reference</TableHead>
                  <TableHead>Asset</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Proposed method</TableHead>
                  <TableHead>Requested</TableHead>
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
                    <TableCell className="max-w-64">
                      <p className="truncate">{row.reason}</p>
                      {row.decisionComments && (
                        <p className="truncate text-xs text-muted-foreground">{row.decisionComments}</p>
                      )}
                    </TableCell>
                    <TableCell>{DISPOSAL_METHOD_LABELS[row.method ?? row.proposedMethod]}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{row.requestedByName}</span>
                        <span className="text-xs text-muted-foreground">{formatDateTime(row.requestedAt)}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Pill tone={STATUS_TONES[row.status]}>{DISPOSAL_STATUS_LABELS[row.status]}</Pill>
                    </TableCell>
                    <TableCell className="pr-4">
                      <div className="flex flex-wrap items-center gap-2">
                        {canApprove && row.status === 'pending' && row.requestedBy !== ctx.user.id && (
                          <DecisionButtons action={decideDisposalAction} id={row.id} />
                        )}
                        {canDispose && row.status === 'approved' && (
                          <DisposalCompleteForm
                            id={row.id}
                            trigger={
                              <Button size="sm">
                                <Check aria-hidden="true" />
                                Complete
                              </Button>
                            }
                          />
                        )}
                        {row.status === 'pending' && row.requestedBy === ctx.user.id && (
                          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                            <Trash2 className="size-3.5" aria-hidden="true" />
                            Awaiting authority
                          </span>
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
              noun="disposals"
            />
          </>
        )}
      </DataCard>
    </div>
  )
}
