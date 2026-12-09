import { can } from '@/lib/server/access'
import { runReport, type ReportFilters } from '@/lib/server/queries-reports'
import { getSession } from '@/lib/server/session'
import { REPORT_BY_SLUG, isReportSlug } from '@/lib/reports'

export const runtime = 'nodejs'

const FILTER_KEYS: (keyof ReportFilters)[] = [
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

function csvCell(value: unknown) {
  const text = value === null || value === undefined ? '' : String(value)
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`
  return text
}

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await getSession()
  if (!ctx) return new Response('Unauthorized', { status: 401 })
  if (!can(ctx, 'reports.view') || !can(ctx, 'reports.export')) {
    return new Response('Forbidden', { status: 403 })
  }
  if (!isReportSlug(slug)) return new Response('Not found', { status: 404 })

  const url = new URL(request.url)
  const filters: ReportFilters = {}
  for (const key of FILTER_KEYS) {
    const value = url.searchParams.get(key)?.trim()
    if (value) filters[key] = value
  }

  const result = await runReport(ctx, slug, filters)
  const lines = [
    result.columns.map((column) => csvCell(column.label)).join(','),
    ...result.rows.map((row) => result.columns.map((column) => csvCell(row[column.key])).join(',')),
  ]

  const report = REPORT_BY_SLUG.get(slug)
  const filename = `${slug}-${new Date().toISOString().slice(0, 10)}.csv`

  return new Response(lines.join('\r\n'), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'no-store',
      'x-report-title': report ? encodeURIComponent(report.title) : slug,
    },
  })
}
