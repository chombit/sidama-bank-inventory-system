import type { Metadata } from 'next'
import Link from 'next/link'
import { ShieldAlert } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'

export const metadata: Metadata = { title: 'Access denied' }

export default function ForbiddenPage() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 py-20 text-center">
      <span className="flex size-12 items-center justify-center rounded-full bg-deep-light">
        <ShieldAlert className="size-6 text-deep" aria-hidden="true" />
      </span>
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-deep">Access denied</h1>
        <p className="max-w-md text-pretty text-sm text-muted-foreground">
          Your role does not include permission for this module. This attempt has been recorded in the audit trail.
          Contact your System Administrator if you need access.
        </p>
      </div>
      <Link href="/" className={buttonVariants({ variant: 'outline' })}>
        Back to dashboard
      </Link>
    </div>
  )
}
