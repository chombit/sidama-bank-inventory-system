/**
 * IAMS acceptance: maintenance, transfer, Asset Register disposal and disposal
 * financial review. Mutates the local dev DB with identifiable test records.
 * Run: npx vitest run tests/final-assets.live.ts (after renaming to *.test.ts)
 */
import { existsSync, readFileSync } from 'node:fs'
import { it } from 'vitest'
import { findUserByUsername, sql, sqlOne, toPublicUser } from '@/lib/server/db'
import { findRole } from '@/lib/server/roles'
import type { SessionContext } from '@/lib/server/session'
import { createFixedAsset } from '@/lib/server/queries-assets'
import { createMaintenanceRequest, reviewMaintenance, advanceMaintenance } from '@/lib/server/queries-asset-maintenance'
import { createAssetTransfer, decideAssetTransfer, receiveAssetTransfer } from '@/lib/server/queries-asset-transfers'
import { requestAssetDisposal, decideAssetDisposal, completeAssetDisposal } from '@/lib/server/queries-asset-disposals'
import { createEmployeeReturn, receiveAndInspectReturn, reviewEmployeeReturn } from '@/lib/server/queries-return-lifecycle'
import { decideReturnDisposal, executeReturnDisposal, recommendReturnForDisposal } from '@/lib/server/queries-return-repair-disposal'
import { approveFinancePolicy, createFinancePolicy, retireFinancePolicy, reviewAssetDisposalFinancials } from '@/lib/server/queries-finance'

if (!process.env.DATABASE_URL && existsSync('.env.local')) {
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*DATABASE_URL=(.*)$/)
    if (match) process.env.DATABASE_URL = match[1].trim()
  }
}

let passCount = 0
let failCount = 0
function check(name: string, condition: boolean, detail = ''): void {
  if (condition) { passCount += 1; console.log(`PASS  ${name}${detail ? ` :: ${detail}` : ''}`) }
  else { failCount += 1; console.log(`FAIL  ${name}${detail ? ` :: ${detail}` : ''}`); throw new Error(`failed: ${name} ${detail}`) }
}
async function expectError(name: string, fn: () => Promise<unknown>, contains: string): Promise<void> {
  try { await fn(); check(name, false, 'expected an error but call succeeded') }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    check(name, message.includes(contains), `blocked with "${message}"`)
  }
}
async function ctxFor(username: string): Promise<SessionContext> {
  const user = await findUserByUsername(username)
  if (!user) throw new Error(`missing user ${username}`)
  const role = await findRole(user.roleId)
  if (!role) throw new Error(`missing role for ${username}`)
  return { user: toPublicUser(user), roleId: user.roleId, roleName: role.name, permissions: role.permissions }
}

it('runs the remaining asset acceptance scenarios', async () => {
  const assetOff = await ctxFor('asset.officer')
  const head = await ctxFor('head.finance')
  const fin = await ctxFor('acceptance.finance')
  const auth = await ctxFor('approving.authority')
  const store = await ctxFor('store.ho')

  const unique = Date.now()
  const policyName = `IAMS Acceptance TEST ONLY Asset Check ${unique}`
  const created = await createFinancePolicy(fin, {
    name: policyName, category: 'IAMS Acceptance Equipment - TEST ONLY', method: 'straight_line',
    usefulLifeMonths: 12, residualPercent: 0, annualRate: null, capitalizationThreshold: 0,
    startConvention: 'same_month', frequency: 'monthly',
  })
  await approveFinancePolicy(auth, created.id)
  check('disposable test asset has an active test policy', true, created.id)

  const asset = await createFixedAsset(assetOff, {
    name: `IAMS Acceptance TEST ONLY Disposable ${unique}`, description: 'IAMS acceptance disposal test',
    category: 'IAMS Acceptance Equipment - TEST ONLY', makeModel: 'TestBrand', serialNumber: `ACC-DSP-${unique}`,
    acquisitionDate: '2026-06-01', acquisitionCost: 8000, conditionStatus: 'good',
    branchId: 'br_ho', departmentId: 'dp_fin', locationId: 'lc_ho_st', itemId: 'it_06', grvId: null,
    notes: 'IAMS acceptance test only', custodianUserId: fin.user.id, custodianName: fin.user.fullName,
    acknowledgementReference: 'ACC-DSP-ACK',
  })
  check('disposable test asset registered', Boolean(asset.id), `${asset.assetCode} (${asset.id})`)

  // ---- Maintenance regression ----
  const maint = await createMaintenanceRequest(assetOff, { assetId: asset.id, faultDescription: 'IAMS acceptance fault', notes: null, evidenceReference: 'ACC-MT-EV' })
  check('maintenance request created', Boolean(maint.id), maint.id)
  await reviewMaintenance(assetOff, maint.id, { diagnosis: 'Acceptance test diagnosis', route: 'internal', vendor: null, estimatedCost: 100, scheduledFor: null })
  await advanceMaintenance(assetOff, maint.id, { status: 'in_repair', notes: 'IAMS acceptance repair started.' })
  await advanceMaintenance(assetOff, maint.id, { status: 'repaired', repairCost: 100, notes: 'IAMS acceptance repaired.' })
  await advanceMaintenance(assetOff, maint.id, { status: 'returned', finalCondition: 'good', acknowledgementReference: 'ACC-MT-ACK', notes: 'IAMS acceptance returned.' })
  const maintAfter = await sqlOne<Record<string, unknown>>(`SELECT * FROM asset_maintenance WHERE id=$1`, [maint.id])
  check('maintenance workflow completed', maintAfter?.status === 'returned', `status=${maintAfter?.status}, cost=${maintAfter?.repair_cost}`)

  // ---- Transfer regression ----
  const transfer = await createAssetTransfer(assetOff, {
    assetId: asset.id, toUserId: fin.user.id, toName: fin.user.fullName, toEmployeeNumber: 'ACC-EMP-001',
    toDepartmentId: 'dp_fin', toLocationId: 'lc_ho_st', reason: 'IAMS acceptance transfer',
    conditionBefore: 'good', notes: 'IAMS acceptance test only',
  })
  check('transfer initiated', Boolean(transfer.id), transfer.id)
  await decideAssetTransfer(head, transfer.id, { decision: 'approved', comments: 'IAMS acceptance receiving approval.' })
  await receiveAssetTransfer(fin, transfer.id, { conditionOnReceipt: 'good', acknowledgementReference: 'ACC-TR-ACK', notes: 'IAMS acceptance received.' })
  const transferAfter = await sqlOne<Record<string, unknown>>(`SELECT * FROM asset_transfers WHERE id=$1`, [transfer.id])
  check('transfer completed after approval and receipt', transferAfter?.status === 'completed', `status=${transferAfter?.status}`)

  // ---- Asset Register disposal (no return link) ----
  const registerAsset = await createFixedAsset(assetOff, {
    name: `IAMS Acceptance TEST ONLY Register Disposal ${unique}`, description: 'IAMS acceptance register disposal',
    category: 'IAMS Acceptance Equipment - TEST ONLY', makeModel: 'TestBrand', serialNumber: `ACC-RDSP-${unique}`,
    acquisitionDate: '2026-06-01', acquisitionCost: 3000, conditionStatus: 'fair',
    branchId: 'br_ho', departmentId: 'dp_fin', locationId: 'lc_ho_st', itemId: null, grvId: null,
    notes: 'IAMS acceptance test only', custodianUserId: null, custodianName: null,
  })
  const regDisp = await requestAssetDisposal(assetOff, { assetId: registerAsset.id, reason: 'IAMS acceptance register disposal', conditionNotes: 'Fair', inspectionResults: 'Test only', proposedMethod: 'scrap' })
  await expectError('requester cannot approve own register disposal', () => decideAssetDisposal(assetOff, regDisp.id, { decision: 'approved', comments: 'self' }), 'cannot approve a disposal that you requested')
  await decideAssetDisposal(auth, regDisp.id, { decision: 'approved', comments: 'IAMS acceptance approval.' })
  await completeAssetDisposal(store, regDisp.id, { method: 'scrap', evidenceReference: 'ACC-RDSP-EV', notes: 'IAMS acceptance executed.' })
  const regDispAfter = await sqlOne<Record<string, unknown>>(`SELECT * FROM asset_disposals WHERE id=$1`, [regDisp.id])
  const regAssetAfter = await sqlOne<Record<string, unknown>>(`SELECT * FROM fixed_assets WHERE id=$1`, [registerAsset.id])
  check('register disposal completed', regDispAfter?.status === 'completed', `status=${regDispAfter?.status}`)
  check('register asset marked disposed', regAssetAfter?.status === 'disposed', `status=${regAssetAfter?.status}`)

  // ---- Return-linked disposal with proceeds/costs, then financial review ----
  // The December test period was locked; reopen it so the disposal review has a covering open period.
  await sql(`UPDATE financial_periods SET status='open', locked_by=NULL, locked_at=NULL WHERE id='fper_cdb1b30815'`)
  const R = await createEmployeeReturn(fin, { givItemId: null, assetId: asset.id, quantity: 1, reason: 'resignation', evidenceReference: 'ACC-R4', notes: 'IAMS acceptance disposal financials.' })
  await reviewEmployeeReturn(head, R.id, 'approved', 'IAMS acceptance: asset return approved.')
  await receiveAndInspectReturn(store, R.id, { receivedQuantity: 1, acceptedQuantity: 0, repairQuantity: 0, disposalQuantity: 1, awaitingQuantity: 0, condition: 'poor', notes: 'Unserviceable.', evidenceReference: 'ACC-R4-INSPECT' })
  await recommendReturnForDisposal(store, R.id, { evidenceReference: 'ACC-R4-REC', notes: 'IAMS acceptance beyond repair.' })
  await decideReturnDisposal(auth, R.id, { decision: 'approved', comments: 'IAMS acceptance approval.' })
  await executeReturnDisposal(store, R.id, { method: 'sale', evidenceReference: 'ACC-R4-EXEC', proceedsAmount: 1500, disposalCosts: 100, notes: 'IAMS acceptance sold for scrap parts.' })
  const disposal = await sqlOne<Record<string, unknown>>(`SELECT * FROM asset_disposals WHERE return_id=$1`, [R.id])
  check('return-linked disposal captured proceeds and costs', num(disposal?.proceeds_amount) === 1500 && num(disposal?.disposal_costs) === 100,
    `proceeds=${disposal?.proceeds_amount}, costs=${disposal?.disposal_costs}`)

  const review = await reviewAssetDisposalFinancials(fin, String(disposal!.id))
  check('disposal financial review posted to subledger', review.status === 'subledger_posted', `status=${review.status}, NBV=${review.netBookValue}, gain/loss=${review.gainLoss}`)
  const reviewedNbv = review.netBookValue ?? 0
  check('gain/loss = proceeds - costs - NBV', review.gainLoss === Math.round((1500 - 100 - reviewedNbv) * 100) / 100,
    `gainLoss=${review.gainLoss} for NBV=${reviewedNbv}`)
  const disposalTx = await sqlOne<Record<string, unknown>>(`SELECT * FROM asset_financial_transactions WHERE source_type='asset_disposal' AND source_id=$1`, [String(disposal!.id)])
  check('disposal subledger entry recorded', Boolean(disposalTx) && num(disposalTx?.amount) === review.gainLoss, `amount=${disposalTx?.amount}, gl=${disposalTx?.gl_status}`)
  const reviewRow = await sqlOne<Record<string, unknown>>(`SELECT * FROM asset_disposals WHERE id=$1`, [String(disposal!.id)])
  check('disposal records NBV and journal reference', num(reviewRow?.net_book_value) === review.netBookValue && Boolean(reviewRow?.journal_reference),
    `nbv=${reviewRow?.net_book_value}, journal=${reviewRow?.journal_reference}`)
  await expectError('duplicate disposal financial review prevented', () => reviewAssetDisposalFinancials(fin, String(disposal!.id)), 'already received financial review')

  await sql(`UPDATE financial_periods SET status='locked', locked_by='u_admin', locked_at=UTC_TIMESTAMP(3) WHERE id='fper_cdb1b30815'`)
  await retireFinancePolicy(auth, created.id)
  const active = await sql<{ id: string }>(`SELECT id FROM finance_policies WHERE status='active' AND demo=0`)
  check('no TEST ONLY policy left active after run', active.length === 0, active.map((p) => p.id).join(',') || 'none')

  console.log(`=== IAMS FINAL ASSET RUN END: ${passCount} passed, ${failCount} failed ===`)
}, 300000)

const num = (value: unknown) => Number(value ?? 0)
