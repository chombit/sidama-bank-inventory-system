import Link from 'next/link'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/button'

export function DetailTabs({
  basePath,
  active,
}: {
  basePath: string
  active: 'overview' | 'timeline'
}) {
  const tabs = [
    { value: 'overview' as const, label: 'Overview', href: basePath },
    { value: 'timeline' as const, label: 'Timeline', href: `${basePath}/timeline` },
  ]
  return (
    <nav aria-label="Detail sections" className="flex flex-wrap gap-1 border-b pb-px">
      {tabs.map((tab) => (
        <Link
          key={tab.value}
          href={tab.href}
          aria-current={active === tab.value ? 'page' : undefined}
          className={cn(
            buttonVariants({ variant: 'ghost', size: 'sm' }),
            '-mb-px rounded-b-none border-b-2',
            active === tab.value
              ? 'border-brand text-brand'
              : 'border-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  )
}
