import { cn } from '@/lib/utils'

export type Tone = 'success' | 'warning' | 'info' | 'critical' | 'neutral'

const TONES: Record<Tone, string> = {
  success: 'bg-brand-light text-brand-hover border-brand/25',
  warning: 'bg-warning-light text-[#7a5014] border-warning/30',
  info: 'bg-info-light text-info-foreground border-info/30',
  critical: 'bg-deep-light text-deep border-deep/20',
  neutral: 'bg-muted text-muted-foreground border-border',
}

const DOTS: Record<Tone, string> = {
  success: 'bg-brand',
  warning: 'bg-warning',
  info: 'bg-info',
  critical: 'bg-deep',
  neutral: 'bg-muted-foreground/60',
}

const STATUS_TONES: Record<string, Tone> = {
  active: 'success',
  inactive: 'neutral',
  locked: 'critical',
}

export function Pill({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 text-xs font-medium',
        TONES[tone],
        className,
      )}
    >
      <span className={cn('size-1.5 rounded-full', DOTS[tone])} aria-hidden="true" />
      {children}
    </span>
  )
}

export function StatusBadge({ status }: { status: string }) {
  return <Pill tone={STATUS_TONES[status] ?? 'neutral'}>{status.charAt(0).toUpperCase() + status.slice(1)}</Pill>
}
