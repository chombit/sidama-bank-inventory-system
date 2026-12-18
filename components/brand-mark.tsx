import Image from 'next/image'
import { cn } from '@/lib/utils'

export function BrandMark({ inverted = false, compact = false }: { inverted?: boolean; compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md">
        <Image
          src="/sidama-bank-logo.png"
          alt=""
          width={36}
          height={36}
          className="size-9 object-contain"
          priority
        />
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
