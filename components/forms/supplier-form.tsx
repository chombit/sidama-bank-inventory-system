'use client'

import { Input } from '@/components/ui/input'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { createSupplier, updateSupplier } from '@/app/actions/suppliers'
import type { Supplier } from '@/lib/types'

export function SupplierForm({
  supplier,
  trigger,
}: {
  supplier?: Supplier
  trigger: React.ReactElement
}) {
  const action = supplier ? updateSupplier.bind(null, supplier.id) : createSupplier

  return (
    <FormDialog
      trigger={trigger}
      title={supplier ? `Edit ${supplier.name}` : 'New supplier'}
      description="Suppliers provide goods to the bank through purchase receipts."
      action={action}
      submitLabel={supplier ? 'Save changes' : 'Create supplier'}
      wide
    >
      {(state) => (
        <>
          <input type="hidden" name="id" value={supplier?.id ?? ''} />

          <Field label="Supplier name" htmlFor="name" error={state.fieldErrors?.name}>
            <Input
              {...errorProps(state, 'name')}
              defaultValue={supplier?.name}
              required
              autoComplete="off"
              placeholder="e.g. Addis Office Supplies"
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="TIN number" htmlFor="tinNumber" error={state.fieldErrors?.tinNumber}>
              <Input
                {...errorProps(state, 'tinNumber')}
                defaultValue={supplier?.tinNumber ?? ''}
                placeholder="e.g. TIN123456"
                className="font-mono"
                autoComplete="off"
              />
            </Field>

            <Field label="Contact person" htmlFor="contactPerson" error={state.fieldErrors?.contactPerson}>
              <Input
                {...errorProps(state, 'contactPerson')}
                defaultValue={supplier?.contactPerson ?? ''}
                autoComplete="off"
              />
            </Field>

            <Field label="Phone" htmlFor="phone" error={state.fieldErrors?.phone}>
              <Input
                {...errorProps(state, 'phone')}
                type="tel"
                defaultValue={supplier?.phone ?? ''}
                placeholder="+251-11-234-5678"
                autoComplete="off"
              />
            </Field>

            <Field label="Email" htmlFor="email" error={state.fieldErrors?.email}>
              <Input
                {...errorProps(state, 'email')}
                type="email"
                defaultValue={supplier?.email ?? ''}
                placeholder="supplier@example.com"
                autoComplete="off"
              />
            </Field>

            <Field label="Status" htmlFor="status" error={state.fieldErrors?.status}>
              <NativeSelect {...errorProps(state, 'status')} defaultValue={supplier?.status ?? 'active'}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </NativeSelect>
            </Field>
          </div>

          <Field label="Address" htmlFor="address" error={state.fieldErrors?.address}>
            <Input
              {...errorProps(state, 'address')}
              defaultValue={supplier?.address ?? ''}
              placeholder="Physical address"
              autoComplete="off"
            />
          </Field>
        </>
      )}
    </FormDialog>
  )
}
