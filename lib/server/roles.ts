import 'server-only'
import { isPermission, PROTECTED_SYSTEM_ADMIN_PERMISSIONS, type Permission } from '@/lib/rbac'
import type { Role, RoleStatus, RoleType } from '@/lib/types'
import { sql, sqlOne, type SqlRunner } from './db'
import type { SessionContext } from './session'

export const SYSTEM_ADMIN_ROLE_ID = 'system_admin'

export const ROLE_COLS = (t = 'r') =>
  `${t}.id, ${t}.name, COALESCE(${t}.description, '') AS description, ${t}.permissions,
   ${t}.role_type AS \`roleType\`, ${t}.status, ${t}.version,
   ${t}.created_by AS \`createdBy\`, ${t}.updated_by AS \`updatedBy\`,
   ${t}.archived_by AS \`archivedBy\`, ${t}.archived_at AS \`archivedAt\`,
   ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\``

export interface RoleWithMeta extends Role {
  activeUserCount: number
  pendingRequestCount: number
}

export class RoleNotFoundError extends Error {}

/** MySQL/MariaDB JSON columns may arrive as a JSON string, a parsed array, or a Buffer. */
export function normalisePermissions(value: unknown): Permission[] {
  let parsed: unknown = value
  if (Buffer.isBuffer(parsed)) parsed = parsed.toString('utf8')
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed)
    } catch {
      parsed = []
    }
  }
  if (!Array.isArray(parsed)) return []
  return [...new Set(parsed.filter((entry): entry is Permission => typeof entry === 'string' && isPermission(entry)))]
}

function normaliseRole(row: Role & { permissions: unknown; version: number | string }): Role {
  return {
    ...row,
    permissions: normalisePermissions(row.permissions),
    version: Number(row.version),
  }
}

export async function listRoles(options: { includeArchived?: boolean } = {}): Promise<RoleWithMeta[]> {
  const rows = await sql<Role & { permissions: unknown; version: number | string; activeUserCount: number; pendingRequestCount: number }>(
    `SELECT ${ROLE_COLS()},
       (SELECT count(*) FROM users u WHERE u.role_id = r.id AND u.status = 'active') AS \`activeUserCount\`,
       (SELECT count(*) FROM role_change_requests rc WHERE rc.target_role_id = r.id AND rc.status = 'pending') AS \`pendingRequestCount\`
     FROM roles r
     ${options.includeArchived === false ? "WHERE r.status = 'active'" : ''}
     ORDER BY r.status = 'archived', r.role_type, r.name`,
  )
  return rows.map((row) => ({
    ...normaliseRole(row),
    activeUserCount: Number(row.activeUserCount),
    pendingRequestCount: Number(row.pendingRequestCount),
  }))
}

export async function findRole(id: string, runner: Pick<SqlRunner, 'query'> = { query: sql }): Promise<Role | null> {
  const row = await runner.query<Role & { permissions: unknown; version: number | string }>(
    `SELECT ${ROLE_COLS()} FROM roles r WHERE r.id = $1`,
    [id],
  )
  return row[0] ? normaliseRole(row[0]) : null
}

export async function findActiveRole(id: string): Promise<Role | null> {
  const role = await findRole(id)
  return role && role.status === 'active' ? role : null
}

export async function roleOptions() {
  return sql<{ id: string; name: string; description: string; roleType: RoleType }>(
    `SELECT id, name, COALESCE(description, '') AS description, role_type AS \`roleType\`
     FROM roles WHERE status = 'active' ORDER BY role_type, name`,
  )
}

export async function roleNames(): Promise<Record<string, string>> {
  const rows = await sql<{ id: string; name: string }>(`SELECT id, name FROM roles`)
  return Object.fromEntries(rows.map((row) => [row.id, row.name]))
}

export async function roleUserCounts(): Promise<Record<string, number>> {
  const rows = await sql<{ roleId: string; count: number }>(
    `SELECT role_id AS \`roleId\`, count(*) AS count FROM users GROUP BY role_id`,
  )
  return Object.fromEntries(rows.map((row) => [row.roleId, Number(row.count)]))
}

export function roleIsSystemAdmin(roleId: string) {
  return roleId === SYSTEM_ADMIN_ROLE_ID
}

/** Role administration is reserved to an active system administrator holding roles.manage. */
export function isRoleAdministrator(ctx: SessionContext) {
  return roleIsSystemAdmin(ctx.roleId) && ctx.permissions.includes('roles.manage')
}

export async function countActiveSystemAdmins(runner: Pick<SqlRunner, 'queryOne'> = { queryOne: sqlOne }) {
  const row = await runner.queryOne<{ count: number }>(
    `SELECT count(*) AS count FROM users WHERE status = 'active' AND role_id = $1`,
    [SYSTEM_ADMIN_ROLE_ID],
  )
  return Number(row?.count ?? 0)
}

export async function countOtherActiveSystemAdmins(userId: string, runner: Pick<SqlRunner, 'queryOne'> = { queryOne: sqlOne }) {
  const row = await runner.queryOne<{ count: number }>(
    `SELECT count(*) AS count FROM users WHERE status = 'active' AND role_id = $1 AND id <> $2`,
    [SYSTEM_ADMIN_ROLE_ID, userId],
  )
  return Number(row?.count ?? 0)
}

/** Active users whose configured role grants a permission. */
export async function usersWithPermission(
  permission: Permission,
  options: { branchId?: string | null; departmentId?: string | null; excludeUserId?: string | null } = {},
  runner: Pick<SqlRunner, 'query'> = { query: sql },
) {
  const params: unknown[] = [JSON.stringify(permission)]
  const clauses = [
    "u.status = 'active'",
    "r.status = 'active'",
    'JSON_CONTAINS(r.permissions, $1)',
  ]
  if (options.branchId) {
    params.push(options.branchId)
    clauses.push(`u.branch_id = $${params.length}`)
  }
  if (options.departmentId) {
    params.push(options.departmentId)
    clauses.push(`u.department_id = $${params.length}`)
  }
  if (options.excludeUserId) {
    params.push(options.excludeUserId)
    clauses.push(`u.id <> $${params.length}`)
  }
  return runner.query<{ id: string }>(
    `SELECT DISTINCT u.id
     FROM users u JOIN roles r ON r.id = u.role_id
     WHERE ${clauses.join(' AND ')}
     ORDER BY u.id`,
    params,
  )
}

export async function userHasPermission(
  userId: string,
  permission: Permission,
  runner: Pick<SqlRunner, 'queryOne'> = { queryOne: sqlOne },
) {
  const row = await runner.queryOne<{ id: string }>(
    `SELECT u.id
     FROM users u JOIN roles r ON r.id = u.role_id
     WHERE u.id = $1 AND u.status = 'active' AND r.status = 'active'
       AND JSON_CONTAINS(r.permissions, $2)
     LIMIT 1`,
    [userId, JSON.stringify(permission)],
  )
  return Boolean(row)
}

export async function statedRoleIsArchived(roleId: string) {
  const role = await findRole(roleId)
  return !role || role.status !== ('active' satisfies RoleStatus)
}

export function validateProtectedSystemAdminPermissions(roleId: string, permissions: Permission[]) {
  if (roleId !== SYSTEM_ADMIN_ROLE_ID) return true
  return PROTECTED_SYSTEM_ADMIN_PERMISSIONS.every((permission) => permissions.includes(permission))
}

export interface RoleChangeRequestRow {
  id: string
  requestType: 'role_create' | 'role_edit' | 'user_role_assign' | 'role_archive'
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn'
  targetRoleId: string | null
  targetRoleName: string | null
  targetRoleStatus: RoleStatus | null
  targetUserId: string | null
  targetUserName: string | null
  targetUserStatus: 'active' | 'inactive' | 'locked' | null
  requestedBy: string
  requestedByName: string
  requestedAt: string
  businessReason: string
  previousState: unknown
  proposedState: unknown
  baseVersion: number | null
  decidedBy: string | null
  decidedByName: string | null
  decidedAt: string | null
  decisionComment: string | null
  appliedAt: string | null
  createdAt: string
  updatedAt: string
}

const ROLE_REQUEST_COLS = `id, request_type AS \`requestType\`, status,
  target_role_id AS \`targetRoleId\`, target_role_name AS \`targetRoleName\`,
  target_role_status AS \`targetRoleStatus\`, target_user_id AS \`targetUserId\`,
  target_user_name AS \`targetUserName\`, target_user_status AS \`targetUserStatus\`,
  requested_by AS \`requestedBy\`, requested_by_name AS \`requestedByName\`,
  requested_at AS \`requestedAt\`, business_reason AS \`businessReason\`,
  previous_state AS \`previousState\`, proposed_state AS \`proposedState\`,
  base_version AS \`baseVersion\`, decided_by AS \`decidedBy\`,
  decided_by_name AS \`decidedByName\`, decided_at AS \`decidedAt\`,
  decision_comment AS \`decisionComment\`, applied_at AS \`appliedAt\`,
  created_at AS \`createdAt\`, updated_at AS \`updatedAt\``

function normaliseJson(value: unknown) {
  if (Buffer.isBuffer(value)) value = value.toString('utf8')
  if (typeof value === 'string') {
    try { return JSON.parse(value) } catch { return null }
  }
  return value ?? null
}

export async function listRoleChangeRequests(status?: RoleChangeRequestRow['status']) {
  const params: unknown[] = []
  const where = status ? 'WHERE status = $1' : ''
  if (status) params.push(status)
  const rows = await sql<RoleChangeRequestRow>(
    `SELECT ${ROLE_REQUEST_COLS} FROM role_change_requests ${where} ORDER BY requested_at DESC`,
    params,
  )
  return rows.map((row) => ({
    ...row,
    previousState: normaliseJson(row.previousState),
    proposedState: normaliseJson(row.proposedState),
  }))
}

export async function findRoleChangeRequest(id: string) {
  const row = await sqlOne<RoleChangeRequestRow>(
    `SELECT ${ROLE_REQUEST_COLS} FROM role_change_requests WHERE id = $1`,
    [id],
  )
  if (!row) return null
  return {
    ...row,
    previousState: normaliseJson(row.previousState),
    proposedState: normaliseJson(row.proposedState),
  }
}
