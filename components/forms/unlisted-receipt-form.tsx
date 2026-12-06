'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { receiveUnlistedLineAction } from '@/app/actions/unlisted'
import { formatNumber } from '@/lib/format'

interface UnlistedLine {
  lineId: string
  requestReference: string
  itemName: string
  unitOfMeasurement: string
  remainingQuantity: number
}

interface Option {
  id: string
  name: string
}

export function UnlistedReceiptForm({
  requestId,
  lines,
  locations,
  trigger,
}: {
  requestId: string
  lines: UnlistedLine[]
  locations: Option[]
  trigger: React.ReactElement
}) {
  const [lineId, setLineId] = useState(lines[0]?.lineId ?? '')
  const selected = lines.find((line) => line.lineId === lineId) ?? lines[0]

  return (
    <FormDialog
      trigger={trigger}
      title="Register an unlisted item"
      description="Registering the item creates a catalogue entry, receives it into stock on an accepted GRV and links the receipt to this request."
      action={receiveUnlistedLineAction}
      submitLabel="Register and receive"
      wide
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="requestId" value={requestId} />
          <Field label="Unlisted line" htmlFor="lineId" error={state.fieldErrors?.lineId} className="sm:col-span-2">
            <NativeSelect
              {...errorProps(state, 'lineId')}
              value={lineId}
              onChange={(event) => setLineId(event.target.value)}
            >
              {lines.map((line) => (
                <option key={line.lineId} value={line.lineId}>
                  {line.itemName} — {formatNumber(line.remainingQuantity)} {line.unitOfMeasurement} outstanding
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

          <Field
            label="Quantity received"
            htmlFor="quantity"
            error={state.fieldErrors?.quantity}
            hint={selected ? `${formatNumber(selected.remainingQuantity)} outstanding on this line.` : undefined}
          >
            <Input
              {...errorProps(state, 'quantity')}
              type="number"
              min={1}
              max={selected?.remainingQuantity}
              step={1}
              inputMode="numeric"
              defaultValue={selected?.remainingQuantity}
              className="tabular-nums"
            />
          </Field>

          <Field
            label="Receiving notes"
            htmlFor="conditionNotes"
            error={state.fieldErrors?.conditionNotes}
            hint="Condition on arrival, delivery note reference and any discrepancy."
            className="sm:col-span-2"
          >
            <Textarea {...errorProps(state, 'conditionNotes')} rows={2} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}
