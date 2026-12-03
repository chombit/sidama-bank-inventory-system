'use client'

import { useState, useTransition } from 'react'
import { AlertCircle, Info, Loader2 } from 'lucide-react'
import { signIn } from '@/app/actions/auth'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { ActionState } from '@/lib/types'
import { cn } from '@/lib/utils'

const initial: ActionState = { status: 'idle' }

export function LoginForm({ notice }: { notice?: { tone: 'info' | 'warning'; text: string } }) {
  const [state, setState] = useState<ActionState>(initial)
  const [pending, startTransition] = useTransition()

  console.log('[LoginForm] Component rendered, pending:', pending)

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    console.log('[LoginForm] Form submitted!')
    const formData = new FormData(e.currentTarget)
    console.log('[LoginForm] Username:', formData.get('username'))
    startTransition(async () => {
      console.log('[LoginForm] Calling signIn action...')
      const result = await signIn(initial, formData)
      console.log('[LoginForm] Result:', result)
      setState(result)
    })
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate>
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
    </form>
  )
}
