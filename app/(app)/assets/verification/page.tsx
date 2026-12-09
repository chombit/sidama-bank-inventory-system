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
import { VerificationRoundForm } from '@/components/forms/verification-forms'
import { can, requirePermission } from '@/lib/server/access'
import { listVerificationRounds, verificationScopeOptions } from '@/lib/server/queries-verification'
import { formatDateTime } from '@/lib/format'
import { paginate, param, type SearchParams } from '@/lib/list-params'
import { VERIFICATION_SCOPE_LABELS, VERIFICATION_STATUS_LABELS, type VerificationStatus } from '@/lib/types'

export const metadata: Metadata = { title: 'Physical verification' }

const STATUS_TONES: Record<VerificationStatus, Tone> = {
  draft: 'neutral',
  counting: 'warning',
  reconciled: 'info',
  locked: 'success',
}

export default async function VerificationPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('assets.view', 'verification')
  const canVerify = can(ctx, 'assets.verify')

  const params = await searchParams
  const status = param(params, 'status')
  const search = param(params, 'q')
  const [rounds, scope] = await Promise.all([
    listVerificationRounds(ctx, { status, search }),
    canVerify ? verificationScopeOptions(ctx) : Promise.resolve({ locations: [], departments: [], categories: [] }),
  ])

  const page = paginate(rounds, param(params, 'page'), 10)
  const hasScope = scope.locations.length + scope.departments.length + scope.categories.length > 0

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Physical verification"
        description="Count assets and stock by location, department or category. Variances are reconciled, then approved and locked by the Approving Authority."
        actions={
          canVerify &&
          hasScope && (
            <VerificationRoundForm
              locations={scope.locations}
              departments={scope.departments}
              categories={scope.categories}
              trigger={<CreateTrigger label="Start round" />}
            />
          )
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Verification rounds', value: rounds.length },
          { label: 'Counting', value: rounds.filter((row) => row.status === 'counting').length },
          { label: 'Locked', value: rounds.filter((row) => row.status === 'locked').length },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      <DataCard>
        <TableToolbar
          searchPlaceholder="Search rounds or scopes..."
          filters={[
            {
              key: 'status',
              label: 'Statuses',
              options: Object.entries(VERIFICATION_STATUS_LABELS).map(([value, label]) => ({ value, label })),
            },
          ]}
        />

        {page.rows.length === 0 ? (
          <EmptyState
            filtered={Boolean(status || search)}
            title="No verification rounds found"
            description={
              status || search
                ? 'Try a different search or filter.'
                : 'Start a round to count the assets and stock in a scope.'
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Reference</TableHead>
                  <TableHead>Scope</TableHead>
                  <TableHead>Period</TableHead>
                  <TableHead className="text-right">Lines</TableHead>
                  <TableHead className="text-right">Variances</TableHead>
                  <TableHead>Created</TableHead>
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
                        <span className="font-medium">{row.scopeLabel}</span>
                        <span className="text-xs text-muted-foreground">
                          {VERIFICATION_SCOPE_LABELS[row.scopeType]}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="text-sm">
                      {row.periodStart} → {row.periodEnd}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{row.lineCount}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.varianceCount}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{row.createdByName}</span>
                        <span className="text-xs text-muted-foreground">{formatDateTime(row.createdAt)}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Pill tone={STATUS_TONES[row.status]}>{VERIFICATION_STATUS_LABELS[row.status]}</Pill>
                    </TableCell>
                    <TableCell className="pr-4">
                      <Link
                        href={`/assets/verification/${row.id}`}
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
              noun="rounds"
            />
          </>
        )}
      </DataCard>
    </div>
  )
}
