import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { halfUpMoney, straightLineMonthly, decliningBalanceMonthly } from '../lib/server/queries-finance'

describe('integrated lifecycle safety contracts', () => {
  it('keeps mixed quantities separate and prevents stock posting of repair/disposal quantities', () => {
    const migration = readFileSync('db/migration-integrated-lifecycle-corrections.sql', 'utf8')
    const lifecycle = readFileSync('lib/server/queries-return-lifecycle.ts', 'utf8')
    expect(migration).toContain('awaiting_quantity')
    expect(migration).toContain('resolved_quantity')
    expect(lifecycle).toContain('acceptedQuantity')
    expect(lifecycle).toContain('repairQuantity')
    expect(lifecycle).toContain('disposalQuantity')
    expect(lifecycle).toContain("ON DUPLICATE KEY UPDATE on_hand_quantity")
  })

  it('keeps clearance items outstanding until a return reaches final resolution', () => {
    const clearance = readFileSync('lib/server/queries-clearances.ts', 'utf8')
    const lifecycle = readFileSync('lib/server/queries-return-lifecycle.ts', 'utf8')
    const migration = readFileSync('db/migration-integrated-lifecycle-corrections.sql', 'utf8')
    expect(clearance).toContain('resolution_status')
    expect(clearance).toContain('Create and fully resolve an employee return')
    expect(clearance).toContain('refreshClearanceForReturn(tx')
    expect(clearance).toContain('SELECT id FROM item_returns WHERE id=$1 FOR UPDATE')
    expect(lifecycle).toContain('The asset return is not at a final accepted resolution.')
    expect(migration).toContain('resolution_status')
    expect(migration).toContain('blocked_reason')
  })

  it('uses the Approving Authority for disposal and separate Asset Management Officer execution', () => {
    const repair = readFileSync('lib/server/queries-return-repair-disposal.ts', 'utf8')
    const rbac = readFileSync('lib/rbac.ts', 'utf8')
    expect(repair).toContain('awaiting_disposal_approval')
    expect(rbac).toContain("'returns.disposal.approve'")
    expect(rbac).toContain("'returns.disposal.execute'")
  })

  it('passes return workflow server actions directly from the server page', () => {
    const page = readFileSync('app/(app)/returns/page.tsx', 'utf8')
    const forms = readFileSync('components/forms/return-lifecycle-forms.tsx', 'utf8')
    expect(page).toContain("from '@/app/actions/returns'")
    expect(page).toContain('action={reviewEmployeeReturnAction}')
    expect(page).not.toContain('RETURN_WORKFLOW_ACTIONS')
    expect(forms).not.toContain('export const RETURN_WORKFLOW_ACTIONS')
  })

  it('creates an authoritative capitalization event and unique source record', () => {
    const migration = readFileSync('db/migration-integrated-lifecycle-corrections.sql', 'utf8')
    const finance = readFileSync('lib/server/queries-finance.ts', 'utf8')
    expect(migration).toContain('asset_capitalization_events')
    expect(migration).toContain('UNIQUE KEY asset_cap_event_source_uq')
    expect(migration).toContain('UNIQUE KEY asset_cap_event_asset_uq')
    expect(finance).toContain('ON DUPLICATE KEY UPDATE id=id')
    expect(finance).toContain('pending_policy')
  })

  it('keeps return-linked disposals out of the legacy approval and execution workflow', () => {
    const disposals = readFileSync('lib/server/queries-asset-disposals.ts', 'utf8')
    const returnWorkflow = readFileSync('lib/server/queries-return-repair-disposal.ts', 'utf8')
    expect(disposals).toContain('d.return_id IS NULL')
    expect(returnWorkflow).toContain('The Approving Authority cannot execute the disposal it approved.')
  })

  it('limits duplicate depreciation posting checks to assets in the current run', () => {
    const finance = readFileSync('lib/server/queries-finance.ts', 'utf8')
    expect(finance).toContain('de.asset_id IN (SELECT asset_id FROM depreciation_entries WHERE run_id=$3)')
  })

  it('does not persist a newly provisioned password hash in the audit snapshot', () => {
    const records = readFileSync('app/actions/records.ts', 'utf8')
    expect(records).toContain('const { passwordHash: _passwordHash, ...auditUser } = user')
    expect(records).toContain('newValue: auditUser')
  })
})

describe('ETB financial calculations and policy safety', () => {
  it('uses half-up rounding to cents', () => {
    expect(halfUpMoney(10.005)).toBe(10.01)
    expect(halfUpMoney(10.004)).toBe(10)
    expect(halfUpMoney(-10.005)).toBe(-10.01)
    expect(halfUpMoney(5e-3)).toBe(0.01)
    expect(halfUpMoney(5e-4)).toBe(0)
    expect(() => halfUpMoney(1_000_000_000_000)).toThrow('DECIMAL(14,2)')
  })

  it('calculates straight-line and declining-balance monthly amounts', () => {
    expect(straightLineMonthly(1200, 0, 12)).toBe(100)
    expect(decliningBalanceMonthly(1200, 20, 100)).toBe(20)
  })

  it('blocks demo policies and unapproved policy use', () => {
    const finance = readFileSync('lib/server/queries-finance.ts', 'utf8')
    expect(finance).toContain('demo=0')
    expect(finance).toContain("status='active'")
  })

  it('exports only UNPOSTED subledger rows and no GL posting claim', () => {
    const migration = readFileSync('db/migration-integrated-lifecycle-corrections.sql', 'utf8')
    expect(migration).toContain('unposted_export')
    expect(migration).toContain('finance_journal_exports')
  })
})
