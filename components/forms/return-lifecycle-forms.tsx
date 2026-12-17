'use client'

import type { ActionState } from '@/lib/types'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Field, FormDialog, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { createEmployeeReturnAction } from '@/app/actions/returns'
import { RETURN_REASON_LABELS } from '@/lib/types'

type FormAction = (previous: ActionState, data: FormData) => Promise<ActionState>
type FieldOption = { value: string; label: string }
type WorkflowField = {
  name: string
  label: string
  type?: 'text' | 'number' | 'date' | 'textarea' | 'select'
  required?: boolean
  min?: number
  max?: number
  step?: number
  defaultValue?: string | number
  placeholder?: string
  options?: FieldOption[]
}

export function EmployeeReturnForm({
  sources,
  trigger,
}: {
  sources: { id: string; label: string; outstandingQuantity: number }[]
  trigger: React.ReactElement
}) {
  return (
    <WorkflowActionDialog
      title="Request an item return"
      description="Choose an original GIV line or fixed asset. The request is reviewed by your Department Head before store receipt."
      submitLabel="Submit return request"
      action={createEmployeeReturnAction}
      trigger={trigger}
      fields={[
        {
          name: 'sourceId',
          label: 'Issued item or fixed asset',
          type: 'select',
          required: true,
          options: sources.map((source) => ({ value: source.id, label: source.label })),
        },
        { name: 'quantity', label: 'Quantity', type: 'number', required: true, min: 1, step: 1, defaultValue: 1 },
        {
          name: 'reason',
          label: 'Reason',
          type: 'select',
          required: true,
          defaultValue: 'unused',
          options: Object.entries(RETURN_REASON_LABELS).map(([value, label]) => ({ value, label })),
        },
        { name: 'evidenceReference', label: 'Supporting evidence reference', placeholder: 'Return form or acknowledgement number' },
        { name: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Describe the items being returned' },
      ]}
    />
  )
}

export function ReturnWorkflowAction({
  id,
  title,
  description,
  submitLabel,
  action,
  trigger,
  hidden = {},
  fields,
}: {
  id: string
  title: string
  description?: string
  submitLabel: string
  action: FormAction
  trigger: React.ReactElement
  hidden?: Record<string, string>
  fields: WorkflowField[]
}) {
  return (
    <WorkflowActionDialog
      title={title}
      description={description}
      submitLabel={submitLabel}
      action={action}
      trigger={trigger}
      hidden={{ id, ...hidden }}
      fields={fields}
    />
  )
}

function WorkflowActionDialog({
  title,
  description,
  submitLabel,
  action,
  trigger,
  fields,
  hidden = {},
}: {
  title: string
  description?: string
  submitLabel: string
  action: FormAction
  trigger: React.ReactElement
  fields: WorkflowField[]
  hidden?: Record<string, string>
}) {
  return (
    <FormDialog
      title={title}
      description={description}
      submitLabel={submitLabel}
      action={action}
      trigger={trigger}
      wide
    >
      {(state) => (
        <>
          {Object.entries(hidden).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map((field) => (
              <Field key={field.name} label={field.label} htmlFor={field.name} error={state.fieldErrors?.[field.name]}>
                {field.type === 'textarea' ? (
                  <Textarea
                    {...errorProps(state, field.name)}
                    required={field.required}
                    placeholder={field.placeholder}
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
                    max={field.max}
                    step={field.step}
                    defaultValue={field.defaultValue}
                    placeholder={field.placeholder}
                  />
                )}
              </Field>
            ))}
          </div>
        </>
      )}
    </FormDialog>
  )
}
