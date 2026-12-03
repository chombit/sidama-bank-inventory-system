'use client'

import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { saveItem } from '@/app/actions/records'
import { ITEM_TYPE_LABELS, type Item } from '@/lib/types'

export function ItemForm({
  item,
  categories,
  trigger,
}: {
  item?: Item
  categories: string[]
  trigger: React.ReactElement
}) {
  return (
    <FormDialog
      trigger={trigger}
      title={item ? `Edit ${item.itemCode}` : 'New catalogue item'}
      description="Stock thresholds drive low-stock and reorder alerts."
      action={saveItem}
      submitLabel={item ? 'Save changes' : 'Create item'}
      wide
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="id" value={item?.id ?? ''} />
          <Field label="Item code" htmlFor="itemCode" error={state.fieldErrors?.itemCode}>
            <Input
              {...errorProps(state, 'itemCode')}
              defaultValue={item?.itemCode}
              required
              autoComplete="off"
              className="font-mono uppercase"
            />
          </Field>
          <Field label="Name" htmlFor="name" error={state.fieldErrors?.name}>
            <Input {...errorProps(state, 'name')} defaultValue={item?.name} required autoComplete="off" />
          </Field>
          <Field label="Description" htmlFor="description" error={state.fieldErrors?.description} className="sm:col-span-2">
            <Textarea {...errorProps(state, 'description')} defaultValue={item?.description} rows={2} />
          </Field>
          <Field label="Category" htmlFor="category" error={state.fieldErrors?.category}>
            <Input
              {...errorProps(state, 'category')}
              defaultValue={item?.category}
              list="item-categories"
              required
              autoComplete="off"
            />
            <datalist id="item-categories">
              {categories.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Unit cost (ETB)" htmlFor="unitCost" error={state.fieldErrors?.unitCost} hint="Drives high-value approvals and request estimates.">
            <Input
              {...errorProps(state, 'unitCost')}
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              defaultValue={item?.unitCost ?? 0}
              className="tabular-nums"
            />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Unit" htmlFor="unitOfMeasurement" error={state.fieldErrors?.unitOfMeasurement}>
              <Input
                {...errorProps(state, 'unitOfMeasurement')}
                defaultValue={item?.unitOfMeasurement ?? 'pcs'}
                required
              />
            </Field>
            <Field label="Type" htmlFor="itemType" error={state.fieldErrors?.itemType}>
              <NativeSelect {...errorProps(state, 'itemType')} defaultValue={item?.itemType ?? 'consumable'}>
                {Object.entries(ITEM_TYPE_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-4 sm:col-span-2">
            {(
              [
                ['minimumStockLevel', 'Minimum'],
                ['reorderPoint', 'Reorder point'],
                ['maximumStockLevel', 'Maximum'],
              ] as const
            ).map(([name, label]) => (
              <Field key={name} label={label} htmlFor={name} error={state.fieldErrors?.[name]}>
                <Input
                  {...errorProps(state, name)}
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  defaultValue={item?.[name] ?? 0}
                  className="tabular-nums"
                />
              </Field>
            ))}
          </div>
          <Field label="Status" htmlFor="status" error={state.fieldErrors?.status}>
            <NativeSelect {...errorProps(state, 'status')} defaultValue={item?.status ?? 'active'}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </NativeSelect>
          </Field>
        </div>
      )}
    </FormDialog>
  )
}
