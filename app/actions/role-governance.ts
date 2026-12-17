'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState, RoleStatus } from '@/lib/types'
import type { Permission } from '@/lib/rbac'
import { isPermission, PERMISSION_KEYS } from '@/lib/rbac'
import { authorizeAction } from '@/lib/server/access'
import { newId, now, transaction, type SqlRunner } from '@/lib/server/db'
import { writeAudit } from '@/lib/server/audit'
import { notifyUsers } from '@/lib/server/notifications'
import { isRoleAdministrator, findRole, findActiveRole, countActiveSystemAdmins, countOtherActiveSystemAdmins, validateProtectedSystemAdminPermissions } from '@/lib/server/roles'
import { revokeUserSessions } from '@/lib/server/session'
import { UNAUTHORIZED, fieldError, formObject, validationError } from '@/lib/server/action-utils'

const reasonSchema = z.string().trim().min(10).max(2000)
const permissionsSchema = z.array(z.string()).transform((values) => [...new Set(values.filter(isPermission))])

async function requireAdmin() {
  const ctx = await authorizeAction('roles.manage', 'role')
  if (!ctx || !isRoleAdministrator(ctx)) return null
  return ctx
}

async function notifyAdministrators(tx: SqlRunner, excludeId: string, title: string, body: string, requestId: string) {
  const admins = await tx.query<{ id: string }>(
    `SELECT DISTINCT u.id FROM users u JOIN roles r ON r.id = u.role_id
     WHERE u.status = 'active' AND u.role_id = 'system_admin'
       AND r.status = 'active' AND JSON_CONTAINS(r.permissions, $1) AND u.id <> $2`,
    [JSON.stringify('roles.manage'), excludeId],
  )
  await notifyUsers(tx, admins.map((row) => row.id), {
    type: 'role_change',
    title,
    body,
    entityType: 'role_change_request',
    entityId: requestId,
  })
}

export async function createRoleChangeRequestAction(requestType: 'role_create' | 'role_edit' | 'role_archive' | 'user_role_assign', payload: Record<string, unknown>, reason: string): Promise<ActionState> {
  const ctx = await requireAdmin()
  if (!ctx) return UNAUTHORIZED
  const parsedReason = reasonSchema.safeParse(reason)
  if (!parsedReason.success) return fieldError('businessReason', 'Provide a reason of at least 10 characters.')

  try {
    await transaction(async (tx) => {
      const id = newId('rcr')
      let targetRoleId: string | null = null
      let targetRoleName: string | null = null
      let targetRoleStatus: RoleStatus | null = null
      let targetUserId: string | null = null
      let targetUserName: string | null = null
      let targetUserStatus: 'active' | 'inactive' | 'locked' | null = null
      let previousState: unknown = null
      let proposedState: unknown
      let baseVersion: number | null = null

      if (requestType === 'role_create') {
        const parsed = z.object({
          name: z.string().trim().min(3).max(120),
          description: z.string().trim().max(1000).default(''),
          permissions: permissionsSchema,
        }).safeParse(payload)
        if (!parsed.success) throw new Error('Enter a valid role name, description and permission set.')
        proposedState = { name: parsed.data.name, description: parsed.data.description, permissions: parsed.data.permissions, roleType: 'custom', status: 'active' }
      } else if (requestType === 'role_edit' || requestType === 'role_archive') {
        targetRoleId = z.string().trim().min(1).parse(payload.roleId)
        const role = await findRole(targetRoleId, tx)
        if (!role || role.status !== 'active') throw new Error('The target role is not active.')
        if (targetRoleId === 'system_admin') {
          if (requestType === 'role_archive') throw new Error('The System Administrator role cannot be archived.')
        }
        targetRoleName = role.name
        targetRoleStatus = role.status
        previousState = { name: role.name, description: role.description, permissions: role.permissions, roleType: role.roleType, status: role.status, version: role.version }
        baseVersion = role.version
        if (requestType === 'role_edit') {
          const parsed = z.object({
            name: z.string().trim().min(3).max(120),
            description: z.string().trim().max(1000).default(''),
            permissions: permissionsSchema,
          }).safeParse(payload)
          if (!parsed.success) throw new Error('Enter valid role details.')
          if (!validateProtectedSystemAdminPermissions(targetRoleId, parsed.data.permissions)) {
            throw new Error('Protected System Administrator permissions cannot be removed.')
          }
          proposedState = { name: parsed.data.name, description: parsed.data.description, permissions: parsed.data.permissions, roleType: role.roleType, status: role.status, version: role.version + 1 }
        } else {
          proposedState = { ...(previousState as Record<string, unknown>), status: 'archived', archivedBy: ctx.user.id, archivedAt: now(), version: role.version + 1 }
        }
      } else {
        targetUserId = z.string().trim().min(1).parse(payload.userId)
        const roleId = z.string().trim().min(1).parse(payload.roleId)
        const user = await tx.queryOne<{ id: string; fullName: string; roleId: string; status: 'active' | 'inactive' | 'locked'; updatedAt: string }>(
          `SELECT id, full_name AS \`fullName\`, role_id AS \`roleId\`, status, updated_at AS \`updatedAt\` FROM users WHERE id = $1`,
          [targetUserId],
        )
        if (!user) throw new Error('User not found.')
        if (user.id === ctx.user.id) throw new Error('You cannot assign or replace your own role.')
        if (roleId === 'system_admin' && user.status !== 'active') throw new Error('A deactivated or locked user cannot become a System Administrator.')
        const role = await findActiveRole(roleId)
        if (!role) throw new Error('The target role is inactive or not found.')
        if (roleId === 'system_admin' && user.status === 'active' && user.roleId !== 'system_admin') {
          // Assignment to system_admin is covered by this approval and is allowed only for active users.
        }
        if (user.roleId === 'system_admin' && roleId !== 'system_admin' && user.status === 'active') {
          if (await countOtherActiveSystemAdmins(user.id, tx) === 0) throw new Error('This is the last active System Administrator.')
        }
        targetUserName = user.fullName
        targetUserStatus = user.status
        targetRoleId = roleId
        targetRoleName = role.name
        targetRoleStatus = role.status
        previousState = { userId: user.id, roleId: user.roleId, userStatus: user.status, userUpdatedAt: user.updatedAt }
        proposedState = { userId: user.id, roleId, roleName: role.name, roleVersion: role.version, userStatus: user.status }
      }

      await tx.query(
        `INSERT INTO role_change_requests
          (id, request_type, status, target_role_id, target_role_name, target_role_status,
           target_user_id, target_user_name, target_user_status, requested_by, requested_by_name,
           requested_at, business_reason, previous_state, proposed_state, base_version)
         VALUES ($1,$2,'pending',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [id, requestType, targetRoleId, targetRoleName, targetRoleStatus, targetUserId, targetUserName, targetUserStatus,
         ctx.user.id, ctx.user.username, now(), parsedReason.data,
         previousState, proposedState, baseVersion],
      )
      await tx.query(
        `INSERT INTO role_change_history (request_id, action, actor_user_id, actor_name, comment, snapshot)
         VALUES ($1,'CREATED',$2,$3,$4,$5)`,
        [id, ctx.user.id, ctx.user.fullName, parsedReason.data, proposedState],
      )
      await writeAudit({
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'ROLE_CHANGE_REQUESTED',
        entityType: 'role_change_request',
        entityId: id,
        newValue: { requestType, targetRoleId, targetUserId, businessReason: parsedReason.data },
      }, tx.query)
      await notifyAdministrators(tx, ctx.user.id, 'Role change approval requested', `${ctx.user.fullName} submitted a ${requestType.replaceAll('_', ' ')} request.`, id)
    })
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : 'The role change request could not be created.' }
  }
  revalidatePath('/roles')
  revalidatePath('/users')
  return { status: 'success', message: 'Role change request submitted for approval.' }
}

export async function decideRoleChangeRequestAction(requestId: string, decision: 'approved' | 'rejected', comment: string): Promise<ActionState> {
  const ctx = await requireAdmin()
  if (!ctx) return UNAUTHORIZED
  const parsedComment = z.string().trim().max(2000).safeParse(comment)
  if (!parsedComment.success) return fieldError('decisionComment', 'Enter a valid decision comment.')

  try {
    await transaction(async (tx) => {
      const row = await tx.queryOne<{
        id: string; requestType: 'role_create' | 'role_edit' | 'user_role_assign' | 'role_archive'; status: string;
        requestedBy: string; targetRoleId: string | null; targetUserId: string | null;
        proposedState: unknown; previousState: unknown; baseVersion: number | null
      }>(
        `SELECT id, request_type AS \`requestType\`, status, requested_by AS \`requestedBy\`,
                target_role_id AS \`targetRoleId\`, target_user_id AS \`targetUserId\`,
                proposed_state AS \`proposedState\`, previous_state AS \`previousState\`,
                base_version AS \`baseVersion\`
         FROM role_change_requests WHERE id = $1 FOR UPDATE`,
        [requestId],
      )
      if (!row || row.status !== 'pending') throw new Error('This request is no longer pending.')
      if (row.requestedBy === ctx.user.id) throw new Error('The requester cannot approve or reject their own request.')

      const proposed = typeof row.proposedState === 'string' ? JSON.parse(row.proposedState) : row.proposedState as Record<string, unknown>
      if (decision === 'rejected') {
        await tx.query(
          `UPDATE role_change_requests SET status='rejected', decided_by=$1, decided_by_name=$2, decided_at=$3, decision_comment=$4 WHERE id=$5`,
          [ctx.user.id, ctx.user.fullName, now(), parsedComment.data, requestId],
        )
        await tx.query(`INSERT INTO role_change_history (request_id,action,actor_user_id,actor_name,comment,snapshot) VALUES ($1,'REJECTED',$2,$3,$4,$5)`,
          [requestId, ctx.user.id, ctx.user.fullName, parsedComment.data, proposed])
        await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'ROLE_CHANGE_REJECTED', entityType: 'role_change_request', entityId: requestId, newValue: { decision, comment: parsedComment.data } }, tx.query)
      } else {
        if (row.requestType === 'role_create') {
          const id = newId('rl')
          await tx.query(
            `INSERT INTO roles (id,name,description,permissions,role_type,status,version,created_by,created_at,updated_at)
             VALUES ($1,$2,$3,$4,'custom','active',1,$5,$6,$6)`,
            [id, proposed.name, proposed.description, proposed.permissions, ctx.user.id, now()],
          )
          await tx.query(`UPDATE role_change_requests SET target_role_id=$1,target_role_name=$2 WHERE id=$3`, [id, proposed.name, requestId])
        } else if (row.requestType === 'role_edit') {
          if (!row.targetRoleId) throw new Error('Missing target role.')
          if (row.targetRoleId === 'system_admin' && !validateProtectedSystemAdminPermissions(row.targetRoleId, proposed.permissions as Permission[])) {
            throw new Error('Protected System Administrator permissions cannot be removed.')
          }
          const currentRole = await tx.queryOne<{ version: number }>(
            `SELECT version FROM roles WHERE id=$1 AND status='active' FOR UPDATE`,
            [row.targetRoleId],
          )
          if (!currentRole) throw new Error('The target role is no longer active.')
          if (Number(currentRole.version) !== Number(row.baseVersion)) {
            await tx.query(
              `UPDATE role_change_requests SET status='rejected',decided_by=$1,decided_by_name=$2,decided_at=$3,
               decision_comment='Rejected automatically because the target role changed after this request was submitted.',
               applied_at=NULL WHERE id=$4`,
              [ctx.user.id, ctx.user.fullName, now(), requestId],
            )
            await tx.query(`INSERT INTO role_change_history (request_id,action,actor_user_id,actor_name,comment,snapshot) VALUES ($1,'REJECTED',$2,$3,'Stale request',$4)`,
              [requestId, ctx.user.id, ctx.user.fullName, proposed])
            await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'ROLE_CHANGE_REJECTED', entityType: 'role_change_request', entityId: requestId, newValue: { reason: 'stale_role_version' } }, tx.query)
            return
          }
          await tx.query(
            `UPDATE roles SET name=$1,description=$2,permissions=$3,version=$4,updated_by=$5,updated_at=$6
             WHERE id=$7 AND status='active' AND version=$8`,
            [proposed.name, proposed.description, proposed.permissions, (row.baseVersion ?? 1) + 1, ctx.user.id, now(), row.targetRoleId, row.baseVersion],
          )
          await tx.query(`DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role_id=$1)`, [row.targetRoleId])
        } else if (row.requestType === 'role_archive') {
          if (!row.targetRoleId || row.targetRoleId === 'system_admin') throw new Error('This role cannot be archived.')
          const currentRole = await tx.queryOne<{ version: number }>(
            `SELECT version FROM roles WHERE id=$1 AND status='active' FOR UPDATE`,
            [row.targetRoleId],
          )
          if (!currentRole) throw new Error('The target role is no longer active.')
          if (Number(currentRole.version) !== Number(row.baseVersion)) {
            await tx.query(
              `UPDATE role_change_requests SET status='rejected',decided_by=$1,decided_by_name=$2,decided_at=$3,
               decision_comment='Rejected automatically because the target role changed after this request was submitted.',
               applied_at=NULL WHERE id=$4`,
              [ctx.user.id, ctx.user.fullName, now(), requestId],
            )
            await tx.query(`INSERT INTO role_change_history (request_id,action,actor_user_id,actor_name,comment,snapshot) VALUES ($1,'REJECTED',$2,$3,'Stale request',$4)`,
              [requestId, ctx.user.id, ctx.user.fullName, proposed])
            await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'ROLE_CHANGE_REJECTED', entityType: 'role_change_request', entityId: requestId, newValue: { reason: 'stale_role_version' } }, tx.query)
            return
          }
          const activeUsers = await tx.queryOne<{ count: number }>(
            `SELECT count(*) AS count FROM users WHERE role_id=$1 AND status='active'`,
            [row.targetRoleId],
          )
          if (Number(activeUsers?.count ?? 0) > 0) throw new Error('Reassign active users before archiving this role.')
          const pending = await tx.queryOne<{ count: number }>(
            `SELECT count(*) AS count FROM role_change_requests WHERE target_role_id=$1 AND status='pending' AND id<>$2`,
            [row.targetRoleId, requestId],
          )
          if (Number(pending?.count ?? 0) > 0) throw new Error('Resolve pending requests for this role before archiving it.')
          await tx.query(
            `UPDATE roles SET status='archived',archived_by=$1,archived_at=$2,updated_by=$1,version=$3,updated_at=$2
             WHERE id=$4 AND status='active' AND version=$5`,
            [ctx.user.id, now(), (row.baseVersion ?? 1) + 1, row.targetRoleId, row.baseVersion],
          )
        } else if (row.requestType === 'user_role_assign') {
          if (!row.targetUserId || typeof proposed.roleId !== 'string') throw new Error('Missing user or role assignment.')
          const previous = typeof row.previousState === 'string' ? JSON.parse(row.previousState) : row.previousState as Record<string, unknown>
          const user = await tx.queryOne<{ roleId: string; status: string; updatedAt: string }>(
            `SELECT role_id AS \`roleId\`, status, updated_at AS \`updatedAt\` FROM users WHERE id=$1 FOR UPDATE`,
            [row.targetUserId],
          )
          if (!user) throw new Error('User not found.')
          if (user.status !== 'active') throw new Error('Role changes require an active user.')
          if (typeof previous?.roleId === 'string' && user.roleId !== previous.roleId) {
            await tx.query(
              `UPDATE role_change_requests SET status='rejected',decided_by=$1,decided_by_name=$2,decided_at=$3,
               decision_comment='Rejected automatically because the target user changed role after this request was submitted.',
               applied_at=NULL WHERE id=$4`,
              [ctx.user.id, ctx.user.fullName, now(), requestId],
            )
            await tx.query(`INSERT INTO role_change_history (request_id,action,actor_user_id,actor_name,comment,snapshot) VALUES ($1,'REJECTED',$2,$3,'Stale request',$4)`,
              [requestId, ctx.user.id, ctx.user.fullName, proposed])
            await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'ROLE_CHANGE_REJECTED', entityType: 'role_change_request', entityId: requestId, newValue: { reason: 'stale_user_role' } }, tx.query)
            return
          }
          const targetRole = await tx.queryOne<{ status: RoleStatus; version: number }>(
            `SELECT status, version FROM roles WHERE id=$1 FOR UPDATE`,
            [proposed.roleId],
          )
          if (!targetRole || targetRole.status !== 'active') throw new Error('The proposed role is no longer active.')
          if (typeof proposed.roleVersion === 'number' && Number(targetRole.version) !== proposed.roleVersion) {
            await tx.query(
              `UPDATE role_change_requests SET status='rejected',decided_by=$1,decided_by_name=$2,decided_at=$3,
               decision_comment='Rejected automatically because the target role changed after this request was submitted.',
               applied_at=NULL WHERE id=$4`,
              [ctx.user.id, ctx.user.fullName, now(), requestId],
            )
            await tx.query(`INSERT INTO role_change_history (request_id,action,actor_user_id,actor_name,comment,snapshot) VALUES ($1,'REJECTED',$2,$3,'Stale request',$4)`,
              [requestId, ctx.user.id, ctx.user.fullName, proposed])
            await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'ROLE_CHANGE_REJECTED', entityType: 'role_change_request', entityId: requestId, newValue: { reason: 'stale_role_version' } }, tx.query)
            return
          }
          if (user.roleId === 'system_admin' && proposed.roleId !== 'system_admin') {
            if (await countOtherActiveSystemAdmins(row.targetUserId, tx) === 0) throw new Error('This is the last active System Administrator.')
          }
          if (ctx.user.id === row.targetUserId) throw new Error('You cannot assign or replace your own role.')
          await tx.query(`UPDATE users SET role_id=$1,updated_at=$2 WHERE id=$3`, [proposed.roleId, now(), row.targetUserId])
          await tx.query(`DELETE FROM sessions WHERE user_id=$1`, [row.targetUserId])
        }

        await tx.query(
          `UPDATE role_change_requests SET status='approved',decided_by=$1,decided_by_name=$2,decided_at=$3,
           decision_comment=$4,applied_at=$3 WHERE id=$5`,
          [ctx.user.id, ctx.user.fullName, now(), parsedComment.data, requestId],
        )
        await tx.query(`INSERT INTO role_change_history (request_id,action,actor_user_id,actor_name,comment,snapshot) VALUES ($1,'APPROVED',$2,$3,$4,$5)`,
          [requestId, ctx.user.id, ctx.user.fullName, parsedComment.data, proposed])
        await tx.query(`INSERT INTO role_change_history (request_id,action,actor_user_id,actor_name,comment,snapshot) VALUES ($1,'APPLIED',$2,$3,$4,$5)`,
          [requestId, ctx.user.id, ctx.user.fullName, parsedComment.data, proposed])
        await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'ROLE_CHANGE_APPROVED', entityType: 'role_change_request', entityId: requestId, newValue: { decision, comment: parsedComment.data } }, tx.query)
        await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'ROLE_CHANGE_APPLIED', entityType: 'role_change_request', entityId: requestId, newValue: proposed }, tx.query)
      }
    })
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : 'The role change could not be decided.' }
  }
  revalidatePath('/roles')
  revalidatePath('/users')
  revalidatePath('/')
  return { status: 'success', message: decision === 'approved' ? 'Role change approved and applied.' : 'Role change rejected.' }
}

export async function withdrawRoleChangeRequestAction(requestId: string): Promise<ActionState> {
  const ctx = await requireAdmin()
  if (!ctx) return UNAUTHORIZED
  try {
    await transaction(async (tx) => {
      const row = await tx.queryOne<{ status: string; requestedBy: string; proposedState: unknown }>(
        `SELECT status, requested_by AS \`requestedBy\`, proposed_state AS \`proposedState\` FROM role_change_requests WHERE id=$1 FOR UPDATE`,
        [requestId],
      )
      if (!row || row.status !== 'pending') throw new Error('Only a pending request can be withdrawn.')
      if (row.requestedBy !== ctx.user.id) throw new Error('Only the requester can withdraw this request.')
      await tx.query(`UPDATE role_change_requests SET status='withdrawn',decided_by=$1,decided_by_name=$2,decided_at=$3 WHERE id=$4`,
        [ctx.user.id, ctx.user.fullName, now(), requestId])
      await tx.query(`INSERT INTO role_change_history (request_id,action,actor_user_id,actor_name,comment,snapshot) VALUES ($1,'WITHDRAWN',$2,$3,'',$4)`,
        [requestId, ctx.user.id, ctx.user.fullName, row.proposedState])
      await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'ROLE_CHANGE_WITHDRAWN', entityType: 'role_change_request', entityId: requestId }, tx.query)
    })
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : 'The request could not be withdrawn.' }
  }
  revalidatePath('/roles')
  return { status: 'success', message: 'Role change request withdrawn.' }
}

export async function createRoleFormAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const data = formObject(formData)
  return createRoleChangeRequestAction('role_create', {
    name: data.name,
    description: data.description,
    permissions: formData.getAll('permission'),
  }, String(data.businessReason ?? ''))
}

export async function editRoleFormAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const data = formObject(formData)
  return createRoleChangeRequestAction('role_edit', {
    roleId: data.roleId,
    name: data.name,
    description: data.description,
    permissions: formData.getAll('permission'),
  }, String(data.businessReason ?? ''))
}

export async function archiveRoleFormAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const data = formObject(formData)
  return createRoleChangeRequestAction('role_archive', { roleId: data.roleId }, String(data.businessReason ?? ''))
}

export async function assignRoleFormAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const data = formObject(formData)
  return createRoleChangeRequestAction('user_role_assign', { userId: data.userId, roleId: data.roleId }, String(data.businessReason ?? ''))
}

export async function decideRoleFormAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const data = formObject(formData)
  return decideRoleChangeRequestAction(String(data.requestId), data.decision === 'approved' ? 'approved' : 'rejected', String(data.decisionComment ?? ''))
}
