'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { createAdjustmentAction } from '@/app/actions/adjustments'
import { ADJUSTMENT_REASON_LABELS } from '@/lib/types'

interface Option {
  id: string
  name: string
}

export function AdjustmentForm({
  items,
  locations,
  threshold,
  trigger,
}: {
  items: (Option & { itemCode: string; unitOfMeasurement: string })[]
  locations: Option[]
  threshold: number
  trigger: React.ReactElement
}) {
  const [direction, setDirection] = useState<'increase' | 'decrease'>('decrease')

  return (
    <FormDialog
      trigger={trigger}
      title="New stock adjustment"
      description={`Adjustments above ${threshold} units need Approving Authority clearance; smaller adjustments post immediately. Stock balances are never edited directly.`}
      action={createAdjustmentAction}
      submitLabel="Record adjustment"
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

          <Field label="Location" htmlFor="locationId" error={state.fieldErrors?.locationId}>
            <NativeSelect {...errorProps(state, 'locationId')}>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field label="Direction" htmlFor="direction" error={state.fieldErrors?.direction}>
            <NativeSelect
              {...errorProps(state, 'direction')}
              value={direction}
              onChange={(event) => setDirection(event.target.value as 'increase' | 'decrease')}
            >
              <option value="decrease">Decrease / write-off</option>
              <option value="increase">Increase / correction</option>
            </NativeSelect>
          </Field>

          <Field label="Reason" htmlFor="reason" error={state.fieldErrors?.reason}>
            <NativeSelect {...errorProps(state, 'reason')} defaultValue="damage">
              {Object.entries(ADJUSTMENT_REASON_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field label="Quantity" htmlFor="quantity" error={state.fieldErrors?.quantity}>
            <Input
              {...errorProps(state, 'quantity')}
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              className="tabular-nums"
            />
          </Field>

          <Field
            label="Explanation"
            htmlFor="explanation"
            error={state.fieldErrors?.explanation}
            hint="Describe what happened, who reported it and how the quantity was established."
            className="sm:col-span-2"
          >
            <Textarea {...errorProps(state, 'explanation')} rows={3} />
          </Field>

          <Field
            label="Evidence reference"
            htmlFor="evidenceReference"
            error={state.fieldErrors?.evidenceReference}
            hint="Optional — incident report, count sheet or scanned evidence reference."
            className="sm:col-span-2"
          >
            <Input {...errorProps(state, 'evidenceReference')} placeholder="e.g. INC-2026-014 / count sheet 12" />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}
