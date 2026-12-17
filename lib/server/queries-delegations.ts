import 'server-only'
import type { Delegation, RoleId } from '@/lib/types'
import { writeAudit } from './audit'
import { newId, now, sql, sqlOne, transaction } from './db'
import { notifyUsers } from './notifications'
import type { SessionContext } from './session'
import { findRole } from './roles'

const DELEGATION_COLS = (t = 'd') =>
  `${t}.id, ${t}.delegator_user_id AS \`delegatorUserId\`, du.full_name AS \`delegatorName\`,
   ${t}.delegate_user_id AS \`delegateUserId\`, eu.full_name AS \`delegateName\`,
   ${t}.starts_on AS \`startsOn\`, ${t}.ends_on AS \`endsOn\`, ${t}.reason, ${t}.status,
   ${t}.created_by AS \`createdBy\`, cu.full_name AS \`createdByName\`, ${t}.created_at AS \`createdAt\`,
   ${t}.revoked_by AS \`revokedBy\`, ru.full_name AS \`revokedByName\`, ${t}.revoked_at AS \`revokedAt\``

const DELEGATION_JOINS = `
  JOIN users du ON du.id = d.delegator_user_id
  JOIN users eu ON eu.id = d.delegate_user_id
  JOIN users cu ON cu.id = d.created_by
  LEFT JOIN users ru ON ru.id = d.revoked_by`

export async function listDelegations(filters: { status?: string } = {}) {
  const params: unknown[] = []
  const clauses = ['TRUE']
  if (filters.status) {
    params.push(filters.status)
    clauses.push(`d.status = $${params.length}`)
  }
  return sql<Delegation>(
    `SELECT ${DELEGATION_COLS()} FROM delegations d ${DELEGATION_JOINS}
     WHERE ${clauses.join(' AND ')}
     ORDER BY d.starts_on DESC, d.created_at DESC`,
    params,
  )
}

export function findDelegation(id: string) {
  return sqlOne<Delegation>(`SELECT ${DELEGATION_COLS()} FROM delegations d ${DELEGATION_JOINS} WHERE d.id = $1`, [id])
}

/** Users who may act as delegator or delegate in the delegation form. */
export function delegationUserOptions() {
  return sql<{ id: string; fullName: string; roleId: string; branchId: string; status: string }>(
    `SELECT id, full_name AS \`fullName\`, role_id AS \`roleId\`, branch_id AS \`branchId\`, status
     FROM users WHERE status = 'active' ORDER BY full_name`,
  )
}

export class DelegationError extends Error {}


/** True when the user currently holds any active approval delegation. */
export async function hasActiveApprovalDelegation(userId: string) {
  const row = await sqlOne<{ id: string }>(
    `SELECT d.id FROM delegations d
     JOIN users u ON u.id = d.delegator_user_id
     WHERE d.delegate_user_id = $1 AND d.status = 'active'
       AND d.starts_on <= CURRENT_DATE AND d.ends_on >= CURRENT_DATE
       AND u.status = 'active'
     LIMIT 1`,
    [userId],
  )
  return Boolean(row)
}

export interface ActiveDelegation {
  delegatorUserId: string
  delegatorRole: RoleId
  delegatorBranchId: string
  delegatorDepartmentId: string | null
}

/** The delegation covering this delegate for a given approval level, if any. */
export async function activeDelegationFor(
  tx: { queryOne<T>(text: string, params?: unknown[]): Promise<T | null> },
  delegateUserId: string,
  level: 1 | 2,
) {
  return tx.queryOne<ActiveDelegation>(
    `SELECT d.delegator_user_id AS \`delegatorUserId\`, u.role_id AS \`delegatorRole\`,
            u.branch_id AS \`delegatorBranchId\`, u.department_id AS \`delegatorDepartmentId\`
     FROM delegations d
     JOIN users u ON u.id = d.delegator_user_id
     JOIN roles r ON r.id = u.role_id
     WHERE d.delegate_user_id = $1 AND d.status = 'active'
       AND d.starts_on <= CURRENT_DATE AND d.ends_on >= CURRENT_DATE
       AND u.status = 'active' AND r.status = 'active'
       AND JSON_CONTAINS(r.permissions, $2)
       AND ${level === 2 ? "JSON_CONTAINS(r.permissions, $3)" : "NOT JSON_CONTAINS(r.permissions, $3)"}
     ORDER BY d.starts_on DESC, d.created_at DESC
     LIMIT 1`,
    [delegateUserId, JSON.stringify('requests.approve'), JSON.stringify('scope.all_branches')],
  )
}

export async function createDelegation(
  ctx: SessionContext,
  input: {
    delegatorUserId: string
    delegateUserId: string
    startsOn: string
    endsOn: string
    reason: string
  },
) {
  return transaction(async (tx) => {
    if (input.delegatorUserId === input.delegateUserId) {
      throw new DelegationError('An approver cannot delegate to themselves.')
    }
    const delegator = await tx.queryOne<{ id: string; fullName: string; roleId: string; status: string }>(
      `SELECT id, full_name AS \`fullName\`, role_id AS \`roleId\`, status FROM users WHERE id = $1`,
      [input.delegatorUserId],
    )
    if (!delegator || delegator.status !== 'active') throw new DelegationError('Select an active delegator.')
    const delegatorRole = await findRole(delegator.roleId)
    if (!delegatorRole?.permissions.includes('requests.approve')) {
      throw new DelegationError('Approval authority can only be delegated by a Department Head, Branch Manager or Approving Authority.')
    }
    const delegate = await tx.queryOne<{ id: string; fullName: string; status: string }>(
      `SELECT id, full_name AS \`fullName\`, status FROM users WHERE id = $1`,
      [input.delegateUserId],
    )
    if (!delegate || delegate.status !== 'active') throw new DelegationError('Select an active delegate.')
    if (input.endsOn < input.startsOn) throw new DelegationError('The end date must be on or after the start date.')

    const overlap = await tx.queryOne<{ id: string }>(
      `SELECT id FROM delegations
       WHERE delegator_user_id = $1 AND status = 'active'
         AND starts_on <= $2 AND ends_on >= $3
       LIMIT 1`,
      [input.delegatorUserId, input.endsOn, input.startsOn],
    )
    if (overlap) throw new DelegationError('This approver already has an active delegation covering those dates.')

    const id = newId('dlg')
    const timestamp = now()
    await tx.query(
      `INSERT INTO delegations
        (id, delegator_user_id, delegate_user_id, starts_on, ends_on, reason, status, created_by, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,'active',$7,$8)`,
      [id, input.delegatorUserId, input.delegateUserId, input.startsOn, input.endsOn, input.reason, ctx.user.id, timestamp],
    )
    await notifyUsers(tx, [input.delegateUserId, input.delegatorUserId], {
      type: 'delegation',
      title: `Approval authority delegated from ${input.startsOn} to ${input.endsOn}`,
      body: `${delegator.fullName} delegated approval authority to ${delegate.fullName}. Reason: ${input.reason}`,
      entityType: 'delegation',
      entityId: id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'DELEGATION_CREATED',
        entityType: 'delegation',
        entityId: id,
        newValue: {
          delegator: delegator.fullName,
          delegate: delegate.fullName,
          startsOn: input.startsOn,
          endsOn: input.endsOn,
          reason: input.reason,
        },
      },
      tx.query,
    )
    return { id }
  })
}

export async function revokeDelegation(ctx: SessionContext, id: string, reason: string) {
  return transaction(async (tx) => {
    const record = await tx.queryOne<Delegation>(
      `SELECT ${DELEGATION_COLS()} FROM delegations d ${DELEGATION_JOINS} WHERE d.id = $1 FOR UPDATE`,
      [id],
    )
    if (!record) throw new DelegationError('Delegation not found.')
    if (record.status !== 'active') throw new DelegationError('This delegation is no longer active.')
    const timestamp = now()
    await tx.query(
      `UPDATE delegations SET status = 'revoked', revoked_by = $1, revoked_at = $2,
         reason = CONCAT(reason, ' | Revoked: ', $3) WHERE id = $4`,
      [ctx.user.id, timestamp, reason, id],
    )
    await notifyUsers(tx, [record.delegateUserId, record.delegatorUserId], {
      type: 'delegation',
      title: 'Approval delegation revoked',
      body: `The delegation from ${record.delegatorName} to ${record.delegateName} was revoked. ${reason}`,
      entityType: 'delegation_revocation',
      entityId: id,
    })
    await writeAudit(
      {
        userId: ctx.user.id,
        username: ctx.user.username,
        action: 'DELEGATION_REVOKED',
        entityType: 'delegation',
        entityId: id,
        oldValue: { status: record.status },
        newValue: { status: 'revoked', reason },
      },
      tx.query,
    )
    return record
  })
}
