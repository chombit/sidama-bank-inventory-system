import type { Metadata } from 'next'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { Pill } from '@/components/data/status-badge'
import { AssetAcknowledgementForm } from '@/components/forms/asset-acknowledgement-form'
import { requireSession } from '@/lib/server/access'
import { listMyAssets, pendingAssetAcknowledgementCount } from '@/lib/server/queries-assets'
import { formatDateTime } from '@/lib/format'

export const metadata: Metadata = { title: 'My assets' }

export default async function MyAssetsPage() {
  const ctx = await requireSession()
  const [assets, pending] = await Promise.all([
    listMyAssets(ctx.user.id),
    pendingAssetAcknowledgementCount(ctx.user.id),
  ])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="My assets"
        description="Fixed assets currently assigned to you. Confirm receipt of any asset that is pending your acknowledgement."
      />

      {pending > 0 && (
        <div className="rounded-lg border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          You have <strong>{pending}</strong> asset assignment{pending === 1 ? '' : 's'} awaiting your
          acknowledgement.
        </div>
      )}

      <DataCard>
        {assets.length === 0 ? (
          <EmptyState
            title="No assets assigned to you"
            description="Assets assigned to you by a storekeeper or asset officer will appear here."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Asset</TableHead>
                <TableHead>Serial</TableHead>
                <TableHead>Department / location</TableHead>
                <TableHead>Assignment</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-4 text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {assets.map((asset) => (
                <TableRow key={asset.id}>
                  <TableCell className="pl-4">
                    <div className="flex flex-col">
                      <span className="font-mono text-xs text-muted-foreground">{asset.assetCode}</span>
                      <span className="font-medium">{asset.name}</span>
                      {asset.description && (
                        <span className="max-w-sm text-xs text-muted-foreground text-pretty">
                          {asset.description}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{asset.serialNumber ?? '—'}</TableCell>
                  <TableCell>
                    <div className="flex flex-col text-sm">
                      <span>{asset.departmentName ?? '—'}</span>
                      <span className="text-xs text-muted-foreground">{asset.locationName ?? '—'}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col text-xs">
                      <span>{asset.custodyAssignedAt ? formatDateTime(asset.custodyAssignedAt) : '—'}</span>
                      <span className="text-muted-foreground">
                        by {asset.custodyAssignedByName ?? '—'}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    {asset.status === 'pending_acknowledgement' ? (
                      <Pill tone="warning">Pending acknowledgement</Pill>
                    ) : (
                      <div className="flex flex-col gap-1">
                        <Pill tone="success">Acknowledged</Pill>
                        {asset.custodyAcknowledgedAt && (
                          <span className="text-xs text-muted-foreground">
                            {formatDateTime(asset.custodyAcknowledgedAt)}
                          </span>
                        )}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="pr-4 text-right">
                    {asset.status === 'pending_acknowledgement' ? (
                      <AssetAcknowledgementForm
                        assetId={asset.id}
                        assetCode={asset.assetCode}
                        trigger={<Button size="sm">Acknowledge receipt</Button>}
                      />
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {asset.custodyAcknowledgementReference ?? 'Recorded'}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </DataCard>
    </div>
  )
}
