import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { cookies, headers } from 'next/headers'
import { cache } from 'react'
import type { Permission } from '@/lib/rbac'
import type { PublicUser, RoleId } from '@/lib/types'
import { findUser, newId, now, sql, sqlOne, toPublicUser } from './db'
import { findRole } from './roles'
import { writeAudit } from './audit'
import { ABSOLUTE_TIMEOUT_MS, IDLE_TIMEOUT_MS } from '@/lib/security-config'

export const SESSION_COOKIE = 'sb_session'

export interface SessionContext {
  user: PublicUser
  roleId: RoleId
  roleName: string
  permissions: Permission[]
}

function cookieOptions() {
  return {
    httpOnly: true,
    path: '/',
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    maxAge: Math.floor(ABSOLUTE_TIMEOUT_MS / 1000),
  }
}

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

export async function createSession(userId: string) {
  // Session fixation defence: any pre-existing session for this browser is discarded
  await destroySession()
  const token = randomBytes(32).toString('base64url')
  const h = await headers()
  const issuedAt = now()
  const expiresAt = new Date(Date.now() + ABSOLUTE_TIMEOUT_MS)
  await sql(
    `INSERT INTO sessions (id, token_hash, user_id, ip_address, user_agent, created_at, last_activity_at, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $6, $7)`,
    [
      newId('ss'),
      hashToken(token),
      userId,
      h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      h.get('user-agent')?.slice(0, 255) ?? null,
      issuedAt,
      expiresAt,
    ],
  )
  const jar = await cookies()
  jar.set(SESSION_COOKIE, token, cookieOptions())
}

export async function destroySession() {
  const jar = await cookies()
  const token = jar.get(SESSION_COOKIE)?.value
  if (token) await sql(`DELETE FROM sessions WHERE token_hash = $1`, [hashToken(token)])
  jar.delete({ name: SESSION_COOKIE, path: '/', sameSite: cookieOptions().sameSite, secure: cookieOptions().secure })
}

export async function hasSessionCookie() {
  return Boolean((await cookies()).get(SESSION_COOKIE)?.value)
}

/** Validates the session, enforces idle + absolute timeouts, and refreshes activity. */
export const getSession = cache(async (): Promise<SessionContext | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value
  if (!token) return null

  const tokenHash = hashToken(token)
  const session = await sqlOne<{ userId: string; lastActivityAt: string; expiresAt: string }>(
    `SELECT user_id AS "userId", last_activity_at AS "lastActivityAt", expires_at AS "expiresAt"
     FROM sessions WHERE token_hash = $1`,
    [tokenHash],
  )
  if (!session) return null

  const t = Date.now()
  const user = await findUser(session.userId)

  if (t - Date.parse(session.lastActivityAt) > IDLE_TIMEOUT_MS || t > Date.parse(session.expiresAt)) {
    await sql(`DELETE FROM sessions WHERE token_hash = $1`, [tokenHash])
    await writeAudit({
      userId: user?.id ?? null,
      username: user?.username ?? null,
      action: 'SESSION_TIMEOUT',
      entityType: 'session',
    })
    return null
  }

  if (!user || user.status !== 'active') {
    await sql(`DELETE FROM sessions WHERE token_hash = $1`, [tokenHash])
    return null
  }

  // Roles and permissions are authoritative in the database. Archived roles and
  // deleted assignments stop the session immediately.
  const role = await findRole(user.roleId)
  if (!role || role.status !== 'active') {
    await sql(`DELETE FROM sessions WHERE token_hash = $1`, [tokenHash])
    return null
  }

  await sql(`UPDATE sessions SET last_activity_at = $1 WHERE token_hash = $2`, [now(), tokenHash])
  return {
    user: toPublicUser(user),
    roleId: user.roleId,
    roleName: role.name,
    permissions: role.permissions,
  }
})

export async function revokeUserSessions(userId: string) {
  await sql(`DELETE FROM sessions WHERE user_id = $1`, [userId])
}
