'use client'

import { useActionState, useEffect } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import type { ActionState, AssetCondition, AssetStatus, FixedAsset } from '@/lib/types'
import {
  ASSET_CONDITION_LABELS,
  ASSET_LOSS_TYPE_LABELS,
  DISPOSAL_METHOD_LABELS,
  MAINTENANCE_ROUTE_LABELS,
} from '@/lib/types'
import {
  advanceMaintenanceAction,
  assignAssetAction,
  completeDisposalAction,
  createAssetTransferAction,
  decideAssetTransferAction,
  decideLossAction,
  decideMaintenanceAction,
  decideDisposalAction,
  investigateLossAction,
  receiveAssetTransferAction,
  registerAssetAction,
  reportLossAction,
  reportMaintenanceAction,
  requestDisposalAction,
  reviewMaintenanceAction,
} from '@/app/actions/assets'

type Action = (prev: ActionState, formData: FormData) => Promise<ActionState>

export function AssetForm({
  trigger,
  departments,
  locations,
  users,
}: {
  trigger: React.ReactElement
  departments: { id: string; name: string }[]
  locations: { id: string; name: string }[]
  users: { id: string; fullName: string }[]
}) {
  const categories = ['Computers & IT', 'Furniture & fittings', 'Vehicles', 'Equipment', 'Buildings', 'Other']
  return (
    <FormDialog
      trigger={trigger}
      title="Register a fixed asset"
      description="Each asset receives a unique Asset ID that is never reused, even after disposal."
      action={registerAssetAction}
      submitLabel="Register asset"
      wide
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Asset name" htmlFor="name" error={state.fieldErrors?.name} className="sm:col-span-2">
            <Input {...errorProps(state, 'name')} placeholder="e.g. Dell Latitude 5540 laptop" />
          </Field>
          <Field label="Category" htmlFor="category" error={state.fieldErrors?.category}>
            <NativeSelect {...errorProps(state, 'category')}>
              {categories.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Make / model" htmlFor="makeModel" error={state.fieldErrors?.makeModel}>
            <Input {...errorProps(state, 'makeModel')} placeholder="Dell Latitude 5540" />
          </Field>
          <Field label="Serial number" htmlFor="serialNumber" error={state.fieldErrors?.serialNumber}>
            <Input {...errorProps(state, 'serialNumber')} placeholder="Manufacturer serial" />
          </Field>
          <Field label="Acquisition date" htmlFor="acquisitionDate" error={state.fieldErrors?.acquisitionDate}>
            <Input {...errorProps(state, 'acquisitionDate')} type="date" />
          </Field>
          <Field label="Acquisition cost (Birr)" htmlFor="acquisitionCost" error={state.fieldErrors?.acquisitionCost}>
            <Input {...errorProps(state, 'acquisitionCost')} type="number" min={0} step="0.01" className="tabular-nums" />
          </Field>
          <Field label="Condition" htmlFor="conditionStatus" error={state.fieldErrors?.conditionStatus}>
            <NativeSelect {...errorProps(state, 'conditionStatus')} defaultValue="good">
              {Object.entries(ASSET_CONDITION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Department" htmlFor="departmentId" error={state.fieldErrors?.departmentId}>
            <NativeSelect {...errorProps(state, 'departmentId')}>
              <option value="">Unassigned</option>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Location" htmlFor="locationId" error={state.fieldErrors?.locationId}>
            <NativeSelect {...errorProps(state, 'locationId')}>
              <option value="">Unassigned</option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field
            label="Custodian (optional)"
            htmlFor="custodianUserId"
            error={state.fieldErrors?.custodianUserId}
            hint="Leave blank to hold the asset in store."
          >
            <NativeSelect {...errorProps(state, 'custodianUserId')}>
              <option value="">In store</option>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.fullName}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Description" htmlFor="description" error={state.fieldErrors?.description} className="sm:col-span-2">
            <Textarea {...errorProps(state, 'description')} rows={2} placeholder="Specification, accessories, remarks" />
          </Field>
          <Field
            label="Signed acknowledgement"
            htmlFor="acknowledgementReference"
            error={state.fieldErrors?.acknowledgementReference}
            className="sm:col-span-2"
          >
            <Input {...errorProps(state, 'acknowledgementReference')} placeholder="Form number or scan reference" />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function AssignAssetForm({
  trigger,
  assets,
  departments,
  locations,
  users,
}: {
  trigger: React.ReactElement
  assets: FixedAsset[]
  departments: { id: string; name: string }[]
  locations: { id: string; name: string }[]
  users: { id: string; fullName: string }[]
}) {
  return (
    <FormDialog
      trigger={trigger}
      title="Assign an asset to an employee"
      description="The asset stays pending until the named employee personally acknowledges receipt from My assets."
      action={assignAssetAction}
      submitLabel="Assign asset"
      wide
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Asset" htmlFor="assetId" error={state.fieldErrors?.assetId} className="sm:col-span-2">
            <NativeSelect {...errorProps(state, 'assetId')}>
              {assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.assetCode} — {asset.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Employee" htmlFor="toUserId" error={state.fieldErrors?.toUserId}>
            <NativeSelect {...errorProps(state, 'toUserId')}>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.fullName}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Employee number" htmlFor="employeeNumber" error={state.fieldErrors?.employeeNumber}>
            <Input {...errorProps(state, 'employeeNumber')} placeholder="e.g. SB-0421" />
          </Field>
          <Field label="Department" htmlFor="departmentId" error={state.fieldErrors?.departmentId}>
            <NativeSelect {...errorProps(state, 'departmentId')}>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Location" htmlFor="locationId" error={state.fieldErrors?.locationId}>
            <NativeSelect {...errorProps(state, 'locationId')}>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Condition at assignment" htmlFor="conditionStatus" error={state.fieldErrors?.conditionStatus}>
            <NativeSelect {...errorProps(state, 'conditionStatus')} defaultValue="good">
              {Object.entries(ASSET_CONDITION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field
            label="Assignment reason"
            htmlFor="assignmentReason"
            error={state.fieldErrors?.assignmentReason}
            className="sm:col-span-2"
          >
            <Input
              {...errorProps(state, 'assignmentReason')}
              placeholder="e.g. Replacement laptop for the customer service desk"
            />
          </Field>
          <Field
            label="Assignment reference"
            htmlFor="assignmentReference"
            error={state.fieldErrors?.assignmentReference}
            hint="Optional handover form or memo reference."
          >
            <Input {...errorProps(state, 'assignmentReference')} placeholder="e.g. HND-2026-0042" />
          </Field>
          <Field label="Notes" htmlFor="notes" error={state.fieldErrors?.notes}>
            <Textarea {...errorProps(state, 'notes')} rows={2} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function AssetTransferForm({
  trigger,
  assets,
  departments,
  locations,
  users,
}: {
  trigger: React.ReactElement
  assets: FixedAsset[]
  departments: { id: string; name: string }[]
  locations: { id: string; name: string }[]
  users: { id: string; fullName: string }[]
}) {
  return (
    <FormDialog
      trigger={trigger}
      title="Initiate an asset transfer"
      description="Custody moves only when the receiving department approves and the signed acknowledgement is recorded."
      action={createAssetTransferAction}
      submitLabel="Raise transfer"
      wide
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Asset" htmlFor="assetId" error={state.fieldErrors?.assetId} className="sm:col-span-2">
            <NativeSelect {...errorProps(state, 'assetId')}>
              {assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.assetCode} — {asset.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Receiving employee" htmlFor="toUserId" error={state.fieldErrors?.toUserId}>
            <NativeSelect {...errorProps(state, 'toUserId')}>
              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.fullName}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Employee number" htmlFor="toEmployeeNumber" error={state.fieldErrors?.toEmployeeNumber}>
            <Input {...errorProps(state, 'toEmployeeNumber')} placeholder="e.g. SB-0421" />
          </Field>
          <Field label="Receiving department" htmlFor="toDepartmentId" error={state.fieldErrors?.toDepartmentId}>
            <NativeSelect {...errorProps(state, 'toDepartmentId')}>
              {departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Receiving location" htmlFor="toLocationId" error={state.fieldErrors?.toLocationId}>
            <NativeSelect {...errorProps(state, 'toLocationId')}>
              <option value="">Not recorded</option>
              {locations.map((location) => (
                <option key={location.id} value={location.id}>
                  {location.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Condition before transfer" htmlFor="conditionBefore" error={state.fieldErrors?.conditionBefore}>
            <NativeSelect {...errorProps(state, 'conditionBefore')} defaultValue="good">
              {Object.entries(ASSET_CONDITION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Reason" htmlFor="reason" error={state.fieldErrors?.reason} className="sm:col-span-2">
            <Textarea {...errorProps(state, 'reason')} rows={2} placeholder="Why is the asset moving?" />
          </Field>
          <Field label="Notes" htmlFor="notes" error={state.fieldErrors?.notes} className="sm:col-span-2">
            <Textarea {...errorProps(state, 'notes')} rows={2} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function ReceiveTransferForm({
  transferId,
  trigger,
}: {
  transferId: string
  trigger: React.ReactElement
}) {
  return (
    <FormDialog
      trigger={trigger}
      title="Receive the asset"
      description="Record the condition on receipt and the signed acknowledgement to complete custody transfer."
      action={receiveAssetTransferAction}
      submitLabel="Complete transfer"
    >
      {(state) => (
        <div className="grid gap-4">
          <input type="hidden" name="id" value={transferId} />
          <Field label="Condition on receipt" htmlFor="conditionOnReceipt" error={state.fieldErrors?.conditionOnReceipt}>
            <NativeSelect {...errorProps(state, 'conditionOnReceipt')} defaultValue="good">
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

export function MaintenanceReportForm({ trigger, assets }: { trigger: React.ReactElement; assets: FixedAsset[] }) {
  return (
    <FormDialog
      trigger={trigger}
      title="Report a fault"
      description="The Asset Management Officer reviews the fault and records the diagnosis and repair route."
      action={reportMaintenanceAction}
      submitLabel="Report fault"
      wide
    >
      {(state) => (
        <div className="grid gap-4">
          <Field label="Asset" htmlFor="assetId" error={state.fieldErrors?.assetId}>
            <NativeSelect {...errorProps(state, 'assetId')}>
              {assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.assetCode} — {asset.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Fault description" htmlFor="faultDescription" error={state.fieldErrors?.faultDescription}>
            <Textarea {...errorProps(state, 'faultDescription')} rows={3} placeholder="What is wrong with the asset?" />
          </Field>
          <Field label="Photo or report reference" htmlFor="evidenceReference" error={state.fieldErrors?.evidenceReference}>
            <Input {...errorProps(state, 'evidenceReference')} placeholder="Photo path or incident reference" />
          </Field>
          <Field label="Notes" htmlFor="notes" error={state.fieldErrors?.notes}>
            <Textarea {...errorProps(state, 'notes')} rows={2} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function MaintenanceReviewForm({
  id,
  trigger,
}: {
  id: string
  trigger: React.ReactElement
}) {
  return (
    <FormDialog
      trigger={trigger}
      title="Review the maintenance request"
      description="Repairs above the cost threshold are escalated to the Approving Authority."
      action={reviewMaintenanceAction}
      submitLabel="Save review"
      wide
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="id" value={id} />
          <Field label="Diagnosis" htmlFor="diagnosis" error={state.fieldErrors?.diagnosis} className="sm:col-span-2">
            <Textarea {...errorProps(state, 'diagnosis')} rows={2} />
          </Field>
          <Field label="Repair route" htmlFor="route" error={state.fieldErrors?.route}>
            <NativeSelect {...errorProps(state, 'route')} defaultValue="internal">
              {Object.entries(MAINTENANCE_ROUTE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Vendor (external route)" htmlFor="vendor" error={state.fieldErrors?.vendor}>
            <Input {...errorProps(state, 'vendor')} placeholder="Vendor name" />
          </Field>
          <Field label="Estimated cost (Birr)" htmlFor="estimatedCost" error={state.fieldErrors?.estimatedCost}>
            <Input {...errorProps(state, 'estimatedCost')} type="number" min={0} step="0.01" className="tabular-nums" />
          </Field>
          <Field label="Scheduled for" htmlFor="scheduledFor" error={state.fieldErrors?.scheduledFor}>
            <Input {...errorProps(state, 'scheduledFor')} type="date" />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function MaintenanceAdvanceForm({
  id,
  status,
  trigger,
}: {
  id: string
  status: 'in_repair' | 'repaired' | 'returned' | 'unrepairable'
  trigger: React.ReactElement
}) {
  const labels: Record<string, string> = {
    in_repair: 'Send for repair',
    repaired: 'Mark repaired',
    returned: 'Return to custodian',
    unrepairable: 'Mark unrepairable',
  }
  return (
    <FormDialog
      trigger={trigger}
      title={labels[status]}
      description="The asset status and custodian history are updated from this record."
      action={advanceMaintenanceAction}
      submitLabel={labels[status]}
    >
      {(state) => (
        <div className="grid gap-4">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="status" value={status} />
          <Field label="Final condition" htmlFor="finalCondition" error={state.fieldErrors?.finalCondition}>
            <NativeSelect {...errorProps(state, 'finalCondition')} defaultValue="good">
              {Object.entries(ASSET_CONDITION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Repair cost (Birr)" htmlFor="repairCost" error={state.fieldErrors?.repairCost}>
            <Input {...errorProps(state, 'repairCost')} type="number" min={0} step="0.01" className="tabular-nums" />
          </Field>
          {status === 'returned' && (
            <Field
              label="Custodian acknowledgement"
              htmlFor="acknowledgementReference"
              error={state.fieldErrors?.acknowledgementReference}
            >
              <Input {...errorProps(state, 'acknowledgementReference')} placeholder="Form number or scan reference" />
            </Field>
          )}
          <Field label="Notes" htmlFor="notes" error={state.fieldErrors?.notes}>
            <Textarea {...errorProps(state, 'notes')} rows={2} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function LossReportForm({ trigger, assets }: { trigger: React.ReactElement; assets: FixedAsset[] }) {
  return (
    <FormDialog
      trigger={trigger}
      title="Report a lost, missing or stolen asset"
      description="The asset is blocked from transfer, maintenance and disposal while the case is open."
      action={reportLossAction}
      submitLabel="Report loss"
      wide
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Asset" htmlFor="assetId" error={state.fieldErrors?.assetId} className="sm:col-span-2">
            <NativeSelect {...errorProps(state, 'assetId')}>
              {assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.assetCode} — {asset.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Type" htmlFor="lossType" error={state.fieldErrors?.lossType}>
            <NativeSelect {...errorProps(state, 'lossType')}>
              {Object.entries(ASSET_LOSS_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Evidence reference" htmlFor="evidenceReference" error={state.fieldErrors?.evidenceReference}>
            <Input {...errorProps(state, 'evidenceReference')} placeholder="Police or incident report" />
          </Field>
          <Field
            label="Circumstances"
            htmlFor="circumstances"
            error={state.fieldErrors?.circumstances}
            className="sm:col-span-2"
          >
            <Textarea {...errorProps(state, 'circumstances')} rows={3} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function LossInvestigateForm({ id, trigger }: { id: string; trigger: React.ReactElement }) {
  return (
    <FormDialog
      trigger={trigger}
      title="Record the investigation"
      description="If the asset is recovered, its previous status is restored. Otherwise the case goes to the Approving Authority."
      action={investigateLossAction}
      submitLabel="Save findings"
      wide
    >
      {(state) => (
        <div className="grid gap-4">
          <input type="hidden" name="id" value={id} />
          <Field label="Findings" htmlFor="findings" error={state.fieldErrors?.findings}>
            <Textarea {...errorProps(state, 'findings')} rows={3} />
          </Field>
          <Field label="Responsible party (if established)" htmlFor="responsibleParty" error={state.fieldErrors?.responsibleParty}>
            <Input {...errorProps(state, 'responsibleParty')} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="recovered" className="size-4" />
            The asset has been recovered
          </label>
          <Field label="Notes" htmlFor="notes" error={state.fieldErrors?.notes}>
            <Textarea {...errorProps(state, 'notes')} rows={2} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function LossDecisionForm({ id, trigger }: { id: string; trigger: React.ReactElement }) {
  return (
    <FormDialog
      trigger={trigger}
      title="Close the loss case"
      description="Only the Approving Authority may write an asset off or record recovery."
      action={decideLossAction}
      submitLabel="Record decision"
    >
      {(state) => (
        <div className="grid gap-4">
          <input type="hidden" name="id" value={id} />
          <Field label="Outcome" htmlFor="decision" error={state.fieldErrors?.decision}>
            <NativeSelect {...errorProps(state, 'decision')}>
              <option value="written_off">Write off as lost</option>
              <option value="recovered">Recovered</option>
            </NativeSelect>
          </Field>
          <Field label="Decision reference" htmlFor="decisionReference" error={state.fieldErrors?.decisionReference}>
            <Input {...errorProps(state, 'decisionReference')} placeholder="Policy or committee decision reference" />
          </Field>
          <Field label="Comments" htmlFor="comments" error={state.fieldErrors?.comments}>
            <Textarea {...errorProps(state, 'comments')} rows={2} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function DisposalRequestForm({ trigger, assets }: { trigger: React.ReactElement; assets: FixedAsset[] }) {
  return (
    <FormDialog
      trigger={trigger}
      title="Raise a disposal request"
      description="The Approving Authority reviews the request. The requester cannot approve it."
      action={requestDisposalAction}
      submitLabel="Raise request"
      wide
    >
      {(state) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Asset" htmlFor="assetId" error={state.fieldErrors?.assetId} className="sm:col-span-2">
            <NativeSelect {...errorProps(state, 'assetId')}>
              {assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.assetCode} — {asset.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Proposed method" htmlFor="proposedMethod" error={state.fieldErrors?.proposedMethod}>
            <NativeSelect {...errorProps(state, 'proposedMethod')}>
              {Object.entries(DISPOSAL_METHOD_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Condition notes" htmlFor="conditionNotes" error={state.fieldErrors?.conditionNotes}>
            <Input {...errorProps(state, 'conditionNotes')} />
          </Field>
          <Field label="Reason" htmlFor="reason" error={state.fieldErrors?.reason} className="sm:col-span-2">
            <Textarea {...errorProps(state, 'reason')} rows={2} />
          </Field>
          <Field
            label="Inspection results"
            htmlFor="inspectionResults"
            error={state.fieldErrors?.inspectionResults}
            className="sm:col-span-2"
          >
            <Textarea {...errorProps(state, 'inspectionResults')} rows={2} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

export function DisposalCompleteForm({ id, trigger }: { id: string; trigger: React.ReactElement }) {
  return (
    <FormDialog
      trigger={trigger}
      title="Complete the disposal"
      description="Record the method used and the supporting document. The Asset ID is retired but never reused."
      action={completeDisposalAction}
      submitLabel="Complete disposal"
    >
      {(state) => (
        <div className="grid gap-4">
          <input type="hidden" name="id" value={id} />
          <Field label="Method used" htmlFor="method" error={state.fieldErrors?.method}>
            <NativeSelect {...errorProps(state, 'method')}>
              {Object.entries(DISPOSAL_METHOD_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Supporting document" htmlFor="evidenceReference" error={state.fieldErrors?.evidenceReference}>
            <Input {...errorProps(state, 'evidenceReference')} placeholder="Sale agreement, donation letter, etc." />
          </Field>
          <Field label="Notes" htmlFor="notes" error={state.fieldErrors?.notes}>
            <Textarea {...errorProps(state, 'notes')} rows={2} />
          </Field>
        </div>
      )}
    </FormDialog>
  )
}

/** Shared approve/reject control for transfers, repairs and disposals. */
export function DecisionButtons({
  action,
  id,
  approveLabel = 'Approve',
  rejectLabel = 'Reject',
  requireComment = false,
}: {
  action: Action
  id: string
  approveLabel?: string
  rejectLabel?: string
  requireComment?: boolean
}) {
  const [state, formAction, pending] = useActionState(action, { status: 'idle' } as ActionState)
  useEffect(() => {
    if (state.status === 'success') toast.success(state.message ?? 'Saved')
    if (state.status === 'error' && state.message) toast.error(state.message)
  }, [state])
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <Input
        name="comments"
        placeholder={requireComment ? 'Comment' : 'Optional comment'}
        className="h-8 w-44"
        aria-label="Decision comment"
      />
      <Button type="submit" name="decision" value="approved" size="sm" disabled={pending}>
        {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
        {approveLabel}
      </Button>
      <Button type="submit" name="decision" value="rejected" size="sm" variant="outline" disabled={pending}>
        {rejectLabel}
      </Button>
      {state.status === 'error' && state.fieldErrors?.comments?.[0] && (
        <span className="text-xs text-destructive">{state.fieldErrors.comments[0]}</span>
      )}
    </form>
  )
}

export const DECISION_ACTION_BY_KIND = {
  transfer: decideAssetTransferAction,
  maintenance: decideMaintenanceAction,
  disposal: decideDisposalAction,
} satisfies Record<string, Action>

export type AssetStatusOption = { value: AssetStatus; label: string }
export type ConditionOption = { value: AssetCondition; label: string }
