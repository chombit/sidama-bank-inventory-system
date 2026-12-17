'use client'

import type { ActionState } from '@/lib/types'
import { Field, FormDialog, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

type FormAction = (previous: ActionState, data: FormData) => Promise<ActionState>
type Option = { value: string; label: string }
type FormField = {
  name: string
  label: string
  type?: 'text' | 'number' | 'date' | 'textarea' | 'select'
  required?: boolean
  min?: number
  step?: number
  defaultValue?: string | number
  hint?: string
  options?: Option[]
}

export function FinanceActionDialog({
  action,
  title,
  description,
  submitLabel,
  fields,
  hidden = {},
  buttonLabel,
}: {
  action: FormAction
  title: string
  description?: string
  submitLabel: string
  fields?: FormField[]
  hidden?: Record<string, string>
  buttonLabel: string
}) {
  return (
    <FormDialog
      title={title}
      description={description}
      submitLabel={submitLabel}
      action={action}
      trigger={<Button type="button" size="sm" variant="outline">{buttonLabel}</Button>}
      wide
    >
      {(state) => (
        <>
          {Object.entries(hidden).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          {fields && (
            <div className="grid gap-4 sm:grid-cols-2">
              {fields.map((field) => (
                <Field
                  key={field.name}
                  label={field.label}
                  htmlFor={field.name}
                  error={state.fieldErrors?.[field.name]}
                  hint={field.hint}
                  className={field.type === 'textarea' ? 'sm:col-span-2' : undefined}
                >
                  {field.type === 'textarea' ? (
                    <Textarea
                      {...errorProps(state, field.name)}
                      required={field.required}
                      rows={3}
                    />
                  ) : field.type === 'select' ? (
                    <NativeSelect
                      {...errorProps(state, field.name)}
                      required={field.required}
                      defaultValue={String(field.defaultValue ?? '')}
                    >
                      <option value="" disabled>Select…</option>
                      {(field.options ?? []).map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </NativeSelect>
                  ) : (
                    <Input
                      {...errorProps(state, field.name)}
                      type={field.type ?? 'text'}
                      required={field.required}
                      min={field.min}
                      step={field.step}
                      defaultValue={field.defaultValue}
                    />
                  )}
                </Field>
              ))}
            </div>
          )}
        </>
      )}
    </FormDialog>
  )
}
