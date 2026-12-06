'use client'

import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { decideAdjustmentAction } from '@/app/actions/adjustments'

export function AdjustmentDecisionForm({
  adjustmentId,
  reference,
  decision,
  trigger,
}: {
  adjustmentId: string
  reference: string
  decision: 'approved' | 'rejected'
  trigger: React.ReactElement
}) {
  const approving = decision === 'approved'
  return (
    <FormDialog
      trigger={trigger}
      title={`${approving ? 'Approve' : 'Reject'} ${reference}`}
      description={
        approving
          ? 'Approval posts the adjustment to the stock ledger. The original ledger entries remain unchanged.'
          : 'Rejection closes the adjustment without changing any stock balance.'
      }
      action={decideAdjustmentAction}
      submitLabel={approving ? 'Approve and post' : 'Reject adjustment'}
    >
      {(state) => (
        <>
          <input type="hidden" name="id" value={adjustmentId} />
          <input type="hidden" name="decision" value={decision} />
          <Field
            label="Comments"
            htmlFor="comments"
            error={state.fieldErrors?.comments}
            hint={approving ? 'Optional note for the audit trail.' : 'Explain why the adjustment is rejected.'}
          >
            <Textarea
              {...errorProps(state, 'comments')}
              rows={3}
              placeholder={approving ? 'Checked against the count sheet.' : 'Reason for rejection'}
            />
          </Field>
        </>
      )}
    </FormDialog>
  )
}
