import { describe, expect, it } from 'vitest'
import { navForPermissions, navForRole } from '../lib/navigation'
import { ROLES } from '../lib/rbac'
import type { BuiltinRoleId } from '../lib/types'

function hrefsFor(roleId: BuiltinRoleId, permissions = ROLES[roleId].permissions) {
  return navForRole(roleId, permissions).flatMap((group) => group.items.map((item) => item.href))
}

describe('role-scoped sidebar', () => {
  const scopes: Array<{ role: BuiltinRoleId; show: string[]; hide: string[] }> = [
    {
      role: 'asset_management_officer',
      show: ['/grv', '/giv', '/stock', '/assets', '/requests'],
      hide: ['/finance', '/users', '/roles', '/clearances'],
    },
    {
      role: 'approving_authority',
      show: ['/requests', '/adjustments', '/assets', '/finance'],
      hide: ['/grv', '/giv', '/stock', '/users', '/roles'],
    },
    {
      role: 'hr_officer',
      show: ['/clearances', '/users', '/returns', '/assets'],
      hide: ['/finance', '/grv', '/giv', '/stock', '/roles'],
    },
    {
      role: 'branch_manager',
      show: ['/departments', '/users', '/requests', '/clearances'],
      hide: ['/grv', '/giv', '/finance', '/roles', '/audit'],
    },
    {
      role: 'department_head',
      show: ['/requests', '/returns', '/assets', '/clearances'],
      hide: ['/grv', '/giv', '/finance', '/users', '/roles', '/adjustments'],
    },
    {
      role: 'employee',
      show: ['/assets/my', '/items', '/requests', '/returns', '/notifications'],
      hide: ['/reports', '/stock', '/assets', '/users', '/finance', '/clearances', '/roles'],
    },
    {
      role: 'finance_officer',
      show: ['/finance', '/assets', '/reports', '/returns'],
      hide: ['/grv', '/giv', '/stock', '/requests', '/users', '/clearances', '/items'],
    },
  ]

  it.each(scopes)('shows only $role modules', ({ role, show, hide }) => {
    const hrefs = hrefsFor(role)
    for (const item of show) expect(hrefs).toContain(item)
    for (const item of hide) expect(hrefs).not.toContain(item)
  })

  it('still hides links when the database role permissions are removed', () => {
    expect(hrefsFor('employee', [])).toEqual([])
    expect(hrefsFor('finance_officer', ['dashboard.view'])).not.toContain('/finance')
  })

  it('keeps permission-driven navigation for administrator, legacy and custom roles', () => {
    expect(navForRole('system_admin', ROLES.system_admin.permissions)).toEqual(
      navForPermissions(ROLES.system_admin.permissions),
    )
    expect(navForRole('custom_role', ['items.view'])).toEqual(navForPermissions(['items.view']))
  })

  it('covers every role shown on the sign-in demo list', () => {
    for (const role of scopes.map((scope) => scope.role)) {
      expect(ROLES[role]).toBeTruthy()
      expect(hrefsFor(role).length).toBeGreaterThan(0)
    }
  })
})
