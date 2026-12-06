'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState } from '@/lib/types'
import { authorizeAction, can, canAccessBranch } from '@/lib/server/access'
import { writeAudit } from '@/lib/server/audit'
import { findLocation } from '@/lib/server/db'
import { findGIV, recordGIVAcknowledgement } from '@/lib/server/queries-giv'
import { UNAUTHORIZED, formObject, validationError } from '@/lib/server/action-utils'

const acknowledgementSchema = z.object({
  id: z.string().min(1),
  reference: z.string().trim().min(3, 'Record the signed form reference or upload path').max(255),
})

export async function recordAcknowledgementAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('giv.manage', 'giv')
  if (!ctx) return UNAUTHORIZED
  const parsed = acknowledgementSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const { id, reference } = parsed.data

  const giv = await findGIV(id)
  if (!giv) return { status: 'error', message: 'Goods issue voucher not found.' }
  const location = await findLocation(giv.locationId)
  if (!location || !canAccessBranch(ctx, location.branchId)) {
    return { status: 'error', message: 'This voucher belongs to another branch.' }
  }
  if (can(ctx, 'scope.own_locations') && location.custodianUserId !== ctx.user.id) {
    return { status: 'error', message: 'You can only record acknowledgements for locations in your custody.' }
  }

  const updated = await recordGIVAcknowledgement(id, reference)
  if (!updated) return { status: 'error', message: 'Goods issue voucher not found.' }

  await writeAudit({
    userId: ctx.user.id,
    username: ctx.user.username,
    action: 'ACKNOWLEDGEMENT_RECORDED',
    entityType: 'giv',
    entityId: id,
    oldValue: { acknowledgementReference: giv.acknowledgementReference },
    newValue: { acknowledgementReference: reference },
  })

  revalidatePath('/giv')
  revalidatePath(`/giv/${id}`)
  return { status: 'success', message: `Acknowledgement recorded for ${giv.givNumber}` }
}
