'use client'

import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { Button } from '@/components/ui/button'
import { PERMISSION_GROUPS, PROTECTED_SYSTEM_ADMIN_PERMISSIONS, type Permission } from '@/lib/rbac'
import type { Role, RoleChangeRequest } from '@/lib/types'
import {
  archiveRoleFormAction,
  assignRoleFormAction,
  createRoleFormAction,
  decideRoleFormAction,
  editRoleFormAction,
  withdrawRoleChangeRequestAction,
} from '@/app/actions/role-governance'

export function CreateRoleForm({ trigger }: { trigger: React.ReactElement }) {
  return (
    <FormDialog trigger={trigger} title="Request custom role" description="A custom role is not available until a different System Administrator approves the request." action={createRoleFormAction} submitLabel="Submit request" wide>
      {(state) => (
        <div className="grid gap-4">
          <Field label="Role name" htmlFor="name" error={state.fieldErrors?.name}><Input name="name" required /></Field>
          <Field label="Description" htmlFor="description" error={state.fieldErrors?.description}><Textarea name="description" /></Field>
          <PermissionFields />
          <Field label="Business reason" htmlFor="businessReason" error={state.fieldErrors?.businessReason}><Textarea name="businessReason" minLength={10} required /></Field>
        </div>
      )}
    </FormDialog>
  )
}

export function EditRoleForm({ role, trigger }: { role: Role; trigger: React.ReactElement }) {
  return (
    <FormDialog trigger={trigger} title={`Edit ${role.name}`} description="Changes create an approval request. Existing sessions are unaffected until approval." action={editRoleFormAction} submitLabel="Submit changes" wide>
      {(state) => (
        <div className="grid gap-4">
          <input type="hidden" name="roleId" value={role.id} />
          <Field label="Role name" htmlFor="name" error={state.fieldErrors?.name}><Input name="name" defaultValue={role.name} required /></Field>
          <Field label="Description" htmlFor="description" error={state.fieldErrors?.description}><Textarea name="description" defaultValue={role.description} /></Field>
          <PermissionFields selected={role.permissions} protectedRole={role.id === 'system_admin'} />
          <Field label="Business reason" htmlFor="businessReason" error={state.fieldErrors?.businessReason}><Textarea name="businessReason" minLength={10} required /></Field>
        </div>
      )}
    </FormDialog>
  )
}

function PermissionFields({ selected = [], protectedRole = false }: { selected?: Permission[]; protectedRole?: boolean }) {
  return (
    <div className="grid max-h-72 gap-4 overflow-y-auto rounded-lg border p-3">
      {PERMISSION_GROUPS.map((group) => (
        <fieldset key={group.label} className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">{group.label}</legend>
          {group.permissions.map((permission) => {
            const protectedPermission = protectedRole && PROTECTED_SYSTEM_ADMIN_PERMISSIONS.includes(permission as typeof PROTECTED_SYSTEM_ADMIN_PERMISSIONS[number])
            return (
              <label key={permission} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="permission" value={permission} defaultChecked={selected.includes(permission) || protectedPermission} disabled={protectedPermission} />
                <span>{permission}</span>
              </label>
            )
          })}
        </fieldset>
      ))}
    </div>
  )
}

export function ArchiveRoleForm({ role, trigger }: { role: Role; trigger: React.ReactElement }) {
  return (
    <FormDialog trigger={trigger} title={`Archive ${role.name}`} description="Archival requires approval, no active assignments and no pending role requests." action={archiveRoleFormAction} submitLabel="Request archival">
      {(state) => (
        <div className="grid gap-4">
          <input type="hidden" name="roleId" value={role.id} />
          <Field label="Business reason" htmlFor="businessReason" error={state.fieldErrors?.businessReason}><Textarea name="businessReason" minLength={10} required /></Field>
        </div>
      )}
    </FormDialog>
  )
}

export function AssignRoleForm({ users, roles, trigger }: { users: { id: string; fullName: string }[]; roles: Role[]; trigger: React.ReactElement }) {
  return (
    <FormDialog trigger={trigger} title="Request role replacement" description="A different active System Administrator must approve this change." action={assignRoleFormAction} submitLabel="Submit request">
      {(state) => (
        <div className="grid gap-4">
          <Field label="User" htmlFor="userId"><NativeSelect name="userId" required>{users.map((user) => <option key={user.id} value={user.id}>{user.fullName}</option>)}</NativeSelect></Field>
          <Field label="New role" htmlFor="roleId"><NativeSelect name="roleId" required>{roles.filter((role) => role.status === 'active').map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</NativeSelect></Field>
          <Field label="Business reason" htmlFor="businessReason" error={state.fieldErrors?.businessReason}><Textarea name="businessReason" minLength={10} required /></Field>
        </div>
      )}
    </FormDialog>
  )
}

export function DecideRoleRequestForm({ request }: { request: RoleChangeRequest }) {
  return (
    <FormDialog trigger={<Button variant="outline" size="sm">Decide</Button>} title="Decide role change" description={`Request: ${request.requestType.replaceAll('_', ' ')}`} action={decideRoleFormAction} submitLabel="Submit decision">
      {(state) => (
        <div className="grid gap-4">
          <input type="hidden" name="requestId" value={request.id} />
          <Field label="Decision" htmlFor="decision"><NativeSelect name="decision" required><option value="approved">Approve</option><option value="rejected">Reject</option></NativeSelect></Field>
          <Field label="Comment" htmlFor="decisionComment" error={state.fieldErrors?.decisionComment}><Textarea name="decisionComment" /></Field>
        </div>
      )}
    </FormDialog>
  )
}

export function WithdrawRoleRequestForm({ request }: { request: RoleChangeRequest }) {
  return (
    <FormDialog trigger={<Button variant="outline" size="sm">Withdraw</Button>} title="Withdraw role change request" description="This pending request will be withdrawn and cannot be approved." action={async (_prev, formData) => withdrawRoleChangeRequestAction(String(formData.get('requestId') ?? ''))} submitLabel="Withdraw request">
      {() => <input type="hidden" name="requestId" value={request.id} />}
    </FormDialog>
  )
}
