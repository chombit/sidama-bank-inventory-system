import type { ItemType, RoleId } from './types'

/**
 * Bank approval policy:
 * - Level 1: the requester's department head / branch manager (maker-checker).
 * - Level 2: Facility Management for fixed assets or high-value consumables.
 *
 * System administrators can cover either level but, like everyone else, may never
 * approve a request they raised themselves.
 */
export const HIGH_VALUE_THRESHOLD_BIRR = 50_000

export const FIRST_LEVEL_APPROVER_ROLES: RoleId[] = [
  'department_head',
  'branch_manager',
  'approver',
  'system_admin',
]

export const SECOND_LEVEL_APPROVER_ROLES: RoleId[] = ['facility_management_officer', 'system_admin']

export const APPROVER_ROLES_BY_LEVEL: Record<1 | 2, RoleId[]> = {
  1: FIRST_LEVEL_APPROVER_ROLES,
  2: SECOND_LEVEL_APPROVER_ROLES,
}

export function canApproveAtLevel(roleId: RoleId, level: 1 | 2) {
  return APPROVER_ROLES_BY_LEVEL[level].includes(roleId)
}

/** Fixed assets always need Facility Management; consumables only above the value threshold. */
export function requiresSecondApproval(itemType: ItemType, estimatedCost: number) {
  return itemType === 'fixed_asset' || estimatedCost >= HIGH_VALUE_THRESHOLD_BIRR
}

export function approvalLevelLabel(level: 1 | 2) {
  return level === 1 ? 'Department / branch review' : 'Facility Management review'
}
