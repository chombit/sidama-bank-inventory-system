'use client'

import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { saveLocation } from '@/app/actions/organisation'
import { LOCATION_TYPE_LABELS, type Location } from '@/lib/types'

interface Custodian {
  id: string
  fullName: string
  branchId: string
  roleName: string
}

export function LocationForm({
  location,
  branches,
  custodians,
  trigger,
}: {
  location?: Location
  branches: { id: string; name: string }[]
  custodians: Custodian[]
  trigger: React.ReactElement
}) {
  return (
    <FormDialog
      trigger={trigger}
      title={location ? `Edit ${location.name}` : 'New location'}
      description="Custodians are accountable for stock held at the location."
      action={saveLocation}
      submitLabel={location ? 'Save changes' : 'Create location'}
    >
      {(state) => <Fields location={location} branches={branches} custodians={custodians} state={state} />}
    </FormDialog>
  )
}

function Fields({
  location,
  branches,
  custodians,
  state,
}: {
  location?: Location
  branches: { id: string; name: string }[]
  custodians: Custodian[]
  state: Parameters<typeof errorProps>[0]
}) {
  const [branchId, setBranchId] = useState(location?.branchId ?? branches[0]?.id ?? '')
  const eligible = custodians.filter((c) => c.branchId === branchId)

  return (
    <>
      <input type="hidden" name="id" value={location?.id ?? ''} />
      <Field label="Location name" htmlFor="name" error={state.fieldErrors?.name}>
        <Input {...errorProps(state, 'name')} defaultValue={location?.name} required autoComplete="off" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Type" htmlFor="type" error={state.fieldErrors?.type}>
          <NativeSelect {...errorProps(state, 'type')} defaultValue={location?.type ?? 'store'}>
            {Object.entries(LOCATION_TYPE_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Status" htmlFor="status" error={state.fieldErrors?.status}>
          <NativeSelect {...errorProps(state, 'status')} defaultValue={location?.status ?? 'active'}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </NativeSelect>
        </Field>
      </div>
      <Field label="Branch" htmlFor="branchId" error={state.fieldErrors?.branchId}>
        <NativeSelect {...errorProps(state, 'branchId')} value={branchId} onChange={(e) => setBranchId(e.target.value)}>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <Field
        label="Custodian"
        htmlFor="custodianUserId"
        error={state.fieldErrors?.custodianUserId}
        hint="Only active storekeepers, facility officers and branch managers in this branch."
      >
        <NativeSelect
          key={branchId}
          {...errorProps(state, 'custodianUserId')}
          defaultValue={location?.branchId === branchId ? (location?.custodianUserId ?? '') : ''}
        >
          <option value="">Unassigned</option>
          {eligible.map((c) => (
            <option key={c.id} value={c.id}>
              {c.fullName} · {c.roleName}
            </option>
          ))}
        </NativeSelect>
      </Field>
    </>
  )
}
