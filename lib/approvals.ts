import type { ItemType, RoleId } from './types'

/**
 * Bank approval policy:
 * - Level 1: the requester's department head / branch manager (maker-checker).
 * - Level 2: Facility / Asset-Store department review (and Approving Authority).
 *
 * The System Administrator configures the system and may never approve or execute
 * business transactions. Nobody may approve a request they raised themselves.
 */
export const HIGH_VALUE_THRESHOLD_BIRR = 50_000

export const FIRST_LEVEL_APPROVER_ROLES: RoleId[] = [
  'department_head',
  'branch_manager',
  'approver',
]

export const SECOND_LEVEL_APPROVER_ROLES: RoleId[] = [
  'asset_management_officer',
  'storekeeper',
  'facility_management_officer',
  'approving_authority',
]

export const APPROVER_ROLES_BY_LEVEL: Record<1 | 2, RoleId[]> = {
  1: FIRST_LEVEL_APPROVER_ROLES,
  2: SECOND_LEVEL_APPROVER_ROLES,
}

export function canApproveAtLevel(roleId: RoleId, level: 1 | 2) {
  return APPROVER_ROLES_BY_LEVEL[level].includes(roleId)
}

/** All employee requests go through department review, then facility/asset-store review before issue. */
export function requiresSecondApproval(_itemType: ItemType, _estimatedCost: number) {
  return true
}

export function approvalLevelLabel(level: 1 | 2) {
  return level === 1 ? 'Department / branch review' : 'Facility / Asset-Store review'
}
