import type { Metadata } from 'next'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { StatusBadge } from '@/components/data/status-badge'
import { CreateTrigger, EditTrigger } from '@/components/data/triggers'
import { BranchForm } from '@/components/forms/branch-form'
import { can, requirePermission } from '@/lib/server/access'
import { listBranches } from '@/lib/server/queries'
import { matchesQuery, paginate, param, type SearchParams } from '@/lib/list-params'

export const metadata: Metadata = { title: 'Branches' }

export default async function BranchesPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('branches.view', 'branches')
  const sp = await searchParams
  const q = param(sp, 'q')
  const status = param(sp, 'status')
  const canManage = can(ctx, 'branches.manage')

  const filtered = (await listBranches(ctx)).filter(
    (b) => matchesQuery(q, b.name, b.code) && (!status || b.status === status),
  )
  const { rows, ...pager } = paginate(filtered, param(sp, 'page'))

  return (
    <>
      <PageHeader
        title="Branches"
        description="Bank branches that own departments, staff and storage locations."
        actions={canManage && <BranchForm trigger={<CreateTrigger label="New branch" />} />}
      />
      <DataCard>
        <TableToolbar
          searchPlaceholder="Search name or code"
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: [
                { value: 'active', label: 'Active' },
                { value: 'inactive', label: 'Inactive' },
              ],
            },
          ]}
        />
        {rows.length === 0 ? (
          <EmptyState filtered={Boolean(q || status)} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Code</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead className="text-right">Departments</TableHead>
                <TableHead className="text-right">Staff</TableHead>
                <TableHead className="text-right">Locations</TableHead>
                <TableHead>Status</TableHead>
                {canManage && <TableHead className="w-12 pr-4"><span className="sr-only">Actions</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((b) => (
                <TableRow key={b.id}>
                  <TableCell className="pl-4 font-mono text-xs">{b.code}</TableCell>
                  <TableCell className="font-medium">{b.name}</TableCell>
                  <TableCell className="text-right tabular-nums">{b.departmentCount}</TableCell>
                  <TableCell className="text-right tabular-nums">{b.userCount}</TableCell>
                  <TableCell className="text-right tabular-nums">{b.locationCount}</TableCell>
                  <TableCell>
                    <StatusBadge status={b.status} />
                  </TableCell>
                  {canManage && (
                    <TableCell className="pr-4">
                      <BranchForm branch={b} trigger={<EditTrigger label={`Edit ${b.name}`} />} />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pagination {...pager} noun="branches" />
      </DataCard>
    </>
  )
}
