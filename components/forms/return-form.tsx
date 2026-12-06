'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { createReturnAction } from '@/app/actions/returns'
import {
  RETURN_CONDITION_LABELS,
  RETURN_OUTCOME_LABELS,
  RETURN_REASON_LABELS,
} from '@/lib/types'

interface Option {
  id: string
  name: string
}

export function ReturnForm({
  items,
  locations,
  users,
  trigger,
}: {
  items: (Option & { itemCode: string; unitOfMeasurement: string })[]
  locations: Option[]
  users: { id: string; fullName: string }[]
  trigger: React.ReactElement
}) {
  const [returningUserId, setReturningUserId] = useState('')
  const [outcome, setOutcome] = useState('restock')
  const [condition, setCondition] = useState('serviceable')

  return (
    <FormDialog
      trigger={trigger}
      title="Record an item return"
      description="Unused or serviceable items return to stock. Damaged items remain under inspection and are not available for issue."
      action={createReturnAction}
      submitLabel="Record return"
      wide
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Item" htmlFor="itemId" error={state.fieldErrors?.itemId} className="sm:col-span-2">
            <NativeSelect {...errorProps(state, 'itemId')}>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.itemCode} — {item.name} ({item.unitOfMeasurement})
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field label="Receiving location" htmlFor="locationId" error={state.fieldErrors?.locationId}>
            <NativeSelect {...errorProps(state, 'locationId')}>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field label="Quantity returned" htmlFor="quantity" error={state.fieldErrors?.quantity}>
            <Input
              {...errorProps(state, 'quantity')}
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              className="tabular-nums"
            />
          </Field>

          <Field label="Returning employee" htmlFor="returningUserId" error={state.fieldErrors?.returningUserId}>
            <NativeSelect
              {...errorProps(state, 'returningUserId')}
              value={returningUserId}
              onChange={(event) => setReturningUserId(event.target.value)}
            >
              <option value="">Someone not in the system</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.fullName}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field
            label="Returning name"
            htmlFor="returningName"
            error={state.fieldErrors?.returningName}
            hint={returningUserId ? 'Taken from the selected user.' : 'Required when the employee is not a system user.'}
          >
            <Input
              {...errorProps(state, 'returningName')}
              disabled={Boolean(returningUserId)}
              placeholder="Full name"
              autoComplete="off"
            />
          </Field>

          <Field label="Reason" htmlFor="reason" error={state.fieldErrors?.reason}>
            <NativeSelect {...errorProps(state, 'reason')} defaultValue="unused">
              {Object.entries(RETURN_REASON_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field label="Condition" htmlFor="condition" error={state.fieldErrors?.condition}>
            <NativeSelect
              {...errorProps(state, 'condition')}
              value={condition}
              onChange={(event) => setCondition(event.target.value)}
            >
              {Object.entries(RETURN_CONDITION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field label="Outcome" htmlFor="outcome" error={state.fieldErrors?.outcome}>
            <NativeSelect
              {...errorProps(state, 'outcome')}
              value={outcome}
              onChange={(event) => setOutcome(event.target.value)}
            >
              {Object.entries(RETURN_OUTCOME_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field
            label="Signed acknowledgement"
            htmlFor="evidenceReference"
            error={state.fieldErrors?.evidenceReference}
            hint="Return form number, scan reference or upload path."
          >
            <Input {...errorProps(state, 'evidenceReference')} placeholder="e.g. RET-FORM-2026-018" />
          </Field>

          <Field
            label="Inspection notes"
            htmlFor="inspectionNotes"
            error={state.fieldErrors?.inspectionNotes}
            className="sm:col-span-2"
          >
            <Textarea {...errorProps(state, 'inspectionNotes')} rows={2} placeholder="Condition details, missing parts, etc." />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}
