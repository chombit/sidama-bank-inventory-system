'use client'

import { useActionState, useEffect, useState } from 'react'
import { AlertCircle, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import type { ActionState } from '@/lib/types'
import { cn } from '@/lib/utils'

type FormAction = (prev: ActionState, formData: FormData) => Promise<ActionState>

interface FormDialogProps {
  trigger: React.ReactElement
  title: string
  description?: string
  action: FormAction
  submitLabel?: string
  wide?: boolean
  children: (state: ActionState) => React.ReactNode
}

export function FormDialog({ trigger, title, description, action, submitLabel = 'Save', wide, children }: FormDialogProps) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />
      <DialogContent className={cn('max-h-[90svh] overflow-y-auto', wide ? 'sm:max-w-2xl' : 'sm:max-w-lg')}>
        <DialogHeader>
          <DialogTitle className="text-base text-deep">{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {open && (
          <FormBody action={action} submitLabel={submitLabel} onSuccess={() => setOpen(false)}>
            {children}
          </FormBody>
        )}
      </DialogContent>
    </Dialog>
  )
}

function FormBody({
  action,
  submitLabel,
  onSuccess,
  children,
}: {
  action: FormAction
  submitLabel: string
  onSuccess: () => void
  children: (state: ActionState) => React.ReactNode
}) {
  const [state, formAction, pending] = useActionState(action, { status: 'idle' })

  useEffect(() => {
    if (state.status === 'success') {
      toast.success(state.message ?? 'Saved')
      onSuccess()
    }
  }, [state, onSuccess])

  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      {state.status === 'error' && state.message && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-deep/20 bg-deep-light px-3 py-2 text-sm text-deep"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {state.message}
        </div>
      )}
      {children(state)}
      <DialogFooter className="mt-2">
        <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function Field({
  label,
  htmlFor,
  error,
  hint,
  className,
  children,
}: {
  label: string
  htmlFor: string
  error?: string[]
  hint?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {error?.[0] ? (
        <p id={`${htmlFor}-error`} className="text-xs text-deep">
          {error[0]}
        </p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}

export const errorProps = (state: ActionState, name: string) => ({
  id: name,
  name,
  'aria-invalid': Boolean(state.fieldErrors?.[name]),
  'aria-describedby': state.fieldErrors?.[name] ? `${name}-error` : undefined,
})
