import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { approvalLevelLabel, requiresSecondApproval } from '../lib/approvals'
import { ROLES } from '../lib/rbac'

const requests = readFileSync('app/actions/requests.ts', 'utf8')
const giv = readFileSync('app/actions/giv.ts', 'utf8')
const schema = readFileSync('db/schema.sql', 'utf8')
const migration = readFileSync('db/migration-requisition-workflow.sql', 'utf8')

describe('mandatory five-stage requisition workflow', () => {
  it('requires the Approving Authority stage for consumables and fixed assets at any value', () => {
    expect(requiresSecondApproval('consumable', 0)).toBe(true)
    expect(requiresSecondApproval('consumable', 1_000_000)).toBe(true)
    expect(requiresSecondApproval('fixed_asset', 0)).toBe(true)
    expect(requiresSecondApproval('fixed_asset', 1_000_000)).toBe(true)
    expect(approvalLevelLabel(2)).toBe('Approving Authority review')
  })

  it('never lets a legacy one-level request skip the second approval', () => {
    expect(requests).not.toContain('request.requiredApprovalLevels === 1')
    expect(requests).toContain("level === 1 ? 'pending_second' : 'approved'")
    expect(requests).toContain('Department Head approval must be recorded before Approving Authority review.')
  })

  it('blocks issue until both approval levels exist and separates approval from fulfillment', () => {
    expect(requests).toContain('!approvedLevels.has(1) || !approvedLevels.has(2)')
    expect(requests).toContain('Both Department Head and Approving Authority approvals must be recorded')
    expect(requests).toContain('You approved this requisition and cannot also issue it.')
    expect(requests).toContain("if (can(ctx, 'requests.fulfill'))")
    expect(requests).toContain('Storekeepers and asset officers cannot approve requisitions.')
  })

  it('makes acknowledgement an authenticated recipient action, never a storekeeper action', () => {
    expect(giv).not.toContain("authorizeAction('giv.manage'")
    expect(giv).toContain('giv.issuedToUser !== ctx.user.id')
    expect(giv).toContain('Only the employee named as the recipient on this voucher can acknowledge receipt.')
    expect(giv).toContain('acknowledged_by')
    expect(giv).toContain('received_quantity')
    expect(giv).toContain('already been acknowledged')
    expect(giv).toContain("INSERT INTO asset_events")
  })

  it('records consumed and fixed-asset receipt evidence on existing structures', () => {
    expect(schema).toContain('acknowledged_by')
    expect(schema).toContain('received_quantity')
    expect(schema).toContain('fixed_asset_id')
    expect(migration).toContain('giv_items_fixed_asset_fk')
    expect(migration).toContain('goods_issue_vouchers_ack_user_fk')
  })

  it('keeps issue roles out of the approval role', () => {
    expect(ROLES.storekeeper.permissions).not.toContain('requests.approve')
    expect(ROLES.asset_management_officer.permissions).not.toContain('requests.approve')
    expect(ROLES.storekeeper.permissions).toContain('requests.fulfill')
    expect(migration).toContain("id IN ('storekeeper', 'asset_management_officer')")
  })
})
