'use client'

import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { CreateTrigger } from '@/components/data/triggers'
import { createRequest } from '@/app/actions/requests'
import { formatCurrency, formatNumber } from '@/lib/format'
import { HIGH_VALUE_THRESHOLD_BIRR } from '@/lib/approvals'
import { ITEM_TYPE_LABELS, REQUEST_URGENCY_LABELS, type Item, type Location } from '@/lib/types'

type LineMode = 'catalogue' | 'unlisted'

interface DraftLine {
  key: string
  mode: LineMode
  itemId: string
  itemName: string
  description: string
  unitOfMeasurement: string
  quantity: number
  unitCost: number
}

function newLine(key: string, mode: LineMode, items: Item[]): DraftLine {
  return {
    key,
    mode,
    itemId: mode === 'catalogue' ? (items[0]?.id ?? '') : '',
    itemName: '',
    description: '',
    unitOfMeasurement: '',
    quantity: 1,
    unitCost: 0,
  }
}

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
  const counter = useRef(2)
  const [lines, setLines] = useState<DraftLine[]>([
    newLine('line-1', items.length > 0 ? 'catalogue' : 'unlisted', items),
  ])

  const updateLine = (key: string, patch: Partial<DraftLine>) =>
    setLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)))

  const addLine = () =>
    setLines((prev) => {
      const id = counter.current++
      return [...prev, newLine(`line-${id}`, items.length > 0 ? 'catalogue' : 'unlisted', items)]
    })

  const removeLine = (key: string) =>
    setLines((prev) => (prev.length === 1 ? prev : prev.filter((line) => line.key !== key)))

  const itemFor = (line: DraftLine) => (line.mode === 'catalogue' ? items.find((item) => item.id === line.itemId) : undefined)

  const lineEstimate = (line: DraftLine) => {
    const unitCost = line.mode === 'catalogue' ? (itemFor(line)?.unitCost ?? 0) : line.unitCost
    return unitCost * line.quantity
  }

  const totalEstimate = lines.reduce((sum, line) => sum + lineEstimate(line), 0)
  const hasFixedAsset = lines.some((line) => itemFor(line)?.itemType === 'fixed_asset')
  const needsSecond = hasFixedAsset || totalEstimate >= HIGH_VALUE_THRESHOLD_BIRR

  const serialisedLines = JSON.stringify(
    lines.map((line) =>
      line.mode === 'catalogue'
        ? { itemId: line.itemId, quantity: line.quantity }
        : {
            itemId: '',
            itemName: line.itemName,
            description: line.description,
            unitOfMeasurement: line.unitOfMeasurement,
            quantity: line.quantity,
            unitCost: line.unitCost,
          },
    ),
  )

  return (
    <FormDialog
      trigger={<CreateTrigger label="New request" />}
      title="Raise an item request"
      description="Add catalogue or unlisted items. Requests are reviewed by your department/branch, then by the Approving Authority when required."
      action={createRequest}
      submitLabel="Submit request"
      wide
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-3 sm:col-span-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">Requested items</span>
              <Button type="button" variant="outline" size="sm" onClick={addLine}>
                <Plus aria-hidden="true" />
                Add line
              </Button>
            </div>

            {state.fieldErrors?.lines?.[0] && <p className="text-xs text-deep">{state.fieldErrors.lines[0]}</p>}

            {lines.map((line, index) => {
              const item = itemFor(line)
              const estimate = lineEstimate(line)
              return (
                <div key={line.key} className="flex flex-col gap-3 rounded-lg border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">Line {index + 1}</span>
                    <div className="flex items-center gap-1">
                      <NativeSelect
                        aria-label={`Line ${index + 1} type`}
                        className="h-7 w-auto text-xs"
                        value={line.mode}
                        onChange={(event) =>
                          updateLine(line.key, {
                            mode: event.target.value as LineMode,
                            itemId: event.target.value === 'catalogue' ? (items[0]?.id ?? '') : '',
                          })
                        }
                      >
                        <option value="catalogue" disabled={items.length === 0}>
                          Catalogue item
                        </option>
                        <option value="unlisted">Unlisted item</option>
                      </NativeSelect>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Remove line ${index + 1}`}
                        disabled={lines.length === 1}
                        onClick={() => removeLine(line.key)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                  </div>

                  {line.mode === 'catalogue' ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Item" htmlFor={`${line.key}-item`} className="sm:col-span-2">
                        <NativeSelect
                          id={`${line.key}-item`}
                          value={line.itemId}
                          onChange={(event) => updateLine(line.key, { itemId: event.target.value })}
                        >
                          {items.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.itemCode} — {option.name} ({formatNumber(option.available)} available)
                            </option>
                          ))}
                        </NativeSelect>
                      </Field>
                      <Field label="Quantity" htmlFor={`${line.key}-quantity`}>
                        <Input
                          id={`${line.key}-quantity`}
                          type="number"
                          min={1}
                          step={1}
                          inputMode="numeric"
                          value={line.quantity}
                          onChange={(event) =>
                            updateLine(line.key, { quantity: Number(event.target.value) || 1 })
                          }
                          className="tabular-nums"
                        />
                      </Field>
                      <div className="flex flex-col justify-end rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                        <span>
                          {item ? `${ITEM_TYPE_LABELS[item.itemType]} · ${item.unitOfMeasurement}` : 'Select an item'}
                        </span>
                        <span>
                          Est. line cost{' '}
                          <strong className="text-foreground">{formatCurrency(estimate)}</strong>
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Item name" htmlFor={`${line.key}-name`} className="sm:col-span-2">
                        <Input
                          id={`${line.key}-name`}
                          value={line.itemName}
                          maxLength={180}
                          placeholder="e.g. Ergonomic footrest"
                          onChange={(event) => updateLine(line.key, { itemName: event.target.value })}
                        />
                      </Field>
                      <Field
                        label="Description"
                        htmlFor={`${line.key}-description`}
                        hint="Optional specification or model."
                        className="sm:col-span-2"
                      >
                        <Input
                          id={`${line.key}-description`}
                          value={line.description}
                          maxLength={1000}
                          onChange={(event) => updateLine(line.key, { description: event.target.value })}
                        />
                      </Field>
                      <Field label="Unit of measurement" htmlFor={`${line.key}-unit`}>
                        <Input
                          id={`${line.key}-unit`}
                          value={line.unitOfMeasurement}
                          maxLength={40}
                          placeholder="Piece / Set / Box"
                          onChange={(event) => updateLine(line.key, { unitOfMeasurement: event.target.value })}
                        />
                      </Field>
                      <Field label="Quantity" htmlFor={`${line.key}-quantity`}>
                        <Input
                          id={`${line.key}-quantity`}
                          type="number"
                          min={1}
                          step={1}
                          inputMode="numeric"
                          value={line.quantity}
                          onChange={(event) =>
                            updateLine(line.key, { quantity: Number(event.target.value) || 1 })
                          }
                          className="tabular-nums"
                        />
                      </Field>
                      <Field label="Unit cost (ETB)" htmlFor={`${line.key}-unit-cost`}>
                        <Input
                          id={`${line.key}-unit-cost`}
                          type="number"
                          min={0}
                          step="0.01"
                          inputMode="decimal"
                          value={line.unitCost}
                          onChange={(event) =>
                            updateLine(line.key, { unitCost: Number(event.target.value) || 0 })
                          }
                          className="tabular-nums"
                        />
                      </Field>
                      <div className="flex flex-col justify-end rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                        <span>Unlisted item — procured outside stock</span>
                        <span>
                          Est. line cost{' '}
                          <strong className="text-foreground">{formatCurrency(estimate)}</strong>
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <span>
                {lines.length} line{lines.length === 1 ? '' : 's'} · total est.{' '}
                <strong className="text-foreground">{formatCurrency(totalEstimate)}</strong>
              </span>
              <span>
                {needsSecond
                  ? `Two approvals required (≥ ${formatCurrency(HIGH_VALUE_THRESHOLD_BIRR)} or fixed asset)`
                  : 'One approval required'}
              </span>
            </div>
          </div>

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
          <input type="hidden" name="lines" value={serialisedLines} />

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

          {items.length === 0 && (
            <p className="text-sm text-deep sm:col-span-2">
              No active catalogue items are available to request. Use an unlisted line for items outside the catalogue.
            </p>
          )}
        </div>
      )}
    </FormDialog>
  )
}
