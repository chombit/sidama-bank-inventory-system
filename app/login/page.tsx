import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Boxes, Building2, ShieldCheck } from 'lucide-react'
import { getSession } from '@/lib/server/session'
import { LoginForm } from '@/components/auth/login-form'
import { BrandMark } from '@/components/brand-mark'

export const metadata: Metadata = { title: 'Sign in' }

const NOTICES: Record<string, { tone: 'info' | 'warning'; text: string }> = {
  expired: { tone: 'warning', text: 'Your session ended due to inactivity. Please sign in again.' },
  'signed-out': { tone: 'info', text: 'You have been signed out securely.' },
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  if (await getSession()) redirect('/')
  const { reason } = await searchParams
  const notice = reason ? NOTICES[reason] : undefined

  return (
    <main className="flex min-h-svh">
      <section className="hidden w-[44%] flex-col justify-between bg-deep p-10 text-deep-foreground lg:flex">
        <BrandMark inverted />
        <div className="flex max-w-md flex-col gap-6">
          <h1 className="text-balance text-3xl font-semibold leading-tight">
            Inventory &amp; Asset Management System
          </h1>
          <p className="text-pretty leading-relaxed text-white/75">
            One controlled record of stock and fixed assets across every Sidama Bank branch, department and
            store.
          </p>
          <ul className="flex flex-col gap-4 text-sm text-white/85">
            <li className="flex items-center gap-3">
              <Building2 className="size-4 text-brand-light" aria-hidden="true" />
              Branch, department and storage-location registry
            </li>
            <li className="flex items-center gap-3">
              <Boxes className="size-4 text-brand-light" aria-hidden="true" />
              Stock balances held separately per item and location
            </li>
            <li className="flex items-center gap-3">
              <ShieldCheck className="size-4 text-brand-light" aria-hidden="true" />
              Role-based access with a complete audit trail
            </li>
          </ul>
        </div>
        <p className="text-xs text-white/60">Authorised personnel only. All activity is monitored and recorded.</p>
      </section>

      <section className="flex flex-1 items-center justify-center p-6">
        <div className="flex w-full max-w-sm flex-col gap-8">
          <div className="lg:hidden">
            <BrandMark />
          </div>
          <div className="flex flex-col gap-1.5">
            <h2 className="text-2xl font-semibold text-deep">Sign in</h2>
            <p className="text-sm text-muted-foreground">Use your Sidama Bank staff credentials.</p>
          </div>
          <LoginForm notice={notice} />
          <div className="rounded-lg border bg-card p-4 text-xs leading-relaxed text-muted-foreground">
            <p className="font-medium text-foreground">Demo accounts</p>
            <p className="mt-1">
              Password for all: <code className="font-mono text-foreground">***REMOVED***</code>
            </p>
            <p className="mt-1">
              <code className="font-mono">admin</code>, <code className="font-mono">asset.officer</code>,{' '}
              <code className="font-mono">approving.authority</code>, <code className="font-mono">hr.officer</code>,{' '}
              <code className="font-mono">store.hws</code>, <code className="font-mono">manager.hws</code>,{' '}
              <code className="font-mono">employee.hws</code>, <code className="font-mono">auditor</code>,{' '}
              <code className="font-mono">itsecurity</code>
            </p>
          </div>
        </div>
      </section>
    </main>
  )
}
