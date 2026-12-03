import { Pill, type Tone } from './status-badge'

export const STOCK_LEVELS = {
  out: { label: 'Out of stock', tone: 'critical' },
  low: { label: 'Below minimum', tone: 'critical' },
  reorder: { label: 'Reorder', tone: 'warning' },
  ok: { label: 'Healthy', tone: 'success' },
  over: { label: 'Overstocked', tone: 'info' },
} satisfies Record<string, { label: string; tone: Tone }>

export function StockLevelBadge({ level }: { level: keyof typeof STOCK_LEVELS }) {
  const { label, tone } = STOCK_LEVELS[level]
  return <Pill tone={tone}>{label}</Pill>
}
