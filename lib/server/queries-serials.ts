import 'server-only'
import type { ItemSerialNumber, SerialNumberStatus } from '@/lib/types'
import { can } from './access'
import { sql } from './db'
import type { SessionContext } from './session'

const SERIAL_COLS = (s = 's') =>
  `${s}.id, ${s}.serial_number AS \`serialNumber\`, ${s}.item_id AS \`itemId\`,
   i.item_code AS \`itemCode\`, i.name AS \`itemName\`,
   ${s}.current_location_id AS \`currentLocationId\`, l.name AS \`currentLocationName\`,
   ${s}.current_user_id AS \`currentUserId\`, u.full_name AS \`currentUserName\`,
   ${s}.status, ${s}.received_date AS \`receivedDate\`, ${s}.issue_date AS \`issueDate\`,
   ${s}.grv_id AS \`grvId\`, grv.grv_number AS \`grvNumber\`,
   ${s}.giv_id AS \`givId\`, giv.giv_number AS \`givNumber\`,
   ${s}.notes, ${s}.created_at AS \`createdAt\`, ${s}.updated_at AS \`updatedAt\``

const SERIAL_JOINS = `
  JOIN items i ON i.id = s.item_id
  LEFT JOIN locations l ON l.id = s.current_location_id
  LEFT JOIN users u ON u.id = s.current_user_id
  LEFT JOIN goods_receiving_vouchers grv ON grv.id = s.grv_id
  LEFT JOIN goods_issue_vouchers giv ON giv.id = s.giv_id
  LEFT JOIN locations grv_location ON grv_location.id = grv.location_id`

function serialScope(ctx: SessionContext, params: unknown[]) {
  if (can(ctx, 'scope.all_branches')) return 'TRUE'
  params.push(ctx.user.branchId)
  const n = params.length
  return `(l.branch_id = $${n} OR (s.current_location_id IS NULL AND grv_location.branch_id = $${n}))`
}

export function listSerials(
  ctx: SessionContext,
  filters: { search?: string; status?: string; itemId?: string } = {},
) {
  const params: unknown[] = []
  const clauses = [serialScope(ctx, params)]
  if (filters.search) {
    params.push(`%${filters.search}%`)
    const n = params.length
    clauses.push(`(s.serial_number LIKE $${n} OR i.item_code LIKE $${n} OR i.name LIKE $${n} OR u.full_name LIKE $${n})`)
  }
  if (filters.status) {
    params.push(filters.status)
    clauses.push(`s.status = $${params.length}`)
  }
  if (filters.itemId) {
    params.push(filters.itemId)
    clauses.push(`s.item_id = $${params.length}`)
  }
  return sql<ItemSerialNumber>(
    `SELECT ${SERIAL_COLS()} FROM item_serial_numbers s ${SERIAL_JOINS}
     WHERE ${clauses.join(' AND ')}
     ORDER BY i.name, s.serial_number`,
    params,
  )
}

export function serialItems(ctx: SessionContext) {
  const params: unknown[] = []
  return sql<{ id: string; itemCode: string; name: string }>(
    `SELECT i.id, i.item_code AS \`itemCode\`, i.name
     FROM items i
     WHERE i.status = 'active' AND i.has_serial_numbers = 1
       AND EXISTS (
         SELECT 1 FROM item_serial_numbers s
         ${SERIAL_JOINS}
         WHERE s.item_id = i.id AND ${serialScope(ctx, params)}
       )
     ORDER BY i.name`,
    params,
  )
}

export const SERIAL_STATUSES: SerialNumberStatus[] = ['in_stock', 'issued', 'maintenance', 'retired', 'lost']
