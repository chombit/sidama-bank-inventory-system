/**
 * Read-only live verification of the item and fixed-asset detail data against
 * the local database. Does not mutate records.
 *
 * Run with: npx vitest run --config vitest.live.config.ts tests/detail-pages.live.ts
 */
import { existsSync, readFileSync } from 'node:fs'
import { it } from 'vitest'

if (!process.env.DATABASE_URL && existsSync('.env.local')) {
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*DATABASE_URL=(.*)$/)
    if (match) process.env.DATABASE_URL = match[1].trim()
  }
}

import { findRole } from '@/lib/server/roles'
import { findUserByUsername, toPublicUser } from '@/lib/server/db'
import { can } from '@/lib/server/access'
import type { SessionContext } from '@/lib/server/session'
import {
  findItemDetail,
  itemAdjustmentHistory,
  itemDepartmentUsage,
  itemFixedAssets,
  itemGivHistory,
  itemGrvHistory,
  itemMovementHistory,
  itemReturnHistory,
  itemStockBalances,
} from '@/lib/server/queries-item-details'
import {
  assetAuditTrail,
  assetDisposalHistory,
  assetFinanceDocuments,
  assetGivDocuments,
  assetLossHistory,
  assetMaintenanceHistory,
  assetSerialRecords,
  assetTransferHistory,
} from '@/lib/server/queries-asset-details'
import { assetTimeline, itemTimeline } from '@/lib/server/queries-timeline'

let passCount = 0
function check(name: string, condition: boolean, detail = ''): void {
  if (!condition) throw new Error(`Detail-page check failed: ${name} ${detail}`)
  passCount += 1
  console.log(`PASS  ${name}${detail ? ` :: ${detail}` : ''}`)
}

async function ctxFor(username: string): Promise<SessionContext> {
  const user = await findUserByUsername(username)
  if (!user) throw new Error(`User ${username} not found`)
  const role = await findRole(user.roleId)
  if (!role) throw new Error(`Role ${user.roleId} not found`)
  return { user: toPublicUser(user), roleId: user.roleId, roleName: role.name, permissions: role.permissions }
}

it('loads item and asset detail data from actual local records', async () => {
  console.log('=== IAMS DETAIL PAGE DATA ACCEPTANCE START ===')
  const store = await ctxFor('store.hws')
  const employee = await ctxFor('employee.hws')
  check('item catalogue is visible to the employee', can(employee, 'items.view'))
  check('asset register is restricted from the employee', !can(employee, 'assets.view'))

  const serialItem = await findItemDetail('it_06')
  check('item header opens the correct catalogue item',
    serialItem?.itemCode === 'ITE-0002' && serialItem?.name.includes('Laptop'),
    `${serialItem?.itemCode} ${serialItem?.name}`)
  const stock = await itemStockBalances(store, 'it_06')
  check('item stock balances loaded', stock.length > 0, `rows=${stock.length}`)
  const grvs = await itemGrvHistory(store, 'it_06')
  check('GRV receiving history loaded', grvs.length > 0, `rows=${grvs.length}`)
  const givs = await itemGivHistory(store, 'it_06')
  check('GIV issuance history loaded', givs.length > 0, `rows=${givs.length}`)
  const itemAssets = await itemFixedAssets(store, 'it_06')
  check('related registered fixed assets loaded', itemAssets.length > 0, `assets=${itemAssets.length}`)
  const departments = await itemDepartmentUsage('it_06')
  check('department usage loaded from requisitions/custody', departments.length > 0, `rows=${departments.length}`)

  const returnItem = await findItemDetail('it_e3538ee8a5')
  check('return-bearing item found', Boolean(returnItem), returnItem?.itemCode)
  const returns = await itemReturnHistory(store, 'it_e3538ee8a5')
  check('return history loaded', returns.length > 0, `rows=${returns.length}`)
  const adjustments = await itemAdjustmentHistory(store, 'it_e3538ee8a5')
  check('stock adjustment history loaded', adjustments.length > 0, `rows=${adjustments.length}`)
  const movements = await itemMovementHistory(store, 'it_e3538ee8a5')
  check('stock movement ledger loaded', movements.length > 0, `rows=${movements.length}`)

  const serials = await assetSerialRecords('ast_002')
  check('asset serial record matches AST-2026-00002', serials.some((row) => row.serialNumber === 'SN-DELL-1002'),
    `rows=${serials.length}`)
  const transferHistory = await assetTransferHistory('ast_001')
  check('transfer history loaded from an actual transfer asset', transferHistory.length > 0,
    `rows=${transferHistory.length}`)
  const maintenance = await assetMaintenanceHistory('ast_007')
  check('maintenance history loaded', maintenance.length > 0, `rows=${maintenance.length}`)
  const disposals = await assetDisposalHistory('ast_011')
  check('disposal history loaded', disposals.length > 0, `rows=${disposals.length}`)
  const losses = await assetLossHistory('ast_008')
  check('loss history loaded', losses.length > 0, `rows=${losses.length}`)
  const audits = await assetAuditTrail('ast_eaaa8c0579')
  check('asset audit trail loaded', audits.length > 0, `rows=${audits.length}`)
  const givDocs = await assetGivDocuments('ast_004')
  check('asset GIV documents loaded where linked', Array.isArray(givDocs), `rows=${givDocs.length}`)
  const financeDocs = await assetFinanceDocuments('ast_eaaa8c0579')
  check('asset finance documents loaded', financeDocs.length > 0, `rows=${financeDocs.length}`)

  const itemEvents = await itemTimeline(store, 'it_e3538ee8a5')
  check('item timeline loaded', itemEvents.length > 0, `events=${itemEvents.length}`)
  check('item timeline is chronological',
    itemEvents.every((entry, index) => index === 0 || Date.parse(itemEvents[index - 1].occurredAt) <= Date.parse(entry.occurredAt)))
  check('item timeline has no duplicate entry ids',
    new Set(itemEvents.map((entry) => entry.id)).size === itemEvents.length)
  const itemCategories = new Set(itemEvents.map((entry) => entry.category))
  check('item timeline covers receipt, issue, return and adjustment',
    ['Receipt', 'Issue', 'Return', 'Adjustment'].every((category) => itemCategories.has(category)),
    [...itemCategories].join(', '))

  const assetEvents = await assetTimeline('ast_eaaa8c0579')
  check('asset timeline loaded', assetEvents.length > 0, `events=${assetEvents.length}`)
  check('asset timeline is chronological',
    assetEvents.every((entry, index) => index === 0 || Date.parse(assetEvents[index - 1].occurredAt) <= Date.parse(entry.occurredAt)))
  check('asset timeline has no duplicate entry ids',
    new Set(assetEvents.map((entry) => entry.id)).size === assetEvents.length)

  console.log(`=== IAMS DETAIL PAGE DATA ACCEPTANCE END: ${passCount} passed ===`)
}, 120000)
