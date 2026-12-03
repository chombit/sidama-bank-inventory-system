'use client'

import { FormDialog } from '@/components/data/form-dialog'
import { cancelRequest } from '@/app/actions/requests'

export function CancelRequestForm({
  requestId,
  reference,
  trigger,
}: {
  requestId: string
  reference: string
  trigger: React.ReactElement
}) {
  return (
    <FormDialog
      trigger={trigger}
      title={`Cancel ${reference}?`}
      description="A cancelled request cannot be resubmitted. Raise a new request if the need remains."
      action={cancelRequest}
      submitLabel="Cancel request"
    >
      {() => <input type="hidden" name="id" value={requestId} />}
    </FormDialog>
  )
}
