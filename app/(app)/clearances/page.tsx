import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { Pill, type Tone } from '@/components/data/status-badge'
import { CreateTrigger } from '@/components/data/triggers'
import { ClearanceForm } from '@/components/forms/clearance-forms'
import { can, requirePermission } from '@/lib/server/access'
import { clearanceUserOptions, listClearances } from '@/lib/server/queries-clearances'
import { listDepartments } from '@/lib/server/queries'
import { formatDateTime } from '@/lib/format'
import { paginate, param, type SearchParams } from '@/lib/list-params'
import { CLEARANCE_KIND_LABELS, CLEARANCE_STATUS_LABELS, type ClearanceStatus } from '@/lib/types'

export const metadata: Metadata = { title: 'Employee clearance' }

const STATUS_TONES: Record<ClearanceStatus, Tone> = {
  open: 'info',
  items_outstanding: 'warning',
  cleared: 'success',
  not_cleared: 'critical',
  completed: 'success',
}

export default async function ClearancesPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('clearance.view', 'clearances')
  const canManage = can(ctx, 'clearance.manage')

  const params = await searchParams
  const status = param(params, 'status')
  const kind = param(params, 'kind')
  const search = param(params, 'q')
  const [clearances, departments, users] = await Promise.all([
    listClearances(ctx, { status, kind, search }),
    canManage ? listDepartments(ctx) : Promise.resolve([]),
    canManage ? clearanceUserOptions(ctx) : Promise.resolve([]),
  ])

  const page = paginate(clearances, param(params, 'page'), 10)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Employee clearance"
        description="Exit and department-transfer clearance. Assets must be returned or, for a transfer, approved by the new Department Head before the case closes."
        actions={
          canManage &&
          departments.length > 0 && (
            <ClearanceForm
              departments={departments.map((department) => ({ id: department.id, name: department.name }))}
              users={users.map((user) => ({
                id: user.id,
                fullName: user.fullName,
                departmentId: user.departmentId,
              }))}
              trigger={<CreateTrigger label="Open clearance" />}
            />
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Clearance cases', value: clearances.length },
          {
            label: 'Items outstanding',
            value: clearances.filter((row) => ['open', 'items_outstanding'].includes(row.status)).length,
          },
          { label: 'Cleared', value: clearances.filter((row) => ['cleared', 'completed'].includes(row.status)).length },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search staff, references or employee numbers..."
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: Object.entries(CLEARANCE_STATUS_LABELS).map(([value, label]) => ({ value, label })),
            },
            {
              key: 'kind',
              label: 'Types',
              options: Object.entries(CLEARANCE_KIND_LABELS).map(([value, label]) => ({ value, label })),
            },
          ]}
        />

        {page.rows.length === 0 ? (
          <EmptyState
            filtered={Boolean(status || kind || search)}
            title="No clearance cases found"
            description={
              status || kind || search
                ? 'Try a different search or filter.'
                : 'Open a clearance case when an employee exits or moves department.'
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Reference</TableHead>
                  <TableHead>Employee</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Department</TableHead>
                  <TableHead>Opened</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-16 pr-4">
                    <span className="sr-only">Open</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="pl-4 font-mono text-sm">{row.reference}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span className="font-medium">{row.employeeName}</span>
                        <span className="text-xs text-muted-foreground">{row.employeeNumber ?? '—'}</span>
                      </div>
                    </TableCell>
                    <TableCell>{CLEARANCE_KIND_LABELS[row.kind]}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{row.departmentName}</span>
                        {row.newDepartmentName && (
                          <span className="text-xs text-muted-foreground">→ {row.newDepartmentName}</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{row.initiatedByName}</span>
                        <span className="text-xs text-muted-foreground">{formatDateTime(row.initiatedAt)}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Pill tone={STATUS_TONES[row.status]}>{CLEARANCE_STATUS_LABELS[row.status]}</Pill>
                    </TableCell>
                    <TableCell className="pr-4">
                      <Link
                        href={`/clearances/${row.id}`}
                        className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        aria-label={`Open ${row.reference}`}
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
              noun="clearance cases"
            />
          </>
        )}
      </DataCard>
    </div>
  )
}
