'use client'

import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { FormDialog, Field, errorProps } from '@/components/data/form-dialog'
import { acknowledgeAssetAssignmentAction } from '@/app/actions/assets'

export function AssetAcknowledgementForm({
  assetId,
  assetCode,
  trigger,
}: {
  assetId: string
  assetCode: string
  trigger: React.ReactElement
}) {
  return (
    <FormDialog
      trigger={trigger}
      title={`Acknowledge receipt of ${assetCode}`}
      description="This confirmation is recorded under your signed-in identity. An Asset Management Officer or administrator cannot acknowledge on your behalf."
      action={acknowledgeAssetAssignmentAction}
      submitLabel="Acknowledge receipt"
    >
      {(state) => (
        <>
          <input type="hidden" name="assetId" value={assetId} />
          <Field
            label="Acknowledgement reference"
            htmlFor="reference"
            error={state.fieldErrors?.reference}
            hint="Optional handover form, delivery note or scan reference."
          >
            <Input {...errorProps(state, 'reference')} placeholder="e.g. ACK-2026-0042" autoComplete="off" />
          </Field>
          <Field
            label="Comments"
            htmlFor="comments"
            error={state.fieldErrors?.comments}
            hint="Optional condition notes or missing accessories."
          >
            <Textarea {...errorProps(state, 'comments')} rows={2} placeholder="e.g. Received with charger and bag" />
          </Field>
          <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
            <input type="checkbox" name="confirm" value="on" className="mt-0.5 size-4 accent-[var(--brand)]" required />
            <span>I confirm that I personally received this asset and accept custody of it.</span>
          </label>
          {state.fieldErrors?.confirm && (
            <p className="text-xs text-destructive">{state.fieldErrors.confirm[0]}</p>
          )}
        </>
      )}
    </FormDialog>
  )
}
