import type { ItemType, RoleId } from './types'

/**
 * Bank approval policy:
 * - Level 1: the requester's department head / branch manager (maker-checker).
 * - Level 2: the Approving Authority for fixed assets or high-value consumables.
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

export const SECOND_LEVEL_APPROVER_ROLES: RoleId[] = ['approving_authority']

export const APPROVER_ROLES_BY_LEVEL: Record<1 | 2, RoleId[]> = {
  1: FIRST_LEVEL_APPROVER_ROLES,
  2: SECOND_LEVEL_APPROVER_ROLES,
}

export function canApproveAtLevel(roleId: RoleId, level: 1 | 2) {
  return APPROVER_ROLES_BY_LEVEL[level].includes(roleId)
}

/** Fixed assets always need Approving Authority clearance; consumables only above the value threshold. */
export function requiresSecondApproval(itemType: ItemType, estimatedCost: number) {
  return itemType === 'fixed_asset' || estimatedCost >= HIGH_VALUE_THRESHOLD_BIRR
}

export function approvalLevelLabel(level: 1 | 2) {
  return level === 1 ? 'Department / branch review' : 'Approving Authority review'
}
