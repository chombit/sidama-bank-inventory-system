'use server'

import { redirect } from 'next/navigation'
import { z } from 'zod'
import { findUserByUsername, now, sql, sqlOne, updateRow } from '@/lib/server/db'
import { DUMMY_HASH, verifyPassword } from '@/lib/server/password'
import { writeAudit } from '@/lib/server/audit'
import { createSession, destroySession, getSession } from '@/lib/server/session'
import { LOCKOUT_DURATION_MS, MAX_FAILED_ATTEMPTS } from '@/lib/security-config'
import type { ActionState } from '@/lib/types'

const credentialsSchema = z.object({
  username: z.string().trim().min(1, 'Username is required').max(64),
  password: z.string().min(1, 'Password is required').max(128),
})

const GENERIC_ERROR = 'Invalid username or password.'

export async function signIn(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = credentialsSchema.safeParse({
    username: formData.get('username'),
    password: formData.get('password'),
  })
  if (!parsed.success) {
    return { status: 'error', fieldErrors: z.flattenError(parsed.error).fieldErrors }
  }
  const { username, password } = parsed.data
  let user
  try {
    user = await findUserByUsername(username)
  } catch (e) {
    console.error('[signIn] findUserByUsername error:', e)
    return { status: 'error', message: 'Database error. Check server logs.' }
  }

  if (!user) {
    await verifyPassword(password, DUMMY_HASH)
    await writeAudit({ userId: null, username, action: 'LOGIN_FAILED', entityType: 'auth', newValue: { reason: 'unknown_user' } })
    return { status: 'error', message: GENERIC_ERROR }
  }

  if (user.status === 'locked' && user.lockedUntil && Date.parse(user.lockedUntil) <= Date.now()) {
    user.status = 'active'
    user.failedLoginAttempts = 0
    user.lockedUntil = null
    await updateRow('users', user.id, { status: 'active', failedLoginAttempts: 0, lockedUntil: null })
  }

  if (user.status === 'locked') {
    await writeAudit({ userId: user.id, username: user.username, action: 'LOGIN_FAILED', entityType: 'auth', newValue: { reason: 'account_locked' } })
    return {
      status: 'error',
      message: 'This account is temporarily locked after repeated failed attempts. Try again later or contact a System Administrator.',
    }
  }

  const valid = await verifyPassword(password, user.passwordHash)

  if (!valid) {
    // MySQL has no RETURNING: increment first, then read the resulting counter.
    await sql(
      `UPDATE users SET failed_login_attempts = failed_login_attempts + 1, updated_at = $2 WHERE id = $1`,
      [user.id, now()],
    )
    const counted = await sqlOne<{ n: number }>(
      `SELECT failed_login_attempts AS "n" FROM users WHERE id = $1`,
      [user.id],
    )
    user.failedLoginAttempts = counted?.n ?? user.failedLoginAttempts + 1
    if (user.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
      user.lockedUntil = new Date(Date.now() + LOCKOUT_DURATION_MS).toISOString()
      await updateRow('users', user.id, { status: 'locked', lockedUntil: user.lockedUntil })
      await writeAudit({
        userId: user.id,
        username: user.username,
        action: 'ACCOUNT_LOCKED',
        entityType: 'user',
        entityId: user.id,
        newValue: { failedLoginAttempts: user.failedLoginAttempts, lockedUntil: user.lockedUntil },
      })
      return {
        status: 'error',
        message: `Too many failed attempts. The account is locked for ${LOCKOUT_DURATION_MS / 60000} minutes.`,
      }
    }
    await writeAudit({
      userId: user.id,
      username: user.username,
      action: 'LOGIN_FAILED',
      entityType: 'auth',
      newValue: { reason: 'bad_password', failedLoginAttempts: user.failedLoginAttempts },
    })
    const remaining = MAX_FAILED_ATTEMPTS - user.failedLoginAttempts
    return {
      status: 'error',
      message: remaining <= 2 ? `${GENERIC_ERROR} ${remaining} attempt(s) remaining before lockout.` : GENERIC_ERROR,
    }
  }

  if (user.status !== 'active') {
    await writeAudit({ userId: user.id, username: user.username, action: 'LOGIN_FAILED', entityType: 'auth', newValue: { reason: 'inactive' } })
    return { status: 'error', message: 'This account is disabled. Contact your System Administrator.' }
  }

  await updateRow('users', user.id, { failedLoginAttempts: 0, lastLoginAt: now() })
  await createSession(user.id)
  await writeAudit({ userId: user.id, username: user.username, action: 'LOGIN_SUCCESS', entityType: 'auth' })
  redirect('/')
}

async function endSession(reason: 'logout' | 'timeout') {
  const ctx = await getSession()
  if (ctx) {
    await writeAudit({
      userId: ctx.user.id,
      username: ctx.user.username,
      action: reason === 'timeout' ? 'SESSION_TIMEOUT' : 'LOGOUT',
      entityType: 'session',
    })
  }
  await destroySession()
  redirect(reason === 'timeout' ? '/login?reason=expired' : '/login?reason=signed-out')
}

export async function signOut() {
  await endSession('logout')
}

export async function signOutIdle() {
  await endSession('timeout')
}

/** Heartbeat from the inactivity guard; validating the session refreshes its activity. */
export async function keepAlive() {
  return { active: Boolean(await getSession()) }
}
