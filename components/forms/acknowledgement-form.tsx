'use client'

import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { recordAcknowledgementAction } from '@/app/actions/giv'

export function AcknowledgementForm({
  givId,
  givNumber,
  reference,
  issuedQuantity,
  trigger,
}: {
  givId: string
  givNumber: string
  reference: string | null
  issuedQuantity: number
  trigger: React.ReactElement
}) {
  return (
    <FormDialog
      trigger={trigger}
      title={`Acknowledge receipt of ${givNumber}`}
      description="Confirm what you actually received. Your signed-in identity is recorded as the recipient; an Asset Management Officer cannot acknowledge on your behalf."
      action={recordAcknowledgementAction}
      submitLabel="Acknowledge receipt"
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
          <Field
            label="Quantity actually received"
            htmlFor="receivedQuantity"
            error={state.fieldErrors?.receivedQuantity}
            hint={`The voucher issued ${issuedQuantity} unit(s). Leave blank only if you received all of them.`}
          >
            <Input
              {...errorProps(state, 'receivedQuantity')}
              type="number"
              min={0}
              max={issuedQuantity}
              step={1}
              inputMode="numeric"
              defaultValue={issuedQuantity}
              className="tabular-nums"
            />
          </Field>
          <Field
            label="Receipt notes"
            htmlFor="notes"
            error={state.fieldErrors?.notes}
            hint="Optional: condition, missing items or custody remarks."
          >
            <Textarea {...errorProps(state, 'notes')} rows={2} placeholder="e.g. Received in good condition" />
          </Field>
        </>
      )}
    </FormDialog>
  )
}
