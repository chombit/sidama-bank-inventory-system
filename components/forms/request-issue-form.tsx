'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { issueRequest } from '@/app/actions/requests'
import { formatNumber } from '@/lib/format'
import type { RequestLine } from '@/lib/types'

interface IssueStockOption {
  itemId: string
  itemCode: string
  itemName: string
  locationId: string
  locationName: string
  onHandQuantity: number
  reservedQuantity: number
  available: number
}

export function RequestIssueForm({
  requestId,
  reference,
  lines,
  stock,
  trigger,
}: {
  requestId: string
  reference: string
  lines: RequestLine[]
  stock: IssueStockOption[]
  trigger: React.ReactElement
}) {
  const issuableLines = lines.filter(
    (line) =>
      line.requiresStock &&
      line.itemId &&
      line.remainingQuantity > 0 &&
      stock.some((option) => option.itemId === line.itemId),
  )
  const [lineId, setLineId] = useState(issuableLines[0]?.id ?? '')
  const activeLine = issuableLines.find((line) => line.id === lineId) ?? issuableLines[0]
  const locations = stock.filter((option) => option.itemId === activeLine?.itemId)
  const [locationId, setLocationId] = useState(locations[0]?.locationId ?? '')
  const activeLocation = locations.find((option) => option.locationId === locationId) ?? locations[0]
  const max = Math.max(1, Math.min(activeLocation?.available ?? 0, activeLine?.remainingQuantity ?? 0))
  const [quantity, setQuantity] = useState(Math.min(1, max) || 1)

  if (!activeLine) return null

  return (
    <FormDialog
      trigger={trigger}
      title={`Issue ${reference}`}
      description="Each issue is recorded against a single request line, reduces stock, creates an immutable stock transaction and is written to the audit trail."
      action={issueRequest}
      submitLabel="Record issue"
      wide
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="requestId" value={requestId} />
          <input type="hidden" name="lineId" value={activeLine.id} />
          <Field
            label="Request line"
            htmlFor="lineId"
            error={state.fieldErrors?.lineId}
            className="sm:col-span-2"
          >
            <NativeSelect
              id="lineId"
              value={activeLine.id}
              onChange={(event) => {
                const nextLineId = event.target.value
                const nextLine = issuableLines.find((line) => line.id === nextLineId)
                const nextLocations = stock.filter((option) => option.itemId === nextLine?.itemId)
                setLineId(nextLineId)
                setLocationId(nextLocations[0]?.locationId ?? '')
                setQuantity(Math.min(1, nextLocations[0]?.available ?? 0, nextLine?.remainingQuantity ?? 0) || 1)
              }}
            >
              {issuableLines.map((line) => (
                <option key={line.id} value={line.id}>
                  {line.itemCode ? `${line.itemCode} — ` : ''}
                  {line.itemName} ({formatNumber(line.remainingQuantity)} {line.unitOfMeasurement} remaining)
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field
            label="Issue from location"
            htmlFor="locationId"
            error={state.fieldErrors?.locationId}
            className="sm:col-span-2"
          >
            <NativeSelect
              {...errorProps(state, 'locationId')}
              value={activeLocation?.locationId ?? ''}
              onChange={(event) => {
                const nextId = event.target.value
                const next = locations.find((option) => option.locationId === nextId)
                setLocationId(nextId)
                setQuantity(
                  Math.min(quantity, next?.available ?? 0, activeLine.remainingQuantity) || 1,
                )
              }}
            >
              {locations.map((option) => (
                <option key={option.locationId} value={option.locationId}>
                  {option.locationName} — {formatNumber(option.available)} {activeLine.unitOfMeasurement} available
                </option>
              ))}
            </NativeSelect>
          </Field>

          <Field
            label={`Quantity to issue (${activeLine.unitOfMeasurement})`}
            htmlFor="quantity"
            error={state.fieldErrors?.quantity}
          >
            <Input
              {...errorProps(state, 'quantity')}
              type="number"
              min={1}
              max={max}
              step={1}
              inputMode="numeric"
              value={quantity}
              onChange={(event) => setQuantity(Number(event.target.value) || 1)}
              className="tabular-nums"
            />
          </Field>
          <div className="flex flex-col justify-end rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <span>
              Remaining on line: <strong className="text-foreground">{formatNumber(activeLine.remainingQuantity)}</strong>
            </span>
            <span>
              Available here: <strong className="text-foreground">{formatNumber(activeLocation?.available ?? 0)}</strong>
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
