import type { Metadata } from 'next'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { StatusBadge } from '@/components/data/status-badge'
import { CreateTrigger, EditTrigger } from '@/components/data/triggers'
import { DepartmentForm } from '@/components/forms/department-form'
import { can, requirePermission } from '@/lib/server/access'
import { listDepartments, scopedBranches } from '@/lib/server/queries'
import { matchesQuery, paginate, param, type SearchParams } from '@/lib/list-params'

export const metadata: Metadata = { title: 'Departments' }

export default async function DepartmentsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('departments.view', 'departments')
  const sp = await searchParams
  const q = param(sp, 'q')
  const branch = param(sp, 'branch')
  const status = param(sp, 'status')
  const canManage = can(ctx, 'departments.manage')
  const [branchRows, departmentRows] = await Promise.all([scopedBranches(ctx), listDepartments(ctx)])
  const branches = branchRows.map((b) => ({ id: b.id, name: b.name }))

  const filtered = departmentRows.filter(
    (d) =>
      matchesQuery(q, d.name, d.branchName) && (!branch || d.branchId === branch) && (!status || d.status === status),
  )
  const { rows, ...pager } = paginate(filtered, param(sp, 'page'))

  return (
    <>
      <PageHeader
        title="Departments"
        description="Organisational units within each branch."
        actions={
          canManage && <DepartmentForm branches={branches} trigger={<CreateTrigger label="New department" />} />
        }
      />
      <DataCard>
        <TableToolbar
          searchPlaceholder="Search departments"
          filters={[
            ...(branches.length > 1
              ? [{ key: 'branch', label: 'Branches', options: branches.map((b) => ({ value: b.id, label: b.name })) }]
              : []),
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
          <EmptyState filtered={Boolean(q || branch || status)} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Department</TableHead>
                <TableHead>Branch</TableHead>
                <TableHead className="text-right">Staff</TableHead>
                <TableHead>Status</TableHead>
                {canManage && <TableHead className="w-12 pr-4"><span className="sr-only">Actions</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="pl-4 font-medium">{d.name}</TableCell>
                  <TableCell className="text-muted-foreground">{d.branchName}</TableCell>
                  <TableCell className="text-right tabular-nums">{d.staffCount}</TableCell>
                  <TableCell>
                    <StatusBadge status={d.status} />
                  </TableCell>
                  {canManage && (
                    <TableCell className="pr-4">
                      <DepartmentForm
                        department={d}
                        branches={branches}
                        trigger={<EditTrigger label={`Edit ${d.name}`} />}
                      />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pagination {...pager} noun="departments" />
      </DataCard>
    </>
  )
}
