'use client'

import { useTransition } from 'react'
import { Loader2, LockOpen } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { unlockUser } from '@/app/actions/records'

export function UnlockButton({ userId, name }: { userId: string; name: string }) {
  const [pending, startTransition] = useTransition()
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      aria-label={`Unlock ${name}`}
      onClick={() =>
        startTransition(async () => {
          const res = await unlockUser(userId)
          if (res.status === 'success') toast.success(res.message)
          else toast.error(res.message)
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <LockOpen aria-hidden="true" />}
      Unlock
    </Button>
  )
}
