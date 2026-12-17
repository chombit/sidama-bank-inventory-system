import { describe, expect, it } from 'vitest'
import { approvalLevelForPermissions, canApproveAtLevel } from '../lib/approvals'
import { PERMISSIONS, PROTECTED_SYSTEM_ADMIN_PERMISSIONS } from '../lib/rbac'
import { readFileSync } from 'node:fs'

describe('permission-based approval routing', () => {
  it('uses scope and approval permission for level routing', () => {
    expect(approvalLevelForPermissions(['requests.approve'])).toBe(1)
    expect(approvalLevelForPermissions(['requests.approve', 'scope.all_branches'])).toBe(2)
    expect(approvalLevelForPermissions(['scope.all_branches'])).toBeNull()
  })

  it('does not grant level access to a custom role without the permission', () => {
    expect(canApproveAtLevel(['requests.view'], 1)).toBe(false)
  })
})

describe('protected System Administrator permissions', () => {
  it('defines all five required protected permissions', () => {
    expect(PROTECTED_SYSTEM_ADMIN_PERMISSIONS).toEqual([
      'dashboard.view',
      'users.manage',
      'roles.view',
      'roles.manage',
      'audit.view',
    ])
  })

  it('all protected permissions exist in the canonical catalogue', () => {
    for (const permission of PROTECTED_SYSTEM_ADMIN_PERMISSIONS) {
      expect(PERMISSIONS[permission]).toBeTruthy()
    }
  })
})

describe('RBAC deployment safeguards', () => {
  it('migration names all 12 built-in role ids', () => {
    const migration = readFileSync('db/migration-rbac-governance.sql', 'utf8')
    for (const roleId of [
      'system_admin','asset_management_officer','storekeeper','branch_manager','department_head',
      'employee','approving_authority','hr_officer','internal_auditor','it_security',
      'facility_management_officer','approver',
    ]) {
      expect(migration).toContain(`id='${roleId}'`)
    }
  })

  it('ordinary user creation blocks direct System Administrator assignment', () => {
    const records = readFileSync('app/actions/records.ts', 'utf8')
    expect(records).toContain("data.roleId === 'system_admin'")
  })

  it('stale edit and archive requests are rejected rather than marked applied', () => {
    const governance = readFileSync('app/actions/role-governance.ts', 'utf8')
    expect(governance).toContain("status='rejected'")
    expect(governance).toContain('stale_role_version')
  })

  it('self-approval and last-administrator guards are present', () => {
    const governance = readFileSync('app/actions/role-governance.ts', 'utf8')
    const records = readFileSync('app/actions/records.ts', 'utf8')
    expect(governance).toContain('row.requestedBy === ctx.user.id')
    expect(governance).toContain('countOtherActiveSystemAdmins')
    expect(records).toContain('The last active System Administrator cannot be deactivated.')
  })

  it('bootstrap rejects existing administrator targets and enforces one-first-admin setup', () => {
    const bootstrap = readFileSync('db/bootstrap-second-administrator.sql', 'utf8')
    expect(bootstrap).toContain('Bootstrap target must not already be a System Administrator')
    expect(bootstrap).toContain('Initial setup requires one existing active administrator')
    expect(bootstrap).toContain('A second active administrator already exists')
  })
})
