'use client'

import { forwardRef } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'

export const EditTrigger = forwardRef<HTMLButtonElement, React.ComponentProps<typeof Button> & { label: string }>(
  function EditTrigger({ label, ...props }, ref) {
    return (
      <Button ref={ref} variant="ghost" size="icon-sm" aria-label={label} {...props}>
        <Pencil aria-hidden="true" />
      </Button>
    )
  },
)

export const CreateTrigger = forwardRef<HTMLButtonElement, React.ComponentProps<typeof Button> & { label: string }>(
  function CreateTrigger({ label, ...props }, ref) {
    return (
      <Button ref={ref} {...props}>
        <Plus aria-hidden="true" />
        {label}
      </Button>
    )
  },
)
