import type { Metadata } from 'next'
import { Check, Minus } from 'lucide-react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard } from '@/components/data/data-card'
import { requirePermission } from '@/lib/server/access'
import { roleUserCounts } from '@/lib/server/queries'
import { PERMISSIONS, ROLES, ROLE_IDS, type Permission } from '@/lib/rbac'

export const metadata: Metadata = { title: 'Roles & permissions' }

export default async function RolesPage() {
  await requirePermission('roles.view', 'roles')
  const permissions = Object.entries(PERMISSIONS) as [Permission, string][]
  const counts = await roleUserCounts()

  return (
    <>
      <PageHeader
        title="Roles & permissions"
        description="Permissions are enforced on the server for every page and action. Roles are defined in configuration and change through a controlled release."
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {ROLE_IDS.map((id) => (
          <article key={id} className="flex flex-col gap-2 rounded-xl border bg-card p-4">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-medium text-deep">{ROLES[id].name}</h2>
              <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs tabular-nums text-muted-foreground">
                {counts[id] ?? 0} users
              </span>
            </div>
            <p className="text-pretty text-sm text-muted-foreground">{ROLES[id].description}</p>
          </article>
        ))}
      </div>
      <DataCard>
        <div className="border-b px-4 py-3">
          <h2 className="font-medium">Permission matrix</h2>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky left-0 z-10 bg-card pl-4">Permission</TableHead>
              {ROLE_IDS.map((id) => (
                <TableHead key={id} className="min-w-24 whitespace-normal text-center text-xs leading-tight">
                  {ROLES[id].name}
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
                {ROLE_IDS.map((id) => (
                  <TableCell key={id} className="text-center">
                    {ROLES[id].permissions.includes(key) ? (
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
    </>
  )
}
