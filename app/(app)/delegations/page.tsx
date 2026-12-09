import type { Metadata } from 'next'
import { Ban } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { Pill, type Tone } from '@/components/data/status-badge'
import { CreateTrigger } from '@/components/data/triggers'
import { DelegationForm, RevokeDelegationForm } from '@/components/forms/delegation-forms'
import { can, requirePermission } from '@/lib/server/access'
import { delegationUserOptions, listDelegations } from '@/lib/server/queries-delegations'
import { formatDate, formatDateTime } from '@/lib/format'
import { paginate, param, type SearchParams } from '@/lib/list-params'
import type { Delegation } from '@/lib/types'

export const metadata: Metadata = { title: 'Approval delegations' }

const STATUS_TONES: Record<Delegation['status'], Tone> = {
  active: 'success',
  revoked: 'critical',
  expired: 'neutral',
}

const STATUS_LABELS: Record<Delegation['status'], string> = {
  active: 'Active',
  revoked: 'Revoked',
  expired: 'Expired',
}

export default async function DelegationsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('delegations.manage', 'delegations')
  const canManage = can(ctx, 'delegations.manage')

  const params = await searchParams
  const status = param(params, 'status')
  const [delegations, users] = await Promise.all([listDelegations({ status }), canManage ? delegationUserOptions() : Promise.resolve([])])

  const page = paginate(delegations, param(params, 'page'), 10)
  const active = delegations.filter((row) => row.status === 'active').length

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Approval delegations"
        description="Time-limited delegations of approval authority, set up by the System Administrator on written instruction. Every decision made under delegation is recorded in the audit trail."
        actions={
          canManage &&
          users.length > 1 && (
            <DelegationForm
              users={users.map((user) => ({ id: user.id, fullName: user.fullName, roleId: user.roleId }))}
              trigger={<CreateTrigger label="New delegation" />}
            />
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Delegations', value: delegations.length },
          { label: 'Active', value: active },
          { label: 'Revoked', value: delegations.filter((row) => row.status === 'revoked').length },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search delegations..."
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })),
            },
          ]}
        />

        {page.rows.length === 0 ? (
          <EmptyState
            filtered={Boolean(status)}
            title="No delegations found"
            description={
              status
                ? 'Try a different status filter.'
                : 'Create a delegation when an approver is away on leave or official duty.'
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Approver</TableHead>
                  <TableHead>Delegate</TableHead>
                  <TableHead>Period</TableHead>
                  <TableHead>Instruction</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-28 pr-4">
                    <span className="sr-only">Action</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="pl-4 font-medium">{row.delegatorName}</TableCell>
                    <TableCell>{row.delegateName}</TableCell>
                    <TableCell>
                      {formatDate(row.startsOn)} → {formatDate(row.endsOn)}
                    </TableCell>
                    <TableCell className="max-w-72">
                      <p className="truncate">{row.reason}</p>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{row.createdByName}</span>
                        <span className="text-xs text-muted-foreground">{formatDateTime(row.createdAt)}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Pill tone={STATUS_TONES[row.status]}>{STATUS_LABELS[row.status]}</Pill>
                    </TableCell>
                    <TableCell className="pr-4">
                      {canManage && row.status === 'active' && (
                        <RevokeDelegationForm
                          id={row.id}
                          trigger={
                            <Button variant="ghost" size="sm">
                              <Ban aria-hidden="true" />
                              Revoke
                            </Button>
                          }
                        />
                      )}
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
              noun="delegations"
            />
          </>
        )}
      </DataCard>
    </div>
  )
}
