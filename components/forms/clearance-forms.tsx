'use client'

import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import {
  approveDepartmentTransferAction,
  completeClearanceAction,
  createClearanceAction,
  updateClearanceItemAction,
} from '@/app/actions/clearances'
import { ASSET_CONDITION_LABELS, CLEARANCE_KIND_LABELS, type ClearanceKind } from '@/lib/types'

interface Option {
  id: string
  name: string
}

export function ClearanceForm({
  departments,
  users,
  trigger,
}: {
  departments: Option[]
  users: { id: string; fullName: string; departmentId: string | null }[]
  trigger: React.ReactElement
}) {
  return (
    <FormDialog
      trigger={trigger}
      title="Open a clearance case"
      description="Exit clearance requires every asset to be returned. A department transfer may retain assets once the new Department Head approves."
      action={createClearanceAction}
      submitLabel="Open clearance"
      wide
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Clearance type" htmlFor="kind" error={state.fieldErrors?.kind}>
            <NativeSelect {...errorProps(state, 'kind')} defaultValue={'exit' satisfies ClearanceKind}>
              {Object.entries(CLEARANCE_KIND_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Employee" htmlFor="employeeUserId" error={state.fieldErrors?.employeeUserId}>
            <NativeSelect {...errorProps(state, 'employeeUserId')}>
              <option value="">Not linked to a user</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.fullName}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field
            label="Employee name"
            htmlFor="employeeName"
            error={state.fieldErrors?.employeeName}
            hint="Required when the employee is not linked to a user account."
          >
            <Input {...errorProps(state, 'employeeName')} placeholder="Full name" />
          </Field>
          <Field label="Employee number" htmlFor="employeeNumber" error={state.fieldErrors?.employeeNumber}>
            <Input {...errorProps(state, 'employeeNumber')} placeholder="e.g. SB-0421" />
          </Field>
          <Field label="Current department" htmlFor="departmentId" error={state.fieldErrors?.departmentId}>
            <NativeSelect {...errorProps(state, 'departmentId')}>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field
            label="New department"
            htmlFor="newDepartmentId"
            error={state.fieldErrors?.newDepartmentId}
            hint="Department transfers only."
          >
            <NativeSelect {...errorProps(state, 'newDepartmentId')}>
              <option value="">Not a department transfer</option>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Notes" htmlFor="notes" error={state.fieldErrors?.notes} className="sm:col-span-2">
            <Textarea {...errorProps(state, 'notes')} rows={2} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function ClearanceItemForm({
  itemId,
  label,
  expected,
  allowRetained,
  trigger,
}: {
  itemId: string
  label: string
  expected: number
  allowRetained: boolean
  trigger: React.ReactElement
}) {
  return (
    <FormDialog
      trigger={trigger}
      title={`Clear ${label}`}
      description="Record the signed return or, on a department transfer, retain the asset for the new department."
      action={updateClearanceItemAction}
      submitLabel="Save item"
    >
      {(state) => (
        <div className="grid gap-4">
          <input type="hidden" name="itemId" value={itemId} />
          <Field label="Decision" htmlFor="decision" error={state.fieldErrors?.decision}>
            <NativeSelect {...errorProps(state, 'decision')}>
              <option value="returned">Returned to store</option>
              {allowRetained && <option value="retained">Retained by the new department</option>}
            </NativeSelect>
          </Field>
          <Field label="Returned quantity" htmlFor="returnedQuantity" error={state.fieldErrors?.returnedQuantity}>
            <Input
              {...errorProps(state, 'returnedQuantity')}
              type="number"
              min={0}
              max={expected}
              step={1}
              defaultValue={expected}
              inputMode="numeric"
              className="tabular-nums"
            />
          </Field>
          <Field label="Condition" htmlFor="condition" error={state.fieldErrors?.condition}>
            <NativeSelect {...errorProps(state, 'condition')} defaultValue="good">
              {Object.entries(ASSET_CONDITION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field
            label="Signed acknowledgement"
            htmlFor="acknowledgementReference"
            error={state.fieldErrors?.acknowledgementReference}
            hint="Required when the asset is returned."
          >
            <Input {...errorProps(state, 'acknowledgementReference')} placeholder="Form number or scan reference" />
          </Field>
          <Field label="Notes" htmlFor="notes" error={state.fieldErrors?.notes}>
            <Textarea {...errorProps(state, 'notes')} rows={2} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function CompleteClearanceForm({ id, trigger }: { id: string; trigger: React.ReactElement }) {
  return (
    <FormDialog
      trigger={trigger}
      title="Close the clearance case"
      description="Record the signed clearance form. Exit clearances with outstanding items close as not cleared."
      action={completeClearanceAction}
      submitLabel="Close clearance"
    >
      {(state) => (
        <div className="grid gap-4">
          <input type="hidden" name="id" value={id} />
          <Field label="Clearance evidence" htmlFor="evidenceReference" error={state.fieldErrors?.evidenceReference}>
            <Input {...errorProps(state, 'evidenceReference')} placeholder="Signed clearance form reference" />
          </Field>
          <Field label="Notes" htmlFor="notes" error={state.fieldErrors?.notes}>
            <Textarea {...errorProps(state, 'notes')} rows={2} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="notCleared" className="size-4" />
            Close as not cleared
          </label>
        </div>
      )}
    </FormDialog>
  )
}

export function DepartmentTransferApprovalForm({ id, trigger }: { id: string; trigger: React.ReactElement }) {
  return (
    <FormDialog
      trigger={trigger}
      title="Approve retained assets"
      description="As the new Department Head, confirm the retained assets move to your department with the employee."
      action={approveDepartmentTransferAction}
      submitLabel="Approve transfer"
    >
      {(state) => (
        <div className="grid gap-4">
          <input type="hidden" name="id" value={id} />
          <Field label="Approval note" htmlFor="comments" error={state.fieldErrors?.comments}>
            <Textarea {...errorProps(state, 'comments')} rows={2} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}
