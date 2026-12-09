import type { Metadata } from 'next'
import Link from 'next/link'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { Pill, type Tone } from '@/components/data/status-badge'
import { DecisionButtons, ReceiveTransferForm } from '@/components/forms/asset-forms'
import { decideAssetTransferAction } from '@/app/actions/assets'
import { can, requirePermission } from '@/lib/server/access'
import { listAssetTransfers } from '@/lib/server/queries-asset-transfers'
import { formatDateTime } from '@/lib/format'
import { paginate, param, type SearchParams } from '@/lib/list-params'
import {
  ASSET_TRANSFER_STATUS_LABELS,
  type AssetTransferStatus,
} from '@/lib/types'

export const metadata: Metadata = { title: 'Asset transfers' }

const STATUS_TONES: Record<AssetTransferStatus, Tone> = {
  pending_receiving_approval: 'warning',
  approved: 'info',
  completed: 'success',
  rejected: 'critical',
  cancelled: 'neutral',
}

export default async function AssetTransfersPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('assets.view', 'asset_transfers')
  const canManage = can(ctx, 'assets.transfer')

  const params = await searchParams
  const status = param(params, 'status')
  const search = param(params, 'q')
  const transfers = await listAssetTransfers(ctx, { status, search })
  const page = paginate(transfers, param(params, 'page'), 10)

  const pending = transfers.filter((row) => row.status === 'pending_receiving_approval').length
  const awaitingReceipt = transfers.filter((row) => row.status === 'approved').length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Asset transfers"
        description="Custody moves only after the receiving department approves. Record the condition on receipt and the signed acknowledgement to complete the transfer."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Total transfers', value: transfers.length },
          { label: 'Awaiting receiving approval', value: pending },
          { label: 'Approved — awaiting receipt', value: awaitingReceipt },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search transfers, assets or recipients..."
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: Object.entries(ASSET_TRANSFER_STATUS_LABELS).map(([value, label]) => ({ value, label })),
            },
          ]}
        />

        {page.rows.length === 0 ? (
          <EmptyState
            filtered={Boolean(status || search)}
            title="No transfers found"
            description={
              status || search
                ? 'Try a different search or filter.'
                : 'Raise a transfer from an asset record when custody needs to move.'
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Reference</TableHead>
                  <TableHead>Asset</TableHead>
                  <TableHead>From</TableHead>
                  <TableHead>To</TableHead>
                  <TableHead>Raised</TableHead>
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
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{row.fromName ?? 'Store custody'}</span>
                        <span className="text-xs text-muted-foreground">{row.fromDepartmentName ?? '—'}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{row.toName}</span>
                        <span className="text-xs text-muted-foreground">{row.toDepartmentName}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{row.initiatedByName}</span>
                        <span className="text-xs text-muted-foreground">{formatDateTime(row.initiatedAt)}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Pill tone={STATUS_TONES[row.status]}>{ASSET_TRANSFER_STATUS_LABELS[row.status]}</Pill>
                    </TableCell>
                    <TableCell className="pr-4">
                      {(() => {
                        const isReceivingHead =
                          ctx.user.departmentId === row.toDepartmentId &&
                          (ctx.user.roleId === 'department_head' || ctx.user.roleId === 'branch_manager')
                        const mayDecide = canManage || isReceivingHead
                        const mayReceive = canManage || isReceivingHead || ctx.user.id === row.toUserId
                        return (
                          <>
                            {mayDecide && row.status === 'pending_receiving_approval' && (
                              <DecisionButtons
                                action={decideAssetTransferAction}
                                id={row.id}
                                approveLabel="Approve"
                                rejectLabel="Reject"
                              />
                            )}
                            {mayReceive && row.status === 'approved' && (
                              <ReceiveTransferForm
                                transferId={row.id}
                                trigger={<Button size="sm">Receive</Button>}
                              />
                            )}
                          </>
                        )
                      })()}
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
              noun="transfers"
            />
          </>
        )}
      </DataCard>
    </div>
  )
}
