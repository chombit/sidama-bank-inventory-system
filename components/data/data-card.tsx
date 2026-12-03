import { Inbox, SearchX } from 'lucide-react'

export function DataCard({ children }: { children: React.ReactNode }) {
  return <section className="overflow-hidden rounded-xl border bg-card">{children}</section>
}

export function EmptyState({
  filtered,
  title,
  description,
  action,
}: {
  filtered?: boolean
  title?: string
  description?: string
  action?: React.ReactNode
}) {
  const Icon = filtered ? SearchX : Inbox
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <span className="flex size-11 items-center justify-center rounded-full bg-muted">
        <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
      </span>
      <div className="flex flex-col gap-1">
        <p className="font-medium">{title ?? (filtered ? 'No matching records' : 'Nothing here yet')}</p>
        <p className="max-w-sm text-pretty text-sm text-muted-foreground">
          {description ??
            (filtered ? 'Try a different search term or clear the filters.' : 'Records you create will appear here.')}
        </p>
      </div>
      {action}
    </div>
  )
}
