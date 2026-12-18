import type { Metadata } from 'next'
import { Check, Minus } from 'lucide-react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard } from '@/components/data/data-card'
import { can, requirePermission } from '@/lib/server/access'
import { PERMISSIONS, type Permission } from '@/lib/rbac'
import { listRoles, listRoleChangeRequests } from '@/lib/server/roles'
import { listUsers } from '@/lib/server/queries'
import { CreateRoleForm, EditRoleForm, ArchiveRoleForm, AssignRoleForm, DecideRoleRequestForm, WithdrawRoleRequestForm } from '@/components/forms/role-governance-forms'
import { CreateTrigger } from '@/components/data/triggers'
import { StatusBadge } from '@/components/data/status-badge'

export const metadata: Metadata = { title: 'Roles & permissions' }

export default async function RolesPage() {
  const ctx = await requirePermission('roles.view', 'roles')
  const permissions = Object.entries(PERMISSIONS) as [Permission, string][]
  const [roles, pending, history, users] = await Promise.all([
    listRoles({ includeArchived: true }),
    listRoleChangeRequests('pending'),
    listRoleChangeRequests(),
    listUsers(ctx),
  ])
  const canManage = can(ctx, 'roles.manage') && ctx.roleId === 'system_admin'

  return (
    <>
      <PageHeader
        title="Roles & permissions"
        description="Database-backed permissions. Built-in and custom role changes require independent System Administrator approval."
        actions={canManage ? <CreateRoleForm trigger={<CreateTrigger label="New custom role" />} /> : undefined}
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {roles.map((role) => (
          <article key={role.id} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-medium text-deep">{role.name}</h2>
              <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                {role.activeUserCount} users
              </span>
            </div>
            <p className="text-pretty text-sm text-muted-foreground">{role.description}</p>
            {canManage && role.status === 'active' && (
              <div className="mt-2 flex flex-wrap gap-2">
                <EditRoleForm role={role} trigger={<button className="text-sm text-brand underline">Edit</button>} />
                {role.id !== 'system_admin' && <ArchiveRoleForm role={role} trigger={<button className="text-sm text-destructive underline">Archive</button>} />}
              </div>
            )}
          </article>
        ))}
      </div>
      {canManage && (
        <DataCard>
          <div className="border-b px-4 py-3">
            <h2 className="font-medium">Administration actions</h2>
          </div>
          <div className="p-4">
            <AssignRoleForm users={users.map((u) => ({ id: u.id, fullName: u.fullName }))} roles={roles} trigger={<button className="rounded-md border px-3 py-2 text-sm">Request user role replacement</button>} />
          </div>
        </DataCard>
      )}
      <DataCard>
        <div className="border-b px-4 py-3">
          <h2 className="font-medium">Permission matrix</h2>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky left-0 z-10 bg-card pl-4">Permission</TableHead>
              {roles.filter((role) => role.status === 'active').map((role) => (
                <TableHead key={role.id} className="min-w-24 whitespace-normal text-center text-xs leading-tight">
                  {role.name}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {permissions.map(([key, label]) => (
              <TableRow key={key}>
                <TableCell className="sticky left-0 z-10 bg-card pl-4">
                  <div className="flex flex-col">
                    <span className="text-sm">{label}</span>
                    <span className="font-mono text-xs text-muted-foreground">{key}</span>
                  </div>
                </TableCell>
                {roles.filter((role) => role.status === 'active').map((role) => (
                  <TableCell key={role.id} className="text-center">
                    {role.permissions.includes(key) ? (
                      <Check className="mx-auto size-4 text-brand" aria-label="Granted" />
                    ) : (
                      <Minus className="mx-auto size-4 text-muted-foreground/40" aria-label="Not granted" />
                    )}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </DataCard>
      {canManage && (
        <DataCard>
          <div className="border-b px-4 py-3"><h2 className="font-medium">Approval inbox</h2></div>
          {pending.length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No pending role changes.</p>
          ) : pending.map((request) => (
            <div key={request.id} className="flex items-center justify-between border-b px-4 py-3 last:border-0">
              <div>
                <p className="font-medium">{request.requestType.replaceAll('_', ' ')}</p>
                <p className="text-sm text-muted-foreground">{request.requestedByName} · {request.businessReason}</p>
              </div>
              {request.requestedBy !== ctx.user.id ? <DecideRoleRequestForm request={request} /> : <WithdrawRoleRequestForm request={request} />}
            </div>
          ))}
        </DataCard>
      )}
      <DataCard>
        <div className="border-b px-4 py-3"><h2 className="font-medium">Role change history</h2></div>
        {history.map((request) => (
          <div key={request.id} className="flex items-center justify-between border-b px-4 py-3 last:border-0">
            <div>
              <p className="font-medium">{request.requestType.replaceAll('_', ' ')}</p>
              <p className="text-sm text-muted-foreground">{request.requestedByName} · {request.decidedByName ?? 'Awaiting decision'}</p>
            </div>
            <StatusBadge status={request.status} />
          </div>
        ))}
      </DataCard>
    </>
  )
}
