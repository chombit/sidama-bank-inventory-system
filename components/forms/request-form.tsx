'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { CreateTrigger } from '@/components/data/triggers'
import { createRequest } from '@/app/actions/requests'
import { formatCurrency, formatNumber } from '@/lib/format'
import { HIGH_VALUE_THRESHOLD_BIRR, requiresSecondApproval } from '@/lib/approvals'
import { ITEM_TYPE_LABELS, REQUEST_URGENCY_LABELS, type Item, type Location } from '@/lib/types'

export function RequestForm({
  items,
  locations,
  departments,
  defaultDepartmentId,
  today,
}: {
  items: (Item & { available: number })[]
  locations: Location[]
  departments: { id: string; name: string }[]
  defaultDepartmentId: string | null
  today: string
}) {
  const [itemId, setItemId] = useState(items[0]?.id ?? '')
  const [quantity, setQuantity] = useState(1)
  const selected = items.find((item) => item.id === itemId)
  const estimate = selected ? selected.unitCost * quantity : 0
  const needsSecond = selected ? requiresSecondApproval(selected.itemType, estimate) : false

  return (
    <FormDialog
      trigger={<CreateTrigger label="New request" />}
      title="Raise an item request"
      description="Requests are reviewed by your department/branch, then by Facility Management when required."
      action={createRequest}
      submitLabel="Submit request"
      wide
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Item" htmlFor="itemId" error={state.fieldErrors?.itemId} className="sm:col-span-2">
            <NativeSelect
              {...errorProps(state, 'itemId')}
              value={itemId}
              onChange={(event) => setItemId(event.target.value)}
            >
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.itemCode} — {item.name} ({formatNumber(item.available)} available)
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
              value={quantity}
              onChange={(event) => setQuantity(Number(event.target.value) || 1)}
              className="tabular-nums"
            />
          </Field>
          <Field label="Required by" htmlFor="neededBy" error={state.fieldErrors?.neededBy}>
            <Input {...errorProps(state, 'neededBy')} type="date" min={today} defaultValue={today} />
          </Field>

          <Field label="Urgency" htmlFor="urgency" error={state.fieldErrors?.urgency}>
            <NativeSelect {...errorProps(state, 'urgency')} defaultValue="normal">
              {Object.entries(REQUEST_URGENCY_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field
            label="Delivery location"
            htmlFor="deliveryLocationId"
            error={state.fieldErrors?.deliveryLocationId}
            hint="Optional — defaults to your branch store."
          >
            <NativeSelect {...errorProps(state, 'deliveryLocationId')} defaultValue="">
              <option value="">Branch store / collection</option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                </option>
              ))}
            </NativeSelect>
          </Field>

          {!defaultDepartmentId && (
            <Field
              label="Department"
              htmlFor="departmentId"
              error={state.fieldErrors?.departmentId}
              className="sm:col-span-2"
            >
              <NativeSelect {...errorProps(state, 'departmentId')} defaultValue="">
                <option value="">Select department</option>
                {departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
          {defaultDepartmentId && <input type="hidden" name="departmentId" value={defaultDepartmentId} />}
          <input type="hidden" name="itemId" value={itemId} />

          <Field
            label="Business justification"
            htmlFor="justification"
            error={state.fieldErrors?.justification}
            className="sm:col-span-2"
          >
            <Textarea
              {...errorProps(state, 'justification')}
              rows={3}
              placeholder="Explain what this is for and why it is needed by the requested date…"
            />
          </Field>

          {selected && (
            <div className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground sm:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {ITEM_TYPE_LABELS[selected.itemType]} · {selected.unitOfMeasurement} · est.{' '}
                  <strong className="text-foreground">{formatCurrency(estimate)}</strong>
                </span>
                <span>
                  {needsSecond
                    ? `Two approvals required (≥ ${formatCurrency(HIGH_VALUE_THRESHOLD_BIRR)} or fixed asset)`
                    : 'One approval required'}
                </span>
              </div>
            </div>
          )}

          {items.length === 0 && (
            <p className="text-sm text-deep sm:col-span-2">No active catalogue items are available to request.</p>
          )}
        </div>
      )}
    </FormDialog>
  )
}
