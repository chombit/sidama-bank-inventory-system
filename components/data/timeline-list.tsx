import Link from 'next/link'
import { Pill } from '@/components/data/status-badge'
import { formatDate, formatDateTime, formatNumber } from '@/lib/format'
import type { TimelineEntry } from '@/lib/server/queries-timeline'

function timestamp(value: string, dateOnly?: boolean) {
  if (!value || Number.isNaN(Date.parse(value))) return 'Date/time not recorded'
  return dateOnly ? `${formatDate(value)} (time not recorded)` : formatDateTime(value)
}

export function TimelineList({ entries }: { entries: TimelineEntry[] }) {
  return (
    <ol className="divide-y">
      {entries.map((entry) => (
        <li key={entry.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:gap-6">
          <div className="flex shrink-0 flex-col gap-1 sm:w-44">
            <time dateTime={entry.occurredAt || undefined} className="text-xs font-medium">
              {timestamp(entry.occurredAt, entry.dateOnly)}
            </time>
            <Pill tone="neutral" className="w-fit text-[11px]">
              {entry.category}
            </Pill>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-medium">{entry.action}</p>
              {entry.href && (
                <Link href={entry.href} className="text-xs font-medium text-brand hover:underline">
                  Open related record
                </Link>
              )}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              By {entry.actor}
              {entry.actorRole ? ` · ${entry.actorRole.replaceAll('_', ' ')}` : ''}
            </p>

            <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2 xl:grid-cols-3">
              {(entry.previousStatus || entry.newStatus) && (
                <div>
                  <dt className="text-muted-foreground">Previous → new</dt>
                  <dd>
                    {entry.previousStatus ?? '—'} → {entry.newStatus ?? '—'}
                  </dd>
                </div>
              )}
              {entry.quantity != null && (
                <div>
                  <dt className="text-muted-foreground">Quantity affected</dt>
                  <dd className="tabular-nums">
                    {formatNumber(Number(entry.quantity))} {entry.unit ?? ''}
                  </dd>
                </div>
              )}
              {(entry.branch || entry.department || entry.location) && (
                <div>
                  <dt className="text-muted-foreground">Organisation</dt>
                  <dd>
                    {[entry.branch, entry.department, entry.location].filter(Boolean).join(' / ')}
                  </dd>
                </div>
              )}
              {entry.reference && (
                <div>
                  <dt className="text-muted-foreground">Reference / document</dt>
                  <dd className="font-mono">{entry.reference}</dd>
                </div>
              )}
              <div>
                <dt className="text-muted-foreground">Source</dt>
                <dd>{entry.source}</dd>
              </div>
            </dl>

            {entry.comments && (
              <p className="mt-2 text-xs text-muted-foreground text-pretty">{entry.comments}</p>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}
