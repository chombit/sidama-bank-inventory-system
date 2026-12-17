import type { Metadata } from 'next'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { StatusBadge } from '@/components/data/status-badge'
import { CreateTrigger, EditTrigger } from '@/components/data/triggers'
import { UserForm } from '@/components/forms/user-form'
import { UnlockButton } from '@/components/forms/unlock-button'
import { can, requirePermission } from '@/lib/server/access'
import { departmentOptions, listUsers, scopedBranches } from '@/lib/server/queries'
import { matchesQuery, paginate, param, type SearchParams } from '@/lib/list-params'
import { listRoles } from '@/lib/server/roles'
import { formatRelative } from '@/lib/format'

export const metadata: Metadata = { title: 'Users' }

export default async function UsersPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('users.view', 'users')
  const sp = await searchParams
  const q = param(sp, 'q')
  const role = param(sp, 'role')
  const status = param(sp, 'status')
  const branch = param(sp, 'branch')
  const canManage = can(ctx, 'users.manage')
  const canUnlock = can(ctx, 'users.unlock')
  const [branchRows, departmentRows, userRows, roleRows] = await Promise.all([
    scopedBranches(ctx),
    departmentOptions(ctx),
    listUsers(ctx),
    listRoles({ includeArchived: false }),
  ])
  const branches = branchRows.map((b) => ({ id: b.id, name: b.name }))
  const roles = roleRows.map((role) => ({ id: role.id, name: role.name }))
  const options = { branches, roles, departments: departmentRows }

  const filtered = userRows.filter(
    (u) =>
      matchesQuery(q, u.fullName, u.username, u.email) &&
      (!role || u.roleId === role) &&
      (!status || u.status === status) &&
      (!branch || u.branchId === branch),
  )
  const { rows, ...pager } = paginate(filtered, param(sp, 'page'))

  return (
    <>
      <PageHeader
        title="Users"
        description="Staff accounts, role assignments and account status."
        actions={canManage && <UserForm options={options} trigger={<CreateTrigger label="New user" />} />}
      />
      <DataCard>
        <TableToolbar
          searchPlaceholder="Search name, username or email"
          filters={[
            { key: 'role', label: 'Roles', options: roles.map((r) => ({ value: r.id, label: r.name })) },
            ...(branches.length > 1
              ? [{ key: 'branch', label: 'Branches', options: branches.map((b) => ({ value: b.id, label: b.name })) }]
              : []),
            {
              key: 'status',
              label: 'Statuses',
              options: [
                { value: 'active', label: 'Active' },
                { value: 'inactive', label: 'Inactive' },
                { value: 'locked', label: 'Locked' },
              ],
            },
          ]}
        />
        {rows.length === 0 ? (
          <EmptyState filtered={Boolean(q || role || status || branch)} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">User</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Branch / department</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead>Status</TableHead>
                {(canManage || canUnlock) && (
                  <TableHead className="pr-4 text-right">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="pl-4">
                    <div className="flex flex-col">
                      <span className="font-medium">{u.fullName}</span>
                      <span className="font-mono text-xs text-muted-foreground">{u.username}</span>
                    </div>
                  </TableCell>
                  <TableCell>{u.roleName}</TableCell>
                  <TableCell>
                    <div className="flex flex-col">
                      <span>{u.branchName}</span>
                      <span className="text-xs text-muted-foreground">{u.departmentName ?? '—'}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {u.lastLoginAt ? formatRelative(u.lastLoginAt) : 'Never'}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={u.status} />
                  </TableCell>
                  {(canManage || canUnlock) && (
                    <TableCell className="pr-4">
                      <div className="flex items-center justify-end gap-1">
                        {canUnlock && u.status === 'locked' && <UnlockButton userId={u.id} name={u.fullName} />}
                        {canManage && (
                          <UserForm user={u} options={options} trigger={<EditTrigger label={`Edit ${u.fullName}`} />} />
                        )}
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <Pagination {...pager} noun="users" />
      </DataCard>
    </>
  )
}
