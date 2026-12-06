import type { Metadata } from 'next'
import Link from 'next/link'
import { FileText } from 'lucide-react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { Pill } from '@/components/data/status-badge'
import { requirePermission } from '@/lib/server/access'
import { listGIVs } from '@/lib/server/queries-giv'
import { formatDate, formatNumber } from '@/lib/format'
import { paginate, param, type SearchParams } from '@/lib/list-params'

export const metadata: Metadata = { title: 'Goods Issue Vouchers' }

export default async function GIVPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await requirePermission('giv.view', 'giv')
  const params = await searchParams
  const search = param(params, 'q')
  const givs = await listGIVs(ctx, { search })

  const page = paginate(givs, param(params, 'page'), 10)
  const withAcknowledgement = givs.filter((giv) => giv.acknowledgementReference).length
  const outstanding = givs.length - withAcknowledgement

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Goods issue vouchers"
        description="Every stock issue produces a GIV. Record the signed acknowledgement reference so each delivery is evidenced (3.2)."
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[
          { label: 'Total GIVs', value: givs.length },
          { label: 'Acknowledged', value: withAcknowledgement },
          { label: 'Awaiting acknowledgement', value: outstanding },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      <DataCard>
        <TableToolbar searchPlaceholder="Search GIV number, request, issuer or recipient" />

        {page.rows.length === 0 ? (
          <EmptyState
            filtered={Boolean(search)}
            title="No goods issue vouchers found"
            description={
              search
                ? 'Try a different search term.'
                : 'Issue stock against an approved request to generate the first GIV.'
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">GIV number</TableHead>
                  <TableHead>Request</TableHead>
                  <TableHead>Issued to</TableHead>
                  <TableHead>Issued by</TableHead>
                  <TableHead className="text-right">Lines</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Acknowledgement</TableHead>
                  <TableHead className="w-16 pr-4">
                    <span className="sr-only">Open</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {page.rows.map((giv) => (
                  <TableRow key={giv.id}>
                    <TableCell className="pl-4 font-mono text-sm">{giv.givNumber}</TableCell>
                    <TableCell className="font-mono text-xs">{giv.requestReference ?? '—'}</TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{giv.issuedToUserName ?? giv.issuedToName ?? '—'}</span>
                        {giv.departmentName && (
                          <span className="text-xs text-muted-foreground">{giv.departmentName}</span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>{giv.issuedByName}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(Number(giv.totalItems))}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{formatDate(giv.issueDate)}</TableCell>
                    <TableCell>
                      {giv.acknowledgementReference ? (
                        <Pill tone="success">Recorded</Pill>
                      ) : (
                        <Pill tone="warning">Outstanding</Pill>
                      )}
                    </TableCell>
                    <TableCell className="pr-4">
                      <Link
                        href={`/giv/${giv.id}`}
                        className="inline-flex items-center gap-1 text-sm font-medium text-brand hover:underline"
                      >
                        <FileText className="size-4" aria-hidden="true" />
                        View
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
              noun="goods issue vouchers"
            />
          </>
        )}
      </DataCard>
    </div>
  )
}
