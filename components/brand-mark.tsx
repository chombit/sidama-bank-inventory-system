import { Landmark } from 'lucide-react'
import { cn } from '@/lib/utils'

export function BrandMark({ inverted = false, compact = false }: { inverted?: boolean; compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-md',
          inverted ? 'bg-white/10 text-white' : 'bg-deep text-deep-foreground',
        )}
      >
        <Landmark className="size-5" aria-hidden="true" />
      </span>
      {!compact && (
        <span className="flex flex-col leading-tight">
          <span className={cn('text-sm font-semibold', inverted ? 'text-white' : 'text-deep')}>Sidama Bank</span>
          <span className={cn('text-xs', inverted ? 'text-white/70' : 'text-muted-foreground')}>
            Inventory &amp; Assets
          </span>
        </span>
      )}
    </div>
  )
}
