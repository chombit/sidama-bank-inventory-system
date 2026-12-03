'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Loader2, Search, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { NativeSelect } from './native-select'

export interface FilterDef {
  key: string
  label: string
  options: { value: string; label: string }[]
}

export function TableToolbar({
  searchPlaceholder = 'Search…',
  filters = [],
}: {
  searchPlaceholder?: string
  filters?: FilterDef[]
}) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [pending, startTransition] = useTransition()
  const [query, setQuery] = useState(searchParams.get('q') ?? '')
  const firstRun = useRef(true)

  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(searchParams.toString())
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    next.delete('page')
    startTransition(() => router.replace(`${pathname}?${next.toString()}`, { scroll: false }))
  }

  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false
      return
    }
    const id = window.setTimeout(() => update({ q: query.trim() }), 300)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  const hasFilters = Boolean(searchParams.get('q')) || filters.some((f) => searchParams.get(f.key))

  return (
    <div className="flex flex-col gap-2 border-b p-3 md:flex-row md:items-center">
      <div className="relative md:w-72">
        <Search
          className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={searchPlaceholder}
          aria-label={searchPlaceholder}
          className="h-9 bg-card pl-8"
        />
      </div>
      {filters.map((f) => {
        const value = searchParams.get(f.key) ?? ''
        return (
          <NativeSelect
            key={f.key}
            aria-label={f.label}
            value={value}
            onChange={(e) => update({ [f.key]: e.target.value })}
            className={value ? 'h-9 border-info bg-info-light md:w-48' : 'h-9 md:w-48'}
          >
            <option value="">All {f.label.toLowerCase()}</option>
            {f.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </NativeSelect>
        )
      })}
      <div className="flex items-center gap-2 md:ml-auto">
        {pending && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Updating results" />}
        {hasFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setQuery('')
              update({ q: '', ...Object.fromEntries(filters.map((f) => [f.key, ''])) })
            }}
          >
            <X aria-hidden="true" />
            Clear filters
          </Button>
        )}
      </div>
    </div>
  )
}
