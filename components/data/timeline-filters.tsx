import Link from 'next/link'
import { Input } from '@/components/ui/input'
import { buttonVariants } from '@/components/ui/button'

export function TimelineFilters({
  categories,
  values,
  resetHref,
}: {
  categories: string[]
  values: { event: string; from: string; to: string; q: string; order: string }
  resetHref: string
}) {
  const selectClass =
    'h-8 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'
  return (
    <form method="get" className="flex flex-wrap items-end gap-3 border-b bg-muted/20 px-4 py-3">
      <label className="flex min-w-40 flex-col gap-1 text-xs text-muted-foreground">
        Event type
        <select name="event" defaultValue={values.event} className={selectClass}>
          <option value="">All event types</option>
          {categories.map((category) => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        From
        <Input type="date" name="from" defaultValue={values.from} className="w-40" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        To
        <Input type="date" name="to" defaultValue={values.to} className="w-40" />
      </label>
      <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs text-muted-foreground">
        Search
        <Input name="q" defaultValue={values.q} placeholder="Action, person, reference, location or comment" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Order
        <select name="order" defaultValue={values.order} className={selectClass}>
          <option value="asc">Oldest first</option>
          <option value="desc">Newest first</option>
        </select>
      </label>
      <button type="submit" className={buttonVariants({ variant: 'default', size: 'sm' })}>
        Apply filters
      </button>
      <Link href={resetHref} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
        Reset
      </Link>
    </form>
  )
}
