import 'server-only'
import { newId, now, type SqlRunner } from './db'

export type NotificationType =
  | 'low_stock'
  | 'outstanding_balance'
  | 'unlisted_receipt'
  | 'adjustment_decision'
  | 'request_decision'
  | 'asset_transfer'
  | 'asset_maintenance'
  | 'asset_loss'
  | 'asset_disposal'
  | 'asset_verification'
  | 'clearance'
  | 'delegation'

export interface NotificationInput {
  type: NotificationType
  title: string
  body: string
  entityType?: string | null
  entityId?: string | null
}

const STORE_ROLES = ['storekeeper', 'asset_management_officer', 'facility_management_officer']

async function uniqueUserIds(tx: SqlRunner, ids: (string | null | undefined)[]) {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))]
}

/** Insert one notification per recipient, skipping recipients who already have an unread alert for the entity. */
export async function notifyUsers(tx: SqlRunner, userIds: (string | null | undefined)[], input: NotificationInput) {
  const recipients = await uniqueUserIds(tx, userIds)
  const createdAt = now()
  for (const userId of recipients) {
    if (input.entityType && input.entityId) {
      const existing = await tx.queryOne<{ id: string }>(
        `SELECT id FROM notifications
         WHERE user_id = $1 AND type = $2 AND entity_type = $3 AND entity_id = $4 AND read_at IS NULL
         LIMIT 1`,
        [userId, input.type, input.entityType, input.entityId],
      )
      if (existing) continue
    }
    await tx.query(
      `INSERT INTO notifications
        (id, user_id, type, title, body, entity_type, entity_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        newId('ntf'),
        userId,
        input.type,
        input.title.slice(0, 180),
        input.body.slice(0, 1000),
        input.entityType ?? null,
        input.entityId ?? null,
        createdAt,
      ],
    )
  }
}

/** Store officers and the custodian responsible for a location. */
export async function notifyStockAudience(tx: SqlRunner, locationId: string) {
  const location = await tx.queryOne<{ custodianUserId: string | null; branchId: string }>(
    `SELECT custodian_user_id AS \`custodianUserId\`, branch_id AS \`branchId\` FROM locations WHERE id = $1`,
    [locationId],
  )
  if (!location) return []
  const roleSlots = STORE_ROLES.map((_, index) => `$${index + 2}`).join(', ')
  const stores = await tx.query<{ id: string }>(
    `SELECT id FROM users
     WHERE status = 'active' AND branch_id = $1 AND role_id IN (${roleSlots})`,
    [location.branchId, ...STORE_ROLES],
  )
  return [...stores.map((row) => row.id), location.custodianUserId]
}

/** Requester, their department head and the store officers covering the request branch. */
export async function notifyRequestAudience(tx: SqlRunner, requestId: string) {
  const request = await tx.queryOne<{
    requesterId: string
    departmentId: string | null
    branchId: string
    reference: string
  }>(
    `SELECT requester_id AS \`requesterId\`, department_id AS \`departmentId\`,
            branch_id AS \`branchId\`, reference
     FROM item_requests WHERE id = $1`,
    [requestId],
  )
  if (!request) return { userIds: [] as string[], reference: '' }

  const heads = request.departmentId
    ? await tx.query<{ id: string }>(
        `SELECT id FROM users
         WHERE status = 'active' AND role_id = 'department_head' AND department_id = $1`,
        [request.departmentId],
      )
    : []
  const roleSlots = STORE_ROLES.map((_, index) => `$${index + 2}`).join(', ')
  const stores = await tx.query<{ id: string }>(
    `SELECT id FROM users
     WHERE status = 'active' AND branch_id = $1 AND role_id IN (${roleSlots})`,
    [request.branchId, ...STORE_ROLES],
  )

  return {
    userIds: [request.requesterId, ...heads.map((row) => row.id), ...stores.map((row) => row.id)],
    reference: request.reference,
  }
}

/**
 * Notify the store officer when an item reaches or falls below its minimum.
 * De-duplicated per user, item and location while the alert stays unread.
 */
export async function notifyLowStock(
  tx: SqlRunner,
  params: { itemId: string; itemName: string; locationId: string; locationName: string; available: number; minimum: number },
) {
  if (params.minimum <= 0 || params.available > params.minimum) return
  const userIds = await notifyStockAudience(tx, params.locationId)
  await notifyUsers(tx, userIds, {
    type: 'low_stock',
    title: `${params.itemName} is below minimum stock`,
    body: `${params.available} available at ${params.locationName}; the minimum is ${params.minimum}. Raise a purchase through the procurement unit.`,
    entityType: 'stock',
    entityId: `${params.itemId}:${params.locationId}`,
  })
}

/** Tell the requesting department and store officers that an outstanding balance can now be supplied. */
export async function notifyOutstandingBalance(
  tx: SqlRunner,
  requestId: string,
  detail: { itemName: string; outstanding: number; unit: string; locationName: string },
) {
  const { userIds, reference } = await notifyRequestAudience(tx, requestId)
  await notifyUsers(tx, userIds, {
    type: 'outstanding_balance',
    title: `Outstanding balance can be supplied on ${reference}`,
    body: `${detail.outstanding} ${detail.unit}(s) of ${detail.itemName} are now available at ${detail.locationName}. Arrange the next delivery.`,
    entityType: 'request',
    entityId: requestId,
  })
}

/** Tell the requesting department and store officers that an unlisted item has been received. */
export async function notifyUnlistedReceipt(
  tx: SqlRunner,
  requestId: string,
  detail: { itemName: string; quantity: number; unit: string; reference: string },
) {
  const { userIds } = await notifyRequestAudience(tx, requestId)
  await notifyUsers(tx, userIds, {
    type: 'unlisted_receipt',
    title: `Unlisted item received for ${detail.reference}`,
    body: `${detail.quantity} ${detail.unit}(s) of ${detail.itemName} were registered. Arrange delivery to the requesting department.`,
    entityType: 'request',
    entityId: requestId,
  })
}

/** Tell the requester and store/asset officers that a request was approved for issue. */
export async function notifyRequestApprovedForIssue(
  tx: SqlRunner,
  requestId: string,
  detail: { reference: string; requesterId: string; branchId: string; nextStatus: 'approved' | 'pending_second' },
) {
  const roleSlots = STORE_ROLES.map((_, index) => `$${index + 2}`).join(', ')
  const stores = await tx.query<{ id: string }>(
    `SELECT id FROM users WHERE status = 'active' AND branch_id = $1 AND role_id IN (${roleSlots})`,
    [detail.branchId, ...STORE_ROLES],
  )
  const title =
    detail.nextStatus === 'approved'
      ? `${detail.reference} approved for issue`
      : `${detail.reference} awaiting facility/asset-store review`
  const body =
    detail.nextStatus === 'approved'
      ? `${detail.reference} was approved and is ready for store/asset issue.`
      : `${detail.reference} passed department review and is waiting for facility/asset-store approval.`
  await notifyUsers(tx, [detail.requesterId, ...stores.map((r) => r.id)], {
    type: 'request_decision',
    title,
    body,
    entityType: 'request',
    entityId: requestId,
  })
}

/** Tell the requester and store/asset officers that an item was issued/acknowledged. */
export async function notifyRequestIssued(
  tx: SqlRunner,
  requestId: string,
  detail: { reference: string; requesterId: string; branchId: string; itemName: string; quantity: number; unit: string; remaining: number },
) {
  const roleSlots = STORE_ROLES.map((_, index) => `$${index + 2}`).join(', ')
  const stores = await tx.query<{ id: string }>(
    `SELECT id FROM users WHERE status = 'active' AND branch_id = $1 AND role_id IN (${roleSlots})`,
    [detail.branchId, ...STORE_ROLES],
  )
  const remainingText = detail.remaining > 0 ? ` ${detail.remaining} ${detail.unit}(s) remain outstanding.` : ' The request is fully issued.'
  await notifyUsers(tx, [detail.requesterId, ...stores.map((r) => r.id)], {
    type: 'request_decision',
    title: `${detail.reference} item issued`,
    body: `${detail.quantity} ${detail.unit}(s) of ${detail.itemName} were issued for ${detail.reference}.${remainingText}`,
    entityType: 'request',
    entityId: requestId,
  })
}
