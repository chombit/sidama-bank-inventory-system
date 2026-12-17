import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { DetailTabs } from '@/components/data/detail-tabs'
import { Pagination } from '@/components/data/pagination'
import { TimelineFilters } from '@/components/data/timeline-filters'
import { TimelineList } from '@/components/data/timeline-list'
import { can, requirePermission } from '@/lib/server/access'
import { findAsset } from '@/lib/server/queries-assets'
import { assetTimeline } from '@/lib/server/queries-timeline'
import { matchesQuery, paginate, param, type SearchParams } from '@/lib/list-params'

export const metadata: Metadata = { title: 'Asset timeline' }

export default async function AssetTimelinePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: SearchParams
}) {
  const ctx = await requirePermission('assets.view', 'assets')
  const { id } = await params
  const sp = await searchParams
  const asset = await findAsset(id)
  if (!asset) notFound()

  const inScope = can(ctx, 'scope.all_branches')
    ? true
    : can(ctx, 'scope.department')
      ? asset.departmentId === ctx.user.departmentId
      : asset.branchId === ctx.user.branchId
  if (!inScope) notFound()

  const entries = await assetTimeline(id)
  const filters = {
    event: param(sp, 'event'),
    from: param(sp, 'from'),
    to: param(sp, 'to'),
    q: param(sp, 'q'),
    order: param(sp, 'order') === 'desc' ? 'desc' : 'asc',
  }
  const categories = [...new Set(entries.map((entry) => entry.category))].sort()
  const filtered = entries.filter(
    (entry) =>
      (!filters.event || entry.category === filters.event) &&
      (!filters.from || entry.occurredAt.slice(0, 10) >= filters.from) &&
      (!filters.to || entry.occurredAt.slice(0, 10) <= filters.to) &&
      matchesQuery(
        filters.q,
        entry.action,
        entry.actor,
        entry.reference,
        entry.comments,
        entry.branch,
        entry.department,
        entry.location,
        entry.previousStatus,
        entry.newStatus,
      ),
  )
  const ordered = filters.order === 'desc' ? [...filtered].reverse() : filtered
  const pager = paginate(ordered, param(sp, 'page'), 20)

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/assets" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Fixed asset register
        </Link>
      </div>

      <PageHeader
        title={`${asset.assetCode} — ${asset.name}`}
        description="Complete chronological activity timeline for this individual fixed asset."
      />
      <DetailTabs basePath={`/assets/${asset.id}`} active="timeline" />

      <DataCard>
        <TimelineFilters
          categories={categories}
          values={filters}
          resetHref={`/assets/${asset.id}/timeline`}
        />
        {entries.length === 0 ? (
          <EmptyState title="No timeline activity recorded" />
        ) : pager.total === 0 ? (
          <EmptyState filtered title="No timeline entries match the filters" />
        ) : (
          <>
            <TimelineList entries={pager.rows} />
            <Pagination {...pager} noun="timeline events" />
          </>
        )}
      </DataCard>
    </div>
  )
}
