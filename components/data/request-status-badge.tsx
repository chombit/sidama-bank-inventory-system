import { Pill, type Tone } from '@/components/data/status-badge'
import { REQUEST_STATUS_LABELS, type RequestStatus } from '@/lib/types'

const TONES: Record<RequestStatus, Tone> = {
  pending_first: 'warning',
  pending_second: 'info',
  approved: 'info',
  partially_issued: 'warning',
  issued: 'success',
  rejected: 'critical',
  cancelled: 'neutral',
}

export function RequestStatusBadge({ status }: { status: RequestStatus }) {
  return <Pill tone={TONES[status]}>{REQUEST_STATUS_LABELS[status]}</Pill>
}
