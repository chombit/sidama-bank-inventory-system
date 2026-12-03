'use client'

import { Input } from '@/components/ui/input'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { saveDepartment } from '@/app/actions/organisation'
import type { Department } from '@/lib/types'

export function DepartmentForm({
  department,
  branches,
  trigger,
}: {
  department?: Department
  branches: { id: string; name: string }[]
  trigger: React.ReactElement
}) {
  return (
    <FormDialog
      trigger={trigger}
      title={department ? `Edit ${department.name}` : 'New department'}
      action={saveDepartment}
      submitLabel={department ? 'Save changes' : 'Create department'}
    >
      {(state) => (
        <>
          <input type="hidden" name="id" value={department?.id ?? ''} />
          <Field label="Department name" htmlFor="name" error={state.fieldErrors?.name}>
            <Input {...errorProps(state, 'name')} defaultValue={department?.name} required autoComplete="off" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Branch" htmlFor="branchId" error={state.fieldErrors?.branchId}>
              <NativeSelect {...errorProps(state, 'branchId')} defaultValue={department?.branchId ?? branches[0]?.id}>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="Status" htmlFor="status" error={state.fieldErrors?.status}>
              <NativeSelect {...errorProps(state, 'status')} defaultValue={department?.status ?? 'active'}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </NativeSelect>
            </Field>
          </div>
        </>
      )}
    </FormDialog>
  )
}
