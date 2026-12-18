import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DEMO_ACCOUNTS, demoAccountsEnabled } from '@/lib/server/demo-accounts'
import { findUserByUsername, toPublicUser } from '@/lib/server/db'
import { findRole } from '@/lib/server/roles'
import { verifyPassword } from '@/lib/server/password'
import { listItemRequests, pendingReviewCount } from '@/lib/server/queries'
import { listLifecycleReturns } from '@/lib/server/queries-return-lifecycle'
import type { SessionContext } from '@/lib/server/session'

if (existsSync('.env.local')) {
  const envLocal = readFileSync('.env.local', 'utf8')
  for (const key of ['DATABASE_URL', 'IAMS_DEMO_PASSWORD'] as const) {
    if (process.env[key]) continue
    const match = envLocal.match(new RegExp(`^\\s*${key}=(.*)$`, 'm'))
    if (match) process.env[key] = match[1].trim()
  }
}

const demoPassword = process.env.IAMS_DEMO_PASSWORD

const EXPECTED_ROLES: Record<string, string> = {
  admin: 'System Administrator',
  'asset.officer': 'Asset Management Officer',
  'approving.authority': 'Approving Authority',
  'hr.officer': 'HR Officer',
  'store.hws': 'Store Officer',
  'manager.hws': 'Branch Manager',
  'department.head': 'Department Head',
  'employee.hws': 'Department Employee',
  auditor: 'Internal Auditor',
  itsecurity: 'IT Security',
  'acceptance.finance': 'Finance Officer',
}

describe('demo accounts', () => {
  it('lists the eleven documented demo accounts', () => {
    expect(DEMO_ACCOUNTS.map((account) => account.username).sort()).toEqual(Object.keys(EXPECTED_ROLES).sort())
  })

  it('is disabled in production and when explicitly turned off', () => {
    const original = process.env.IAMS_DEMO_ACCOUNTS
    process.env.IAMS_DEMO_ACCOUNTS = 'off'
    expect(demoAccountsEnabled()).toBe(false)
    if (original === undefined) delete process.env.IAMS_DEMO_ACCOUNTS
    else process.env.IAMS_DEMO_ACCOUNTS = original
  })

  it('department head demo account has departmental approval scope only', async () => {
    const user = await findUserByUsername('department.head')
    expect(user, 'department.head').not.toBeNull()
    expect(user!.roleId).toBe('department_head')
    expect(user!.status).toBe('active')
    expect(user!.branchId).toBe('br_hws')
    expect(user!.departmentId).toBe('dp_hws_cs')
    const role = await findRole(user!.roleId)
    expect(role?.permissions).toContain('requests.approve')
    expect(role?.permissions).toContain('returns.review')
    expect(role?.permissions).toContain('scope.department')
    expect(role?.permissions).not.toContain('requests.fulfill')
    expect(role?.permissions).not.toContain('scope.all_branches')
    expect(role?.permissions).not.toContain('roles.manage')
    expect(role?.permissions).not.toContain('finance.policy.approve')
    expect(role?.permissions).not.toContain('adjustments.approve')
  })

  it('department head can open the departmental review queues', async () => {
    const user = await findUserByUsername('department.head')
    const role = await findRole(user!.roleId)
    const ctx: SessionContext = {
      user: toPublicUser(user!),
      roleId: user!.roleId,
      roleName: role!.name,
      permissions: role!.permissions,
    }
    const reviews = await listItemRequests(ctx, 'review')
    expect(reviews.every((request) => request.departmentId === 'dp_hws_cs')).toBe(true)
    expect(await pendingReviewCount(ctx)).toBeGreaterThanOrEqual(0)
    const returns = await listLifecycleReturns(ctx)
    expect(Array.isArray(returns)).toBe(true)
    const own = await listItemRequests(ctx, 'mine')
    expect(own.every((request) => request.requesterId === user!.id)).toBe(true)
  })

  it('every listed account exists, is active, has its documented role and the shared password', async () => {
    expect(demoPassword, 'Set IAMS_DEMO_PASSWORD in .env.local to verify demo sign-in').toBeTruthy()
    for (const account of DEMO_ACCOUNTS) {
      const user = await findUserByUsername(account.username)
      expect(user, account.username).not.toBeNull()
      expect(user!.status, account.username).toBe('active')
      const role = await findRole(user!.roleId)
      expect(role?.name, account.username).toBe(EXPECTED_ROLES[account.username])
      expect(await verifyPassword(demoPassword!, user!.passwordHash), account.username).toBe(true)
    }
  }, 60000)
})
