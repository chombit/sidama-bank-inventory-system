import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight, Boxes, HardDrive, Wrench } from 'lucide-react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { Pill, type Tone } from '@/components/data/status-badge'
import { CreateTrigger } from '@/components/data/triggers'
import { AssetForm, AssignAssetForm } from '@/components/forms/asset-forms'
import { can, requirePermission } from '@/lib/server/access'
import {
  assetCategories,
  assetCustodianOptions,
  assetLocationOptions,
  assetStatusCounts,
  listAssets,
} from '@/lib/server/queries-assets'
import { listDepartments } from '@/lib/server/queries'
import { formatCurrency, formatDate } from '@/lib/format'
import { paginate, param, type SearchParams } from '@/lib/list-params'
import { ASSET_CONDITION_LABELS, ASSET_STATUS_LABELS, type AssetStatus } from '@/lib/types'

export const metadata: Metadata = { title: 'Fixed assets' }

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

export default async function AssetsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('assets.view', 'assets')
  const canManage = can(ctx, 'assets.manage')
  const canAssign = can(ctx, 'assets.assign')

  const params = await searchParams
  const status = param(params, 'status')
  const category = param(params, 'category')
  const search = param(params, 'q')

  const [assets, categories, counts, departments, locations, custodians] = await Promise.all([
    listAssets(ctx, { status, category, search }),
    assetCategories(),
    assetStatusCounts(ctx),
    canManage || canAssign ? listDepartments(ctx) : Promise.resolve([]),
    canManage || canAssign ? assetLocationOptions(ctx) : Promise.resolve([]),
    canAssign ? assetCustodianOptions(ctx) : Promise.resolve([]),
  ])

  const page = paginate(assets, param(params, 'page'), 10)
  const inStore = assets.filter((asset) => asset.status === 'in_stock')
  const totalValue = assets.reduce((sum, asset) => sum + Number(asset.acquisitionCost), 0)
  const branchDepartments = departments.filter((department) => department.branchId === ctx.user.branchId)
  const branchLocations = locations.filter((location) => location.branchId === ctx.user.branchId)
  const branchCustodians = custodians.filter((user) => user.branchId === ctx.user.branchId)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Fixed asset register"
        description="Every asset gets a unique Asset ID that is never reused. Custody, repair, loss and disposal are recorded against it."
        actions={
          canManage && (
            <AssetForm
              departments={branchDepartments.map((department) => ({ id: department.id, name: department.name }))}
              locations={branchLocations.map((location) => ({ id: location.id, name: location.name }))}
              users={branchCustodians.map((user) => ({ id: user.id, fullName: user.fullName }))}
              trigger={<CreateTrigger label="Register asset" />}
            />
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: 'Assets in register', value: assets.length, icon: Boxes },
          { label: 'In store', value: counts.in_stock ?? 0, icon: HardDrive },
          { label: 'Under maintenance', value: counts.under_maintenance ?? 0, icon: Wrench },
          { label: 'Acquisition value', value: formatCurrency(totalValue), icon: Boxes },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search assets, serial numbers, custodians..."
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: Object.entries(ASSET_STATUS_LABELS).map(([value, label]) => ({ value, label })),
            },
            {
              key: 'category',
              label: 'Categories',
              options: categories.map((row) => ({ value: row.category, label: row.category })),
            },
          ]}
        />

        {canAssign && inStore.length > 0 && departments.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/30 px-4 py-3">
            <p className="text-sm text-muted-foreground">
              {inStore.length} asset{inStore.length === 1 ? '' : 's'} held in store can be assigned to a custodian.
            </p>
            <AssignAssetForm
              assets={inStore}
              departments={branchDepartments.map((department) => ({ id: department.id, name: department.name }))}
              locations={branchLocations.map((location) => ({ id: location.id, name: location.name }))}
              users={branchCustodians.map((user) => ({ id: user.id, fullName: user.fullName }))}
              trigger={<CreateTrigger label="Assign asset" variant="outline" />}
            />
          </div>
        )}

        {page.rows.length === 0 ? (
          <EmptyState
            filtered={Boolean(status || category || search)}
            title="No assets found"
            description={
              status || category || search
                ? 'Try a different search or filter.'
                : 'Register assets received from procurement to start tracking custody.'
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Asset ID</TableHead>
                  <TableHead>Asset</TableHead>
                  <TableHead>Custodian / department</TableHead>
                  <TableHead>Condition</TableHead>
                  <TableHead className="text-right">Cost</TableHead>
                  <TableHead>Acquired</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-16 pr-4">
                    <span className="sr-only">Open</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.rows.map((asset) => (
                  <TableRow key={asset.id}>
                    <TableCell className="pl-4 font-mono text-sm">
                      <Link href={`/assets/${asset.id}`} className="text-brand hover:underline">{asset.assetCode}</Link>
                    </TableCell>
                    <TableCell>
                      <Link href={`/assets/${asset.id}`} className="flex flex-col hover:underline">
                        <span className="font-medium">{asset.name}</span>
                        <span className="text-xs text-muted-foreground">
                          {asset.category}
                          {asset.makeModel ? ` · ${asset.makeModel}` : ''}
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{asset.custodianName ?? 'Store custody'}</span>
                        <span className="text-xs text-muted-foreground">
                          {asset.departmentName ?? asset.locationName ?? 'Unassigned'}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>{ASSET_CONDITION_LABELS[asset.conditionStatus]}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCurrency(asset.acquisitionCost)}</TableCell>
                    <TableCell>{asset.acquisitionDate ? formatDate(asset.acquisitionDate) : '—'}</TableCell>
                    <TableCell>
                      <Pill tone={STATUS_TONES[asset.status]}>{ASSET_STATUS_LABELS[asset.status]}</Pill>
                    </TableCell>
                    <TableCell className="pr-4">
                      <Link
                        href={`/assets/${asset.id}`}
                        className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        aria-label={`Open ${asset.assetCode}`}
                      >
                        <ArrowRight className="size-4" aria-hidden="true" />
                      </Link>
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
              noun="assets"
            />
          </>
        )}
      </DataCard>
    </div>
  )
}
