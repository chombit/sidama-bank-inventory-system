import 'server-only'
import { headers } from 'next/headers'
import { now, sql, type SqlRunner } from './db'

export type AuditAction =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'ACCOUNT_LOCKED'
  | 'LOGOUT'
  | 'SESSION_TIMEOUT'
  | 'ACCESS'
  | 'ACCESS_DENIED'
  | 'CREATE'
  | 'UPDATE'
  | 'STATUS_CHANGE'
  | 'ACCOUNT_UNLOCKED'
  | 'APPROVAL_BLOCKED'
  | 'REQUEST_CREATED'
  | 'REQUEST_CANCELLED'
  | 'REQUEST_APPROVED'
  | 'REQUEST_REJECTED'
  | 'REQUEST_ISSUED'
  | 'STOCK_DECREASED'
  | 'STOCK_ADJUSTED'
  | 'RETURN_RECORDED'
  | 'OUTSTANDING_CANCELLED'
  | 'ACKNOWLEDGEMENT_RECORDED'
  | 'UNLISTED_RECEIVED'
  | 'ASSET_REGISTERED'
  | 'ASSET_ASSIGNED'
  | 'ASSET_TRANSFER_REQUESTED'
  | 'ASSET_TRANSFER_APPROVED'
  | 'ASSET_TRANSFER_REJECTED'
  | 'ASSET_TRANSFER_COMPLETED'
  | 'ASSET_MAINTENANCE_REQUESTED'
  | 'ASSET_MAINTENANCE_ESCALATED'
  | 'ASSET_MAINTENANCE_APPROVED'
  | 'ASSET_MAINTENANCE_REJECTED'
  | 'ASSET_MAINTENANCE_UPDATED'
  | 'ASSET_LOSS_REPORTED'
  | 'ASSET_LOSS_INVESTIGATED'
  | 'ASSET_LOSS_DECIDED'
  | 'ASSET_DISPOSAL_REQUESTED'
  | 'ASSET_DISPOSAL_APPROVED'
  | 'ASSET_DISPOSAL_REJECTED'
  | 'ASSET_DISPOSAL_COMPLETED'
  | 'VERIFICATION_CREATED'
  | 'VERIFICATION_COUNTED'
  | 'VERIFICATION_RECONCILED'
  | 'VERIFICATION_LOCKED'
  | 'CLEARANCE_OPENED'
  | 'CLEARANCE_ITEM_UPDATED'
  | 'CLEARANCE_COMPLETED'
  | 'DELEGATION_CREATED'
  | 'DELEGATION_REVOKED'

interface AuditInput {
  userId: string | null
  username: string | null
  action: AuditAction
  entityType: string
  entityId?: string | null
  oldValue?: unknown
  newValue?: unknown
}

const REDACTED_KEYS = new Set(['passwordHash', 'password'])

function redact(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'object') return JSON.stringify(value)
  return JSON.stringify(
    Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([k]) => !REDACTED_KEYS.has(k))),
  )
}

async function clientIp() {
  try {
    const h = await headers()
    return h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? h.get('x-real-ip') ?? null
  } catch {
    return null
  }
}

export async function writeAudit(input: AuditInput, runner: SqlRunner['query'] = sql) {
  await runner(
    `INSERT INTO audit_logs (user_id, username, action, entity_type, entity_id, old_value, new_value, ip_address, timestamp)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      input.userId,
      input.username,
      input.action,
      input.entityType,
      input.entityId ?? null,
      redact(input.oldValue),
      redact(input.newValue),
      await clientIp(),
      now(),
    ],
  )
}
