'use client'

import { useActionState, useState } from 'react'
import { AlertCircle, Check, Copy, Info, Loader2 } from 'lucide-react'
import { signIn } from '@/app/actions/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { ActionState } from '@/lib/types'
import { cn } from '@/lib/utils'

const initial: ActionState = { status: 'idle' }

export interface DemoAccount {
  label: string
  username: string
}

export function LoginForm({
  notice,
  demoAccounts,
  demoPassword,
}: {
  notice?: { tone: 'info' | 'warning'; text: string }
  demoAccounts?: readonly DemoAccount[]
  demoPassword?: string
}) {
  const [state, formAction, pending] = useActionState(signIn, initial)
  const [username, setUsername] = useState('')
  const [copied, setCopied] = useState<string | null>(null)

  async function copy(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(key)
      window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1500)
    } catch {
      setCopied(null)
    }
  }

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      {state.status === 'error' && state.message ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-deep/20 bg-deep-light px-3 py-2.5 text-sm text-deep"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{state.message}</span>
        </div>
      ) : notice ? (
        <div
          role="status"
          className={cn(
            'flex items-start gap-2 rounded-md border px-3 py-2.5 text-sm',
            notice.tone === 'warning'
              ? 'border-warning/30 bg-warning-light text-[#7a5014]'
              : 'border-info/30 bg-info-light text-info-foreground',
          )}
        >
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{notice.text}</span>
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor="username">Username</Label>
        <Input
          id="username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          aria-invalid={Boolean(state.fieldErrors?.username)}
          aria-describedby={state.fieldErrors?.username ? 'username-error' : undefined}
        />
        {state.fieldErrors?.username && (
          <p id="username-error" className="text-xs text-deep">
            {state.fieldErrors.username[0]}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={Boolean(state.fieldErrors?.password)}
          aria-describedby={state.fieldErrors?.password ? 'password-error' : undefined}
        />
        {state.fieldErrors?.password && (
          <p id="password-error" className="text-xs text-deep">
            {state.fieldErrors.password[0]}
          </p>
        )}
      </div>
      <Button type="submit" size="lg" disabled={pending} className="w-full">
        {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
        {pending ? 'Signing in…' : 'Sign in'}
      </Button>

      {demoAccounts && demoAccounts.length > 0 && demoPassword ? (
        <section aria-labelledby="demo-accounts-heading" className="rounded-lg border bg-card p-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <p id="demo-accounts-heading" className="font-medium text-foreground">
              Demo Accounts
            </p>
            <span className="rounded-full border px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
              Local only
            </span>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="text-muted-foreground">Shared password</span>
            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">{demoPassword}</code>
            <button
              type="button"
              onClick={() => copy('password', demoPassword)}
              className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
              aria-label="Copy shared demo password"
            >
              {copied === 'password' ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              {copied === 'password' ? 'Copied' : 'Copy'}
            </button>
          </div>
          <ul className="mt-3 grid grid-cols-1 gap-1 sm:grid-cols-2">
            {demoAccounts.map((account) => (
              <li key={account.username} className="flex items-center justify-between gap-2 rounded px-1 py-0.5 hover:bg-muted">
                <button
                  type="button"
                  onClick={() => setUsername(account.username)}
                  className="min-w-0 text-left"
                  title={`Use ${account.username}`}
                >
                  <span className="block truncate text-muted-foreground">{account.label}</span>
                  <code className="font-mono text-foreground">{account.username}</code>
                </button>
                <button
                  type="button"
                  onClick={() => copy(account.username, account.username)}
                  className="text-muted-foreground hover:text-foreground"
                  aria-label={`Copy username ${account.username}`}
                >
                  {copied === account.username ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
            Select a username to fill the sign-in field. Credentials are shown only for local demonstration and are
            never available in production.
          </p>
        </section>
      ) : null}
    </form>
  )
}
