import 'server-only'
import { redirect } from 'next/navigation'
import type { Permission } from '@/lib/rbac'
import { sqlOne } from './db'
import { writeAudit } from './audit'
import { getSession, hasSessionCookie, type SessionContext } from './session'

export const can = (ctx: SessionContext, permission: Permission) => ctx.permissions.includes(permission)

export async function requireSession(): Promise<SessionContext> {
  const ctx = await getSession()
  if (!ctx) redirect((await hasSessionCookie()) ? '/login?reason=expired' : '/login')
  return ctx
}

/** Page guard: enforces a permission and records module access in the audit trail. */
export async function requirePermission(permission: Permission, module: string) {
  const ctx = await requireSession()
  if (!can(ctx, permission)) {
    await writeAudit({
      userId: ctx.user.id,
      username: ctx.user.username,
      action: 'ACCESS_DENIED',
      entityType: module,
      newValue: { permission },
    })
    redirect('/forbidden')
  }
  // Record at most one ACCESS event per user per module per minute
  const recent = await sqlOne<{ id: string }>(
    `SELECT id FROM audit_logs
     WHERE user_id = $1 AND action = 'ACCESS' AND entity_type = $2 AND timestamp > $3
     LIMIT 1`,
    [ctx.user.id, module, new Date(Date.now() - 60_000)],
  )
  if (!recent) {
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'ACCESS', entityType: module })
  }
  return ctx
}

/** Action guard: returns the session context or null (and audits) when not permitted. */
export async function authorizeAction(permission: Permission, entityType: string) {
  const ctx = await getSession()
  if (!ctx) return null
  if (!can(ctx, permission)) {
    await writeAudit({
      userId: ctx.user.id,
      username: ctx.user.username,
      action: 'ACCESS_DENIED',
      entityType,
      newValue: { permission },
    })
    return null
  }
  return ctx
}

export function canAccessBranch(ctx: SessionContext, branchId: string) {
  return can(ctx, 'scope.all_branches') || ctx.user.branchId === branchId
}

/**
 * Segregation-of-duties rule for the upcoming approvals module: a user may never
 * approve a request they raised. Call before recording any approval decision.
 */
export async function assertNotSelfApproval(ctx: SessionContext, requesterUserId: string, entityId: string) {
  if (ctx.user.id === requesterUserId) {
    await writeAudit({
      userId: ctx.user.id,
      username: ctx.user.username,
      action: 'APPROVAL_BLOCKED',
      entityType: 'request',
      entityId,
      newValue: { reason: 'Requester cannot approve own request' },
    })
    throw new Error('You cannot approve a request that you raised.')
  }
}
