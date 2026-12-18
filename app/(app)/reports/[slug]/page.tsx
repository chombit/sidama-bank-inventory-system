import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Download } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { Pagination } from '@/components/data/pagination'
import { ReportFilters, type ReportFilterValues } from '@/components/data/report-filters'
import { ReportTable } from '@/components/data/report-table'
import { can, requirePermission } from '@/lib/server/access'
import { reportOptions, runReport, type ReportFilters as ReportFilterInput } from '@/lib/server/queries-reports'
import { REPORT_BY_SLUG, isReportSlug } from '@/lib/reports'
import { paginate, param, type SearchParams } from '@/lib/list-params'

type RouteParams = Promise<{ slug: string }>

export async function generateMetadata({ params }: { params: RouteParams }): Promise<Metadata> {
  const { slug } = await params
  const report = isReportSlug(slug) ? REPORT_BY_SLUG.get(slug) : undefined
  return { title: report ? report.title : 'Report' }
}

const FILTER_KEYS: (keyof ReportFilterValues)[] = [
  'q',
  'branch',
  'department',
  'location',
  'category',
  'status',
  'from',
  'to',
  'user',
  'method',
  'vendor',
  'asset',
  'item',
  'round',
  'age',
]

export default async function ReportDetailPage({
  params,
  searchParams,
}: {
  params: RouteParams
  searchParams: SearchParams
}) {
  const { slug } = await params
  if (!isReportSlug(slug)) notFound()

  const report = REPORT_BY_SLUG.get(slug)
  if (!report) notFound()

  const ctx = await requirePermission('reports.view', 'reports')
  const raw = await searchParams

  const values: ReportFilterValues = {}
  for (const key of FILTER_KEYS) {
    const value = param(raw, key)
    if (value) values[key] = value
  }

  const filters: ReportFilterInput = { ...values }
  const [options, result] = await Promise.all([reportOptions(ctx), runReport(ctx, slug, filters)])
  const page = paginate(result.rows, param(raw, 'page'), 25)

  const exportParams = new URLSearchParams()
  for (const key of FILTER_KEYS) {
    const value = values[key]
    if (value) exportParams.set(key, value)
  }
  const exportQuery = exportParams.toString()
  const exportHref = `/reports/${slug}/export${exportQuery ? `?${exportQuery}` : ''}`

  const active = Object.keys(values).length > 0

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/reports"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          All reports
        </Link>
      </div>

      <PageHeader
        title={report.title}
        description={`${report.code} · ${report.description}`}
        actions={
          can(ctx, 'reports.export') ? (
            <a href={exportHref} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}>
              <Download className="size-4" aria-hidden="true" />
              Export CSV
            </a>
          ) : undefined
        }
      />

      <div className="flex flex-wrap gap-x-8 gap-y-1 text-sm text-muted-foreground">
        <span>Main users: {report.mainUsers}</span>
        <span>Scope restrictions apply automatically.</span>
      </div>

      <DataCard>
        <ReportFilters basePath={`/reports/${slug}`} filters={report.filters} options={options} values={values} />

        {result.summary && result.summary.length > 0 && (
          <div className="flex flex-wrap gap-x-8 gap-y-2 border-b bg-muted/40 px-4 py-3">
            {result.summary.map((item) => (
              <div key={item.label} className="flex flex-col">
                <span className="text-xs text-muted-foreground">{item.label}</span>
                <span className="text-sm font-semibold tabular-nums">{item.value}</span>
              </div>
            ))}
          </div>
        )}

        {page.rows.length === 0 ? (
          <EmptyState
            filtered={active}
            title="No rows for this report"
            description={
              active
                ? 'No records match the selected filters. Try widening the period or clearing the filters.'
                : 'There is no data to show for this report yet.'
            }
          />
        ) : (
          <>
            <ReportTable columns={result.columns} rows={page.rows} />
            <Pagination
              page={page.page}
              pageCount={page.pageCount}
              total={page.total}
              pageSize={page.pageSize}
              noun="rows"
            />
          </>
        )}
      </DataCard>
    </div>
  )
}
