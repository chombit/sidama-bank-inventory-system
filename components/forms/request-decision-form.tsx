'use client'

import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { decideRequest } from '@/app/actions/requests'

export function RequestDecisionForm({
  requestId,
  reference,
  decision,
  trigger,
}: {
  requestId: string
  reference: string
  decision: 'approved' | 'rejected'
  trigger: React.ReactElement
}) {
  const approving = decision === 'approved'
  return (
    <FormDialog
      trigger={trigger}
      title={approving ? `Approve ${reference}` : `Reject ${reference}`}
      description={
        approving
          ? 'Your decision is recorded against your user and cannot be changed.'
          : 'A reason is required and will be visible to the requester and auditors.'
      }
      action={decideRequest}
      submitLabel={approving ? 'Approve request' : 'Reject request'}
    >
      {(state) => (
        <>
          <input type="hidden" name="requestId" value={requestId} />
          <input type="hidden" name="decision" value={decision} />
          <Field
            label={approving ? 'Approval note (optional)' : 'Reason for rejection'}
            htmlFor="comments"
            error={state.fieldErrors?.comments}
            className="sm:col-span-2"
          >
            <Textarea
              {...errorProps(state, 'comments')}
              rows={3}
              required={!approving}
              placeholder={approving ? 'Add a note for the Asset Management Officer…' : 'Explain why this request cannot proceed…'}
            />
          </Field>
        </>
      )}
    </FormDialog>
  )
}
