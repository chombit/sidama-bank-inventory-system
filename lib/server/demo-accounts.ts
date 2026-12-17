import 'server-only'

/**
 * Local demonstration credentials only. This module is read by the server
 * component for the sign-in page, which decides whether the section is sent to
 * the browser at all. Never enable it against a production database.
 *
 * The shared demo password is never committed. Set IAMS_DEMO_PASSWORD in your
 * local environment (.env.local) to enable the demo sign-in section.
 */
export function getDemoPassword(): string | undefined {
  const value = process.env.IAMS_DEMO_PASSWORD?.trim()
  return value || undefined
}

export const DEMO_ACCOUNTS = [
  { label: 'System Administrator', username: 'admin' },
  { label: 'Asset Management Officer', username: 'asset.officer' },
  { label: 'Approving Authority', username: 'approving.authority' },
  { label: 'HR Officer', username: 'hr.officer' },
  { label: 'Storekeeper', username: 'store.hws' },
  { label: 'Branch Manager', username: 'manager.hws' },
  { label: 'Department Head', username: 'department.head' },
  { label: 'Employee', username: 'employee.hws' },
  { label: 'Internal Auditor', username: 'auditor' },
  { label: 'IT Security', username: 'itsecurity' },
  { label: 'Finance Officer (acceptance account)', username: 'acceptance.finance' },
] as const

/**
 * Server-side gate: production never renders demo credentials, and the section
 * is only shown when the configured database is the local development instance
 * (or an operator explicitly opts in for a demo environment).
 */
export function demoAccountsEnabled(): boolean {
  if (process.env.NODE_ENV === 'production') return false
  if (process.env.IAMS_DEMO_ACCOUNTS === 'off') return false
  if (!getDemoPassword()) return false
  if (process.env.IAMS_DEMO_ACCOUNTS === 'on') return true
  const url = process.env.DATABASE_URL ?? ''
  return /(?:@|\/\/)(?:localhost|127\.0\.0\.1)(?::|\/|$)/.test(url)
}
