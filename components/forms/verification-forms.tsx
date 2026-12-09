'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { countVerificationLineAction, createVerificationRoundAction, lockVerificationAction, reconcileVerificationAction } from '@/app/actions/verification'
import { VERIFICATION_SCOPE_LABELS } from '@/lib/types'
interface Option {
  id: string
  name: string
}

export function VerificationRoundForm({
  locations,
  departments,
  categories,
  trigger,
}: {
  locations: Option[]
  departments: Option[]
  categories: Option[]
  trigger: React.ReactElement
}) {
  const [scopeType, setScopeType] = useState<'location' | 'department' | 'category'>('location')
  const options = scopeType === 'location' ? locations : scopeType === 'department' ? departments : categories

  return (
    <FormDialog
      trigger={trigger}
      title="Start a verification round"
      description="The round snapshots the expected assets and stock for the selected scope. Count every line, then reconcile and send it for approval."
      action={createVerificationRoundAction}
      submitLabel="Start round"
      wide
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Scope type" htmlFor="scopeType" error={state.fieldErrors?.scopeType}>
            <NativeSelect
              {...errorProps(state, 'scopeType')}
              value={scopeType}
              onChange={(event) => setScopeType(event.target.value as typeof scopeType)}
            >
              {Object.entries(VERIFICATION_SCOPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Scope" htmlFor="scopeId" error={state.fieldErrors?.scopeId}>
            <NativeSelect {...errorProps(state, 'scopeId')}>
              {options.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Period start" htmlFor="periodStart" error={state.fieldErrors?.periodStart}>
            <Input {...errorProps(state, 'periodStart')} type="date" />
          </Field>
          <Field label="Period end" htmlFor="periodEnd" error={state.fieldErrors?.periodEnd}>
            <Input {...errorProps(state, 'periodEnd')} type="date" />
          </Field>
          <Field label="Notes" htmlFor="notes" error={state.fieldErrors?.notes} className="sm:col-span-2">
            <Textarea {...errorProps(state, 'notes')} rows={2} placeholder="Instructions for the counting team" />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function CountLineForm({
  lineId,
  label,
  expected,
  trigger,
}: {
  lineId: string
  label: string
  expected: number
  trigger: React.ReactElement
}) {
  return (
    <FormDialog
      trigger={trigger}
      title={`Count ${label}`}
      description={`Expected quantity: ${expected}. Leave the count blank if the item was not found.`}
      action={countVerificationLineAction}
      submitLabel="Record count"
    >
      {(state) => (
        <div className="grid gap-4">
          <input type="hidden" name="lineId" value={lineId} />
          <Field label="Counted quantity" htmlFor="countedQuantity" error={state.fieldErrors?.countedQuantity}>
            <Input
              {...errorProps(state, 'countedQuantity')}
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              className="tabular-nums"
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="wrongLocation" className="size-4" />
            Found at a different location
          </label>
          <Field label="Notes" htmlFor="notes" error={state.fieldErrors?.notes}>
            <Textarea {...errorProps(state, 'notes')} rows={2} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function ReconcileRoundForm({ id, trigger }: { id: string; trigger: React.ReactElement }) {
  return (
    <FormDialog
      trigger={trigger}
      title="Reconcile the round"
      description="Confirm every line has been counted. The round then goes to the Approving Authority for review."
      action={reconcileVerificationAction}
      submitLabel="Reconcile round"
    >
      {(state) => (
        <div className="grid gap-4">
          <input type="hidden" name="id" value={id} />
          <Field label="Reconciliation notes" htmlFor="notes" error={state.fieldErrors?.notes}>
            <Textarea {...errorProps(state, 'notes')} rows={3} placeholder="Explain the variances and follow-up actions" />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function LockRoundForm({ id, trigger }: { id: string; trigger: React.ReactElement }) {
  return (
    <FormDialog
      trigger={trigger}
      title="Approve and lock the round"
      description="Locking freezes the reconciliation and records your approval in the audit trail."
      action={lockVerificationAction}
      submitLabel="Approve & lock"
    >
      {(state) => (
        <div className="grid gap-4">
          <input type="hidden" name="id" value={id} />
          <Field label="Approval note" htmlFor="comments" error={state.fieldErrors?.comments}>
            <Textarea {...errorProps(state, 'comments')} rows={2} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}
