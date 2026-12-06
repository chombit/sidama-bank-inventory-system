import type { Permission } from './rbac'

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
    label: 'Procurement',
    items: [
      { href: '/suppliers', label: 'Suppliers', permission: 'suppliers.view' },
      { href: '/purchases', label: 'Purchase receipts', permission: 'purchases.view' },
      { href: '/grv', label: 'Goods receiving (GRV)', permission: 'grv.view' },
      { href: '/giv', label: 'Goods issue (GIV)', permission: 'giv.view' },
      { href: '/serials', label: 'Serial numbers', permission: 'serials.view' },
    ],
  },
  {
    label: 'Governance',
    items: [
      { href: '/roles', label: 'Roles & permissions', permission: 'roles.view' },
      { href: '/audit', label: 'Audit trail', permission: 'audit.view' },
    ],
  },
]

export function navForPermissions(permissions: Permission[]) {
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => permissions.includes(i.permission)) })).filter(
    (g) => g.items.length > 0,
  )
}
