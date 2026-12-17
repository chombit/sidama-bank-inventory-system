'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { saveUser } from '@/app/actions/records'
import type { ActionState, PublicUser } from '@/lib/types'

interface Options {
  branches: { id: string; name: string }[]
  departments: { id: string; name: string; branchId: string }[]
  roles: { id: string; name: string }[]
}

export function UserForm({
  user,
  options,
  trigger,
}: {
  user?: PublicUser
  options: Options
  trigger: React.ReactElement
}) {
  return (
    <FormDialog
      trigger={trigger}
      title={user ? `Edit ${user.fullName}` : 'New user'}
      description={
        user
          ? 'Changing role, status or password signs the user out of all sessions.'
          : 'Users receive their initial password from an administrator.'
      }
      action={saveUser}
      submitLabel={user ? 'Save changes' : 'Create user'}
      wide
    >
      {(state) => <Fields user={user} options={options} state={state} />}
    </FormDialog>
  )
}

function Fields({ user, options, state }: { user?: PublicUser; options: Options; state: ActionState }) {
  const [branchId, setBranchId] = useState(user?.branchId ?? options.branches[0]?.id ?? '')
  const departments = options.departments.filter((d) => d.branchId === branchId)

  return (
    <>
      <input type="hidden" name="id" value={user?.id ?? ''} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Full name" htmlFor="fullName" error={state.fieldErrors?.fullName} className="sm:col-span-2">
          <Input {...errorProps(state, 'fullName')} defaultValue={user?.fullName} required autoComplete="off" />
        </Field>
        <Field label="Username" htmlFor="username" error={state.fieldErrors?.username}>
          <Input
            {...errorProps(state, 'username')}
            defaultValue={user?.username}
            required
            autoComplete="off"
            className="font-mono"
          />
        </Field>
        <Field label="Email" htmlFor="email" error={state.fieldErrors?.email}>
          <Input {...errorProps(state, 'email')} type="email" defaultValue={user?.email} required autoComplete="off" />
        </Field>
        <Field label="Role" htmlFor="roleId" error={state.fieldErrors?.roleId}>
          <NativeSelect {...errorProps(state, 'roleId')} defaultValue={user?.roleId ?? 'employee'}>
            {options.roles.map((r) => (
              user || r.id !== 'system_admin' ? (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
              ) : null
            ))}
          </NativeSelect>
        </Field>
        <Field
          label="Status"
          htmlFor="status"
          error={state.fieldErrors?.status}
          hint={user?.status === 'locked' ? 'Account is locked — use Unlock to restore access.' : undefined}
        >
          <NativeSelect
            {...errorProps(state, 'status')}
            defaultValue={user?.status === 'inactive' ? 'inactive' : 'active'}
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </NativeSelect>
        </Field>
        <Field label="Branch" htmlFor="branchId" error={state.fieldErrors?.branchId}>
          <NativeSelect
            {...errorProps(state, 'branchId')}
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
          >
            {options.branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Department" htmlFor="departmentId" error={state.fieldErrors?.departmentId}>
          <NativeSelect
            key={branchId}
            {...errorProps(state, 'departmentId')}
            defaultValue={user?.branchId === branchId ? (user?.departmentId ?? '') : ''}
          >
            <option value="">None</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field
          label={user ? 'Reset password' : 'Initial password'}
          htmlFor="password"
          error={state.fieldErrors?.password}
          hint={
            user
              ? 'Leave blank to keep the current password.'
              : '10+ characters with upper, lower case and a digit.'
          }
          className="sm:col-span-2"
        >
          <Input {...errorProps(state, 'password')} type="password" autoComplete="new-password" required={!user} />
        </Field>
      </div>
    </>
  )
}
