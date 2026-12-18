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
import { requirePermission } from '@/lib/server/access'
import { findItemDetail } from '@/lib/server/queries-item-details'
import { itemTimeline } from '@/lib/server/queries-timeline'
import { matchesQuery, paginate, param, type SearchParams } from '@/lib/list-params'

export const metadata: Metadata = { title: 'Item timeline' }

export default async function ItemTimelinePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: SearchParams
}) {
  const ctx = await requirePermission('items.view', 'items')
  const { id } = await params
  const sp = await searchParams
  const item = await findItemDetail(id)
  if (!item) notFound()

  const entries = await itemTimeline(ctx, id)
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
        <Link href="/items" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Item catalogue
        </Link>
      </div>

      <PageHeader
        title={`${item.itemCode} — ${item.name}`}
        description="Complete chronological activity timeline from registration to the latest recorded movement."
      />
      <DetailTabs basePath={`/items/${item.id}`} active="timeline" />

      <DataCard>
        <TimelineFilters
          categories={categories}
          values={filters}
          resetHref={`/items/${item.id}/timeline`}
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
