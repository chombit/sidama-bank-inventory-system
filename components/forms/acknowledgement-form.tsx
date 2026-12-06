'use client'

import { Input } from '@/components/ui/input'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { recordAcknowledgementAction } from '@/app/actions/giv'

export function AcknowledgementForm({
  givId,
  givNumber,
  reference,
  trigger,
}: {
  givId: string
  givNumber: string
  reference: string | null
  trigger: React.ReactElement
}) {
  return (
    <FormDialog
      trigger={trigger}
      title={`Signed acknowledgement for ${givNumber}`}
      description="Record the signed delivery acknowledgement reference or uploaded scan so the issue is evidenced (3.2)."
      action={recordAcknowledgementAction}
      submitLabel="Save acknowledgement"
    >
      {(state) => (
        <>
          <input type="hidden" name="id" value={givId} />
          <Field
            label="Acknowledgement reference"
            htmlFor="reference"
            error={state.fieldErrors?.reference}
            hint="Document number, link to the scanned form, or storage path."
          >
            <Input
              {...errorProps(state, 'reference')}
              defaultValue={reference ?? ''}
              placeholder="e.g. ACK-2026-0042"
              autoComplete="off"
            />
          </Field>
        </>
      )}
    </FormDialog>
  )
}
