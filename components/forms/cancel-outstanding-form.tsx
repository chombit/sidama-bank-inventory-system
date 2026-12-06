'use client'

import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { NativeSelect } from '@/components/data/native-select'
import { cancelOutstanding } from '@/app/actions/requests'
import { formatNumber } from '@/lib/format'
import type { RequestLine } from '@/lib/types'

export function CancelOutstandingForm({
  requestId,
  reference,
  lines,
  trigger,
}: {
  requestId: string
  reference: string
  lines: RequestLine[]
  trigger: React.ReactElement
}) {
  const cancellable = lines.filter((line) => line.requiresStock && line.remainingQuantity > 0)
  return (
    <FormDialog
      trigger={trigger}
      title={`Cancel outstanding balance on ${reference}`}
      description="The issued quantity stays on record; only the balance that will not be supplied is closed. A reason is required and recorded in the audit trail."
      action={cancelOutstanding}
      submitLabel="Cancel balance"
    >
      {(state) => (
        <>
          <input type="hidden" name="requestId" value={requestId} />
          <Field label="Lines" htmlFor="lineId" error={state.fieldErrors?.lineId}>
            <NativeSelect {...errorProps(state, 'lineId')}>
              <option value="">All outstanding stock lines</option>
              {cancellable.map((line) => (
                <option key={line.id} value={line.id}>
                  {line.itemName} — {formatNumber(line.remainingQuantity)} {line.unitOfMeasurement} outstanding
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field
            label="Reason"
            htmlFor="reason"
            error={state.fieldErrors?.reason}
            hint="For example: requirement withdrawn, department restructured or balance no longer needed."
          >
            <Textarea {...errorProps(state, 'reason')} rows={3} />
          </Field>
        </>
      )}
    </FormDialog>
  )
}
