'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState } from '@/lib/types'
import { writeAudit } from '@/lib/server/audit'
import { transaction } from '@/lib/server/db'
import { getSession } from '@/lib/server/session'
import { UNAUTHORIZED, formObject, validationError } from '@/lib/server/action-utils'

const acknowledgementSchema = z.object({
  id: z.string().min(1),
  reference: z.string().trim().min(3, 'Record the signed acknowledgement reference').max(255),
  receivedQuantity: z.preprocess(
    (value) => (value === '' || value == null ? undefined : value),
    z.coerce.number().int('Whole units only').min(0).optional(),
  ),
  notes: z.string().trim().max(1000).optional().transform((value) => value || ''),
})

class GivError extends Error {}

/**
 * Employee receipt acknowledgement.
 *
 * This is deliberately not an Asset Management Officer action: the signed acknowledgement is
 * an authenticated statement by the employee who received the items (or asset
 * custody). The Asset Management Officer records the issue; the recipient records receipt.
 */
export async function recordAcknowledgementAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const ctx = await getSession()
  if (!ctx) return UNAUTHORIZED
  const parsed = acknowledgementSchema.safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  const { id, reference, receivedQuantity, notes } = parsed.data

  try {
    const message = await transaction(async (tx) => {
      const giv = await tx.queryOne<{
        id: string
        givNumber: string
        requestId: string | null
        issuedToUser: string | null
        acknowledgementReference: string | null
      }>(
        `SELECT id, giv_number AS "givNumber", request_id AS "requestId",
                issued_to_user AS "issuedToUser",
                acknowledgement_reference AS "acknowledgementReference"
         FROM goods_issue_vouchers WHERE id = $1 FOR UPDATE`,
        [id],
      )
      if (!giv) throw new GivError('Goods issue voucher not found.')
      if (!giv.issuedToUser || giv.issuedToUser !== ctx.user.id) {
        throw new GivError(
          'Only the employee named as the recipient on this voucher can acknowledge receipt.',
        )
      }
      if (giv.acknowledgementReference) {
        throw new GivError('This goods issue voucher has already been acknowledged.')
      }

      const items = await tx.query<{
        id: number | string
        quantity: number
        fixedAssetId: string | null
        assetDepartmentId: string | null
        assetLocationId: string | null
      }>(
        `SELECT gi.id, gi.quantity, gi.fixed_asset_id AS "fixedAssetId",
                fa.department_id AS "assetDepartmentId", fa.location_id AS "assetLocationId"
         FROM giv_items gi
         LEFT JOIN fixed_assets fa ON fa.id = gi.fixed_asset_id
         WHERE gi.giv_id = $1 ORDER BY gi.id FOR UPDATE`,
        [giv.id],
      )
      const totalIssued = items.reduce((sum, item) => sum + Number(item.quantity), 0)
      const totalReceived = receivedQuantity ?? totalIssued
      if (totalReceived > totalIssued) {
        throw new GivError(`You cannot acknowledge more than the ${totalIssued} unit(s) issued.`)
      }

      let remainingReceived = totalReceived
      for (const item of items) {
        const lineReceived = Math.min(Number(item.quantity), remainingReceived)
        remainingReceived -= lineReceived
        await tx.query(`UPDATE giv_items SET received_quantity = $1 WHERE id = $2`, [
          lineReceived,
          item.id,
        ])
        if (item.fixedAssetId && lineReceived > 0) {
          await tx.query(
            `INSERT INTO asset_events
              (asset_id, event_type, to_user_id, to_name, department_id, location_id,
               acknowledgement_reference, reference_type, reference_id, details, performed_by, performed_at)
             VALUES ($1,'acknowledged',$2,$3,$4,$5,$6,'giv',$7,$8,$2,$9)`,
            [
              item.fixedAssetId,
              ctx.user.id,
              ctx.user.fullName,
              item.assetDepartmentId,
              item.assetLocationId,
              reference,
              giv.id,
              `Employee acknowledged custody of ${giv.givNumber}.`,
              new Date().toISOString(),
            ],
          )
        }
      }

      const acknowledgedAt = new Date().toISOString()
      await tx.query(
        `UPDATE goods_issue_vouchers
         SET acknowledgement_reference = $1, acknowledged_by = $2, acknowledged_at = $3,
             received_quantity = $4
         WHERE id = $5`,
        [reference, ctx.user.id, acknowledgedAt, totalReceived, giv.id],
      )

      await writeAudit(
        {
          userId: ctx.user.id,
          username: ctx.user.username,
          action: 'ACKNOWLEDGEMENT_RECORDED',
          entityType: 'giv',
          entityId: giv.id,
          oldValue: { acknowledgementReference: null, receivedQuantity: null },
          newValue: {
            acknowledgementReference: reference,
            acknowledgedBy: ctx.user.id,
            acknowledgedByUsername: ctx.user.username,
            receivedQuantity: totalReceived,
            issuedQuantity: totalIssued,
            requestId: giv.requestId,
            fixedAssetIds: items.map((item) => item.fixedAssetId).filter(Boolean),
            notes,
          },
        },
        tx.query,
      )

      if (giv.requestId) {
        await writeAudit(
          {
            userId: ctx.user.id,
            username: ctx.user.username,
            action: 'ACKNOWLEDGEMENT_RECORDED',
            entityType: 'request',
            entityId: giv.requestId,
            newValue: {
              givId: giv.id,
              givNumber: giv.givNumber,
              acknowledgedBy: ctx.user.id,
              receivedQuantity: totalReceived,
            },
          },
          tx.query,
        )
      }

      return `${giv.givNumber} acknowledged: ${totalReceived} of ${totalIssued} unit(s) received`
    })

    revalidatePath('/giv')
    revalidatePath(`/giv/${id}`)
    revalidatePath('/requests')
    return { status: 'success', message }
  } catch (error) {
    if (error instanceof GivError) return { status: 'error', message: error.message }
    throw error
  }
}
