import type { ItemType } from './types'
import type { Permission } from './rbac'

/**
 * Bank approval policy for every requisition, consumable or fixed asset:
 * - Level 1: the Department Head (or a branch-scoped approver acting in that role).
 * - Level 2: the Approving Authority (or a delegate under the configured delegation policy).
 *
 * Approval routing is derived from configured permissions, never from role ids:
 * `requests.approve` is required, and `scope.all_branches` selects level 2.
 * A user who can fulfill requests (storekeeper / asset officer) must never decide
 * a requisition; that separation is enforced by the request actions.
 */
export const MANDATORY_APPROVAL_LEVELS = 2

/** Retained for report compatibility. The threshold no longer bypasses approval. */
export const HIGH_VALUE_THRESHOLD_BIRR = 50_000

export function approvalLevelForPermissions(permissions: readonly Permission[]): 1 | 2 | null {
  if (!permissions.includes('requests.approve')) return null
  return permissions.includes('scope.all_branches') ? 2 : 1
}

export function canApproveAtLevel(permissions: readonly Permission[], level: 1 | 2) {
  return approvalLevelForPermissions(permissions) === level
}

/**
 * Every requisition, including consumables and fixed assets, requires the
 * Department Head and then the Approving Authority. Item type and value never
 * bypass the second stage.
 */
export function requiresSecondApproval(_itemType: ItemType, _estimatedCost: number) {
  return true
}

export function approvalLevelLabel(level: 1 | 2) {
  return level === 1 ? 'Department Head review' : 'Approving Authority review'
}
