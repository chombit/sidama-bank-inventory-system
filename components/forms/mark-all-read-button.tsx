'use client'

import { useActionState } from 'react'
import { CheckCheck, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { markAllNotificationsReadAction } from '@/app/actions/notifications'

export function MarkAllReadButton() {
  const [, action, pending] = useActionState(markAllNotificationsReadAction, { status: 'idle' as const })
  return (
    <form action={action}>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <CheckCheck aria-hidden="true" />}
        Mark all read
      </Button>
    </form>
  )
}
