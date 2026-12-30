import type { Permission } from './rbac'
import { isBuiltinRoleId } from './rbac'
import type { BuiltinRoleId } from './types'

export interface NavItem {
  href: string
  label: string
  permission: Permission
}

export interface NavGroup {
  label: string
  items: NavItem[]
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { href: '/', label: 'Dashboard', permission: 'dashboard.view' },
      { href: '/assets/my', label: 'My assets', permission: 'dashboard.view' },
      { href: '/reports', label: 'Reports', permission: 'reports.view' },
      { href: '/notifications', label: 'Notifications', permission: 'notifications.view' },
    ],
  },
  {
    label: 'Organisation',
    items: [
      { href: '/branches', label: 'Branches', permission: 'branches.view' },
      { href: '/departments', label: 'Departments', permission: 'departments.view' },
      { href: '/locations', label: 'Locations', permission: 'locations.view' },
      { href: '/users', label: 'Users', permission: 'users.view' },
    ],
  },
  {
    label: 'Inventory',
    items: [
      { href: '/items', label: 'Item catalogue', permission: 'items.view' },
      { href: '/stock', label: 'Stock balances', permission: 'stock.view' },
      { href: '/requests', label: 'Item requests', permission: 'requests.view' },
      { href: '/adjustments', label: 'Adjustments & write-offs', permission: 'adjustments.view' },
      { href: '/returns', label: 'Item returns', permission: 'returns.view' },
    ],
  },
  {
    label: 'Goods & stores',
    items: [
      { href: '/grv', label: 'Goods receiving (GRV)', permission: 'grv.view' },
      { href: '/giv', label: 'Goods issue (GIV)', permission: 'giv.view' },
      { href: '/serials', label: 'Serial numbers', permission: 'serials.view' },
    ],
  },
  {
    label: 'Assets',
    items: [
      { href: '/assets', label: 'Asset register', permission: 'assets.view' },
      { href: '/assets/transfers', label: 'Asset transfers', permission: 'assets.view' },
      { href: '/assets/maintenance', label: 'Maintenance', permission: 'assets.view' },
      { href: '/assets/losses', label: 'Lost & missing', permission: 'assets.view' },
      { href: '/assets/disposals', label: 'Disposals', permission: 'assets.view' },
      { href: '/assets/verification', label: 'Physical verification', permission: 'assets.view' },
    ],
  },
  {
    label: 'Finance',
    items: [
      { href: '/finance', label: 'Asset finance', permission: 'finance.assets.view' },
    ],
  },
  {
    label: 'Governance',
    items: [
      { href: '/clearances', label: 'Employee clearance', permission: 'clearance.view' },
      { href: '/delegations', label: 'Approval delegations', permission: 'delegations.manage' },
      { href: '/roles', label: 'Roles & permissions', permission: 'roles.view' },
      { href: '/audit', label: 'Audit trail', permission: 'audit.view' },
    ],
  },
]

/**
 * Role-level sidebar scope. These hrefs are the modules a signed-in role should
 * see; items are still checked against the role's database permissions, so a
 * permission removed by governance also removes the link.
 *
 * Roles not listed here (System Administrator, legacy roles and custom roles)
 * keep the permission-driven navigation.
 */
const ROLE_NAV_HREFS: Partial<Record<BuiltinRoleId, readonly string[]>> = {
  asset_management_officer: [
    '/',
    '/assets/my',
    '/reports',
    '/notifications',
    '/locations',
    '/items',
    '/stock',
    '/requests',
    '/adjustments',
    '/returns',
    '/grv',
    '/giv',
    '/serials',
    '/assets',
    '/assets/transfers',
    '/assets/maintenance',
    '/assets/losses',
    '/assets/disposals',
    '/assets/verification',
  ],
  approving_authority: [
    '/',
    '/assets/my',
    '/reports',
    '/notifications',
    '/requests',
    '/adjustments',
    '/returns',
    '/assets',
    '/assets/transfers',
    '/assets/maintenance',
    '/assets/losses',
    '/assets/disposals',
    '/assets/verification',
    '/finance',
  ],
  hr_officer: [
    '/',
    '/assets/my',
    '/reports',
    '/notifications',
    '/departments',
    '/users',
    '/requests',
    '/returns',
    '/assets',
    '/clearances',
  ],
  branch_manager: [
    '/',
    '/assets/my',
    '/reports',
    '/notifications',
    '/departments',
    '/locations',
    '/users',
    '/items',
    '/stock',
    '/requests',
    '/adjustments',
    '/returns',
    '/assets',
    '/assets/transfers',
    '/assets/maintenance',
    '/assets/losses',
    '/assets/disposals',
    '/assets/verification',
    '/clearances',
  ],
  department_head: [
    '/',
    '/assets/my',
    '/reports',
    '/notifications',
    '/items',
    '/stock',
    '/requests',
    '/returns',
    '/assets',
    '/assets/transfers',
    '/clearances',
  ],
  employee: ['/', '/assets/my', '/notifications', '/items', '/requests', '/returns'],
  finance_officer: ['/', '/assets/my', '/reports', '/notifications', '/returns', '/assets', '/finance'],
}

export function navForPermissions(permissions: Permission[]) {
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => permissions.includes(i.permission)) })).filter(
    (g) => g.items.length > 0,
  )
}

/** Sidebar groups for a signed-in role, narrowed further by its current permissions. */
export function navForRole(roleId: string, permissions: Permission[]): NavGroup[] {
  const scope = isBuiltinRoleId(roleId) ? ROLE_NAV_HREFS[roleId] : undefined
  if (!scope) return navForPermissions(permissions)
  return NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => scope.includes(i.href) && permissions.includes(i.permission)),
  })).filter((g) => g.items.length > 0)
}
