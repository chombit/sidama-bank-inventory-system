'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export function Pagination({
  page,
  pageCount,
  total,
  pageSize,
  noun = 'records',
  paramKey = 'page',
}: {
  page: number
  pageCount: number
  total: number
  pageSize: number
  noun?: string
  paramKey?: string
}) {
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const href = (p: number) => {
    const next = new URLSearchParams(searchParams.toString())
    if (p <= 1) next.delete(paramKey)
    else next.set(paramKey, String(p))
    const qs = next.toString()
    return qs ? `${pathname}?${qs}` : pathname
  }

  const from = total === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)
  const linkClass = buttonVariants({ variant: 'outline', size: 'sm' })
  const disabledClass = 'pointer-events-none opacity-50'

  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-4 border-t px-4 py-3 text-sm">
      <p className="text-muted-foreground">
        Showing <span className="font-medium tabular-nums text-foreground">{from}</span>
        {'–'}
        <span className="font-medium tabular-nums text-foreground">{to}</span> of{' '}
        <span className="font-medium tabular-nums text-foreground">{total}</span> {noun}
      </p>
      <div className="flex items-center gap-2">
        <Link
          href={href(page - 1)}
          aria-disabled={page <= 1}
          tabIndex={page <= 1 ? -1 : undefined}
          className={cn(linkClass, 'text-foreground', page <= 1 && disabledClass)}
          scroll={false}
        >
          <ChevronLeft aria-hidden="true" />
          Previous
        </Link>
        <span className="tabular-nums text-muted-foreground">
          {page} / {pageCount}
        </span>
        <Link
          href={href(page + 1)}
          aria-disabled={page >= pageCount}
          tabIndex={page >= pageCount ? -1 : undefined}
          className={cn(linkClass, 'text-foreground', page >= pageCount && disabledClass)}
          scroll={false}
        >
          Next
          <ChevronRight aria-hidden="true" />
        </Link>
      </div>
    </nav>
  )
}
