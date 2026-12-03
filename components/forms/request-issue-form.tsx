'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { issueRequest } from '@/app/actions/requests'
import { formatNumber } from '@/lib/format'

interface IssueStockOption {
  locationId: string
  locationName: string
  onHandQuantity: number
  reservedQuantity: number
  available: number
}

export function RequestIssueForm({
  requestId,
  reference,
  remaining,
  unitOfMeasurement,
  stock,
  trigger,
}: {
  requestId: string
  reference: string
  remaining: number
  unitOfMeasurement: string
  stock: IssueStockOption[]
  trigger: React.ReactElement
}) {
  const [locationId, setLocationId] = useState(stock[0]?.locationId ?? '')
  const selected = stock.find((line) => line.locationId === locationId)
  const max = Math.min(selected?.available ?? 0, remaining)
  const [quantity, setQuantity] = useState(Math.min(1, max) || 1)

  return (
    <FormDialog
      trigger={trigger}
      title={`Issue ${reference}`}
      description="The issue reduces stock, creates an immutable stock transaction and is written to the audit trail."
      action={issueRequest}
      submitLabel="Record issue"
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="requestId" value={requestId} />
          <Field
            label="Issue from location"
            htmlFor="locationId"
            error={state.fieldErrors?.locationId}
            className="sm:col-span-2"
          >
            <NativeSelect
              {...errorProps(state, 'locationId')}
              value={locationId}
              onChange={(event) => {
                const nextId = event.target.value
                const next = stock.find((line) => line.locationId === nextId)
                setLocationId(nextId)
                setQuantity(Math.min(quantity, Math.min(next?.available ?? 0, remaining)) || 1)
              }}
            >
              {stock.map((line) => (
                <option key={line.locationId} value={line.locationId}>
                  {line.locationName} — {formatNumber(line.available)} {unitOfMeasurement} available
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field label={`Quantity to issue (${unitOfMeasurement})`} htmlFor="quantity" error={state.fieldErrors?.quantity}>
            <Input
              {...errorProps(state, 'quantity')}
              type="number"
              min={1}
              max={Math.max(max, 1)}
              step={1}
              inputMode="numeric"
              value={quantity}
              onChange={(event) => setQuantity(Number(event.target.value) || 1)}
              className="tabular-nums"
            />
          </Field>
          <div className="flex flex-col justify-end rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <span>
              Remaining on request: <strong className="text-foreground">{formatNumber(remaining)}</strong>
            </span>
            <span>
              Available here: <strong className="text-foreground">{formatNumber(selected?.available ?? 0)}</strong>
            </span>
          </div>

          <Field
            label="Issue / handover note"
            htmlFor="note"
            error={state.fieldErrors?.note}
            hint="Optional for full issues; useful for recording who collected the items."
            className="sm:col-span-2"
          >
            <Textarea
              {...errorProps(state, 'note')}
              rows={2}
              placeholder="e.g. Collected by the customer service supervisor at the branch store"
            />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}
