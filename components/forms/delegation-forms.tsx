'use client'

import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { createDelegationAction, revokeDelegationAction } from '@/app/actions/delegations'

export function DelegationForm({
  users,
  trigger,
}: {
  users: { id: string; fullName: string; roleId: string }[]
  trigger: React.ReactElement
}) {
  return (
    <FormDialog
      trigger={trigger}
      title="Delegate approval authority"
      description="Delegations are time-limited and recorded in the audit trail. The System Administrator sets them up on written instruction."
      action={createDelegationAction}
      submitLabel="Create delegation"
      wide
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Approver delegating" htmlFor="delegatorUserId" error={state.fieldErrors?.delegatorUserId}>
            <NativeSelect {...errorProps(state, 'delegatorUserId')}>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.fullName} ({user.roleId.replaceAll('_', ' ')})
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Delegate" htmlFor="delegateUserId" error={state.fieldErrors?.delegateUserId}>
            <NativeSelect {...errorProps(state, 'delegateUserId')}>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.fullName} ({user.roleId.replaceAll('_', ' ')})
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Starts on" htmlFor="startsOn" error={state.fieldErrors?.startsOn}>
            <Input {...errorProps(state, 'startsOn')} type="date" />
          </Field>
          <Field label="Ends on" htmlFor="endsOn" error={state.fieldErrors?.endsOn}>
            <Input {...errorProps(state, 'endsOn')} type="date" />
          </Field>
          <Field
            label="Written instruction / reason"
            htmlFor="reason"
            error={state.fieldErrors?.reason}
            hint="Record the letter, memo or email authorising the delegation."
            className="sm:col-span-2"
          >
            <Textarea {...errorProps(state, 'reason')} rows={3} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function RevokeDelegationForm({ id, trigger }: { id: string; trigger: React.ReactElement }) {
  return (
    <FormDialog
      trigger={trigger}
      title="Revoke delegation"
      description="Revocation takes effect immediately and is written to the audit trail."
      action={revokeDelegationAction}
      submitLabel="Revoke"
    >
      {(state) => (
        <div className="grid gap-4">
          <input type="hidden" name="id" value={id} />
          <Field label="Reason" htmlFor="reason" error={state.fieldErrors?.reason}>
            <Textarea {...errorProps(state, 'reason')} rows={2} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}
