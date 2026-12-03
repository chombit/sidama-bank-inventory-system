'use client'

import { Input } from '@/components/ui/input'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { saveBranch } from '@/app/actions/organisation'
import type { Branch } from '@/lib/types'

export function BranchForm({ branch, trigger }: { branch?: Branch; trigger: React.ReactElement }) {
  return (
    <FormDialog
      trigger={trigger}
      title={branch ? `Edit ${branch.name}` : 'New branch'}
      description="Branch codes must be unique across the bank."
      action={saveBranch}
      submitLabel={branch ? 'Save changes' : 'Create branch'}
    >
      {(state) => (
        <>
          <input type="hidden" name="id" value={branch?.id ?? ''} />
          <Field label="Branch name" htmlFor="name" error={state.fieldErrors?.name}>
            <Input {...errorProps(state, 'name')} defaultValue={branch?.name} required autoComplete="off" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Branch code" htmlFor="code" error={state.fieldErrors?.code} hint="e.g. HWS-01">
              <Input
                {...errorProps(state, 'code')}
                defaultValue={branch?.code}
                required
                className="font-mono uppercase"
                autoComplete="off"
              />
            </Field>
            <Field label="Status" htmlFor="status" error={state.fieldErrors?.status}>
              <NativeSelect {...errorProps(state, 'status')} defaultValue={branch?.status ?? 'active'}>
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
