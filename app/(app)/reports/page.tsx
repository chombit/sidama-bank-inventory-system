import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowUpRight, FileBarChart } from 'lucide-react'
import { PageHeader } from '@/components/data/page-header'
import { requirePermission } from '@/lib/server/access'
import { REPORTS, REPORT_FILTER_LABELS } from '@/lib/reports'

export const metadata: Metadata = { title: 'Reports' }

const GROUPS: { label: string; slugs: string[] }[] = [
  {
    label: 'Stock and movement',
    slugs: ['stock-balance', 'stock-by-branch', 'receipts', 'issues', 'low-stock', 'consumption'],
  },
  {
    label: 'Requests and approvals',
    slugs: ['request-status', 'request-aging', 'my-tasks'],
  },
  {
    label: 'Fixed assets and custody',
    slugs: ['custody', 'department-inventory', 'transfers', 'asset-lifecycle', 'movement-history', 'asset-incidents', 'maintenance'],
  },
  {
    label: 'Verification, clearance and audit',
    slugs: ['verification', 'clearance-outstanding', 'audit-activity'],
  },
]

export default async function ReportsPage() {
  await requirePermission('reports.view', 'reports')

  const grouped = GROUPS.map((group) => ({
    ...group,
    reports: group.slugs
      .map((slug) => REPORTS.find((report) => report.slug === slug))
      .filter((report): report is (typeof REPORTS)[number] => Boolean(report)),
  }))

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Reports"
        description="Every operational report from the inventory plan (FR-RPT-001 to 019). Branch scope, department and location restrictions apply to what each report returns."
      />

      {grouped.map((group) => (
        <section key={group.label} className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <FileBarChart className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{group.label}</h2>
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {group.reports.map((report) => (
              <Link
                key={report.slug}
                href={`/reports/${report.slug}`}
                className="group flex flex-col gap-2 rounded-xl border bg-card p-5 transition-colors hover:border-primary/40 hover:bg-accent/40"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-col gap-1">
                    <span className="font-mono text-xs text-muted-foreground">{report.code}</span>
                    <span className="text-balance font-medium leading-snug">{report.title}</span>
                  </div>
                  <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" aria-hidden="true" />
                </div>
                <p className="text-pretty text-sm text-muted-foreground">{report.description}</p>
                <div className="mt-auto flex flex-col gap-1 pt-2 text-xs text-muted-foreground">
                  <span>Main users: {report.mainUsers}</span>
                  <span>
                    Filters: {report.filters.map((filter) => REPORT_FILTER_LABELS[filter]).join(', ')}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
