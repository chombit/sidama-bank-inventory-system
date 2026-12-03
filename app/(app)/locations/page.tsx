import type { Metadata } from 'next'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { StatusBadge } from '@/components/data/status-badge'
import { CreateTrigger, EditTrigger } from '@/components/data/triggers'
import { LocationForm } from '@/components/forms/location-form'
import { can, requirePermission } from '@/lib/server/access'
import { custodianCandidates, listLocations, scopedBranches } from '@/lib/server/queries'
import { matchesQuery, paginate, param, type SearchParams } from '@/lib/list-params'
import { LOCATION_TYPE_LABELS } from '@/lib/types'

export const metadata: Metadata = { title: 'Locations' }

export default async function LocationsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('locations.view', 'locations')
  const sp = await searchParams
  const q = param(sp, 'q')
  const branch = param(sp, 'branch')
  const type = param(sp, 'type')
  const canManage = can(ctx, 'locations.manage')
  const [branchRows, custodians, locationRows] = await Promise.all([
    scopedBranches(ctx),
    canManage ? custodianCandidates() : [],
    listLocations(ctx),
  ])
  const branches = branchRows.map((b) => ({ id: b.id, name: b.name }))

  const filtered = locationRows.filter(
    (l) =>
      matchesQuery(q, l.name, l.custodianName, l.branchName) &&
      (!branch || l.branchId === branch) &&
      (!type || l.type === type),
  )
  const { rows, ...pager } = paginate(filtered, param(sp, 'page'))
  const ownOnly = can(ctx, 'scope.own_locations')

  return (
    <>
      <PageHeader
        title="Locations"
        description={
          ownOnly
            ? 'Stores and warehouses in your custody.'
            : 'Warehouses, stores and storage locations with their accountable custodians.'
        }
        actions={
          canManage && (
            <LocationForm
              branches={branches}
              custodians={custodians}
              trigger={<CreateTrigger label="New location" />}
            />
          )
        }
      />
      <DataCard>
        <TableToolbar
          searchPlaceholder="Search location or custodian"
          filters={[
            ...(branches.length > 1
              ? [{ key: 'branch', label: 'Branches', options: branches.map((b) => ({ value: b.id, label: b.name })) }]
              : []),
            {
              key: 'type',
              label: 'Types',
              options: Object.entries(LOCATION_TYPE_LABELS).map(([value, label]) => ({ value, label })),
            },
          ]}
        />
        {rows.length === 0 ? (
          <EmptyState filtered={Boolean(q || branch || type)} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Location</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead>Custodian</TableHead>
                <TableHead className="text-right">Stocked items</TableHead>
                <TableHead>Status</TableHead>
                {canManage && <TableHead className="w-12 pr-4"><span className="sr-only">Actions</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="pl-4 font-medium">{l.name}</TableCell>
                  <TableCell className="text-muted-foreground">{LOCATION_TYPE_LABELS[l.type]}</TableCell>
                  <TableCell className="text-muted-foreground">{l.branchName}</TableCell>
                  <TableCell>
                    {l.custodianName ?? <span className="text-xs font-medium text-warning">Unassigned</span>}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{l.itemCount}</TableCell>
                  <TableCell>
                    <StatusBadge status={l.status} />
                  </TableCell>
                  {canManage && (
                    <TableCell className="pr-4">
                      <LocationForm
                        location={l}
                        branches={branches}
                        custodians={custodians}
                        trigger={<EditTrigger label={`Edit ${l.name}`} />}
                      />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pagination {...pager} noun="locations" />
      </DataCard>
    </>
  )
}
