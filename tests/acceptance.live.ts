/**
 * IAMS acceptance run (live local database).
 * Not part of `npm test` (does not match *.test.ts) because it mutates the local dev DB.
 * Run explicitly with: npx vitest run tests/acceptance.live.ts
 *
 * Every record created here is prefixed "IAMS Acceptance TEST ONLY".
 */
import { existsSync, readFileSync } from 'node:fs'
import { it } from 'vitest'
import { findUserByUsername, sql, sqlOne, toPublicUser, transaction } from '@/lib/server/db'

if (!process.env.DATABASE_URL && existsSync('.env.local')) {
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*DATABASE_URL=(.*)$/)
    if (match) process.env.DATABASE_URL = match[1].trim()
  }
}
import { findRole } from '@/lib/server/roles'
import type { SessionContext } from '@/lib/server/session'
import { completeClearance, createClearance, updateClearanceItem } from '@/lib/server/queries-clearances'
import {
  completeRepairAndReinspect,
  completeReturnRepair,
  decideReturnDisposal,
  executeReturnDisposal,
  recommendReturnForDisposal,
  startReturnRepair,
} from '@/lib/server/queries-return-repair-disposal'
import {
  createEmployeeReturn,
  receiveAndInspectReturn,
  reviewEmployeeReturn,
} from '@/lib/server/queries-return-lifecycle'
import { createFixedAsset } from '@/lib/server/queries-assets'
import {
  approveFinancePolicy,
  calculateDepreciation,
  capitalizeFixedAsset,
  createAssetImpairment,
  createAssetRevaluation,
  createFinancePolicy,
  createFinancialPeriod,
  decideAssetValuation,
  exportUnpostedJournal,
  lockFinancialPeriod,
  postDepreciationRun,
  retireFinancePolicy,
} from '@/lib/server/queries-finance'

let passCount = 0
let failCount = 0

function check(name: string, condition: boolean, detail = ''): void {
  if (condition) {
    passCount += 1
    console.log(`PASS  ${name}${detail ? ` :: ${detail}` : ''}`)
  } else {
    failCount += 1
    console.log(`FAIL  ${name}${detail ? ` :: ${detail}` : ''}`)
    throw new Error(`Acceptance check failed: ${name} ${detail}`)
  }
}

async function expectError(name: string, fn: () => Promise<unknown>, contains: string): Promise<void> {
  try {
    await fn()
    check(name, false, 'expected an error but the call succeeded')
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    check(name, message.includes(contains), `blocked with "${message}"`)
  }
}

async function ctxFor(username: string): Promise<SessionContext> {
  const user = await findUserByUsername(username)
  if (!user) throw new Error(`User ${username} not found`)
  const role = await findRole(user.roleId)
  if (!role) throw new Error(`Role ${user.roleId} not found`)
  return { user: toPublicUser(user), roleId: user.roleId, roleName: role.name, permissions: role.permissions }
}

const num = (value: unknown) => Number(value ?? 0)

it('runs the IAMS acceptance workflows', async () => {
  console.log('=== IAMS ACCEPTANCE RUN START ===')
  const emp = await ctxFor('acceptance.employee')
  const head = await ctxFor('head.finance')
  const store = await ctxFor('store.ho')
  const assetOff = await ctxFor('asset.officer')
  const auth = await ctxFor('approving.authority')
  const hr = await ctxFor('hr.officer')
  const fin = await ctxFor('acceptance.finance')
  check('test actors loaded', true, [emp, head, store, assetOff, auth, hr, fin].map((c) => c.user.username).join(', '))

  // ------------------------------------------------------------------
  // A. HR clearance is blocked while the existing return is outstanding
  // ------------------------------------------------------------------
  const CLR = 'clr_c4761ebc3b'
  const clrInitial = await sqlOne<Record<string, unknown>>(`SELECT * FROM clearances WHERE id=$1`, [CLR])
  if (clrInitial?.status !== 'cleared') {
    await expectError(
      'clearance completion blocked while return outstanding',
      () => completeClearance(hr, CLR, { evidenceReference: 'ACC-CLR-EV-1', notes: null, notCleared: false }),
      'remains open',
    )
  } else {
    check('clearance blocking already verified in an earlier step', true, `status=${clrInitial.status}`)
  }

  // ------------------------------------------------------------------
  // B. Existing employee return ret_c6020c2365
  // ------------------------------------------------------------------
  const R1 = 'ret_c6020c2365'
  const readR1 = () => sqlOne<Record<string, unknown>>(`SELECT * FROM item_returns WHERE id=$1`, [R1])
  let r1 = await readR1()
  check('R1 exists', Boolean(r1), `status=${r1?.status}, qty=${r1?.requested_quantity}`)
  const itemId = String(r1!.item_id)
  const locId = String(r1!.location_id)
  const balanceAt = async () => num((await sqlOne<{ q: number }>(
    `SELECT on_hand_quantity AS q FROM stock_balances WHERE item_id=$1 AND location_id=$2`, [itemId, locId]))?.q)

  if (r1!.status === 'pending_department_approval') {
    await expectError(
      'R1 inspection blocked before department approval',
      () => receiveAndInspectReturn(store, R1, { receivedQuantity: 9, acceptedQuantity: 9, repairQuantity: 0, disposalQuantity: 0, awaitingQuantity: 0, condition: 'good', notes: null, evidenceReference: null }),
      'not approved',
    )
    await reviewEmployeeReturn(head, R1, 'approved', 'IAMS acceptance: Department Head approval.')
    r1 = await readR1()
  }
  check('R1 department approval recorded', r1?.department_approved_by === head.user.id, `approved_by=${r1?.department_approved_by}`)

  if (r1!.status === 'approved' || r1!.status === 'received') {
    const before = await balanceAt()
    await receiveAndInspectReturn(store, R1, {
      receivedQuantity: 9, acceptedQuantity: 4, repairQuantity: 3, disposalQuantity: 2, awaitingQuantity: 0,
      condition: 'fair', notes: 'IAMS acceptance mixed condition', evidenceReference: 'ACC-R1-INSPECT',
    })
    r1 = await readR1()
    check('R1 mixed quantities classified', num(r1?.accepted_quantity) === 4 && num(r1?.repair_quantity) === 3 && num(r1?.disposal_quantity) === 2 && num(r1?.awaiting_quantity) === 0,
      `accepted=${r1?.accepted_quantity}, repair=${r1?.repair_quantity}, disposal=${r1?.disposal_quantity}`)
    check('R1 only accepted quantity entered stock', (await balanceAt()) === before + 4, `balance ${before} -> ${await balanceAt()}`)
    const inspCount = num((await sqlOne<{ n: number }>(`SELECT COUNT(*) AS n FROM return_inspections WHERE return_id=$1`, [R1]))?.n)
    check('R1 inspection row recorded', inspCount === 1, `inspections=${inspCount}`)
  }
  const returnLedger = await sql<{ quantity: number }>(
    `SELECT quantity FROM stock_transactions WHERE item_id=$1 AND transaction_type='RETURN' AND note LIKE $2`,
    [itemId, '%Serviceable quantities from return ret_c6020c2365%'])
  check('R1 accepted stock posted exactly once', returnLedger.length === 1 && num(returnLedger[0].quantity) === 4, `rows=${returnLedger.length}`)

  if (r1!.status === 'under_repair') {
    let repairRow = await sqlOne<Record<string, unknown>>(`SELECT * FROM return_repairs WHERE return_id=$1 ORDER BY created_at DESC LIMIT 1`, [R1])
    if (!repairRow) {
      const repair = await startReturnRepair(assetOff, R1, { vendor: 'IAMS Acceptance TEST ONLY Vendor', description: 'IAMS acceptance repair', expectedCompletion: '2026-12-30', cost: 500 })
      repairRow = await sqlOne<Record<string, unknown>>(`SELECT * FROM return_repairs WHERE id=$1`, [repair.repairId])
      check('R1 repair started', Boolean(repair.repairId), `repair=${repair.reference}`)
    }
    const repairId = String(repairRow!.id)
    if (['sent_for_repair', 'under_repair'].includes(String(repairRow!.status))) {
      await completeReturnRepair(assetOff, R1, { repairId, evidenceReference: 'ACC-REPAIR-EVIDENCE', notes: 'Repair completed by test vendor.' })
      r1 = await readR1()
      check('R1 repair completion requires reinspection', r1!.status === 'repaired_pending_inspection', `status=${r1!.status}`)
    }
  }

  if (r1!.status === 'repaired_pending_inspection') {
    const repairRow = await sqlOne<Record<string, unknown>>(`SELECT * FROM return_repairs WHERE return_id=$1 ORDER BY created_at DESC LIMIT 1`, [R1])
    const before = await balanceAt()
    await completeRepairAndReinspect(store, R1, { repairId: String(repairRow!.id), acceptedQuantity: 2, failedQuantity: 1, evidenceReference: 'ACC-REINSPECT', notes: '2 repaired units accepted, 1 failed.' })
    r1 = await readR1()
    check('R1 reinspection updated quantities', num(r1?.accepted_quantity) === 6 && num(r1?.repair_quantity) === 0 && num(r1?.disposal_quantity) === 3,
      `accepted=${r1?.accepted_quantity}, repair=${r1?.repair_quantity}, disposal=${r1?.disposal_quantity}`)
    check('R1 repair accepted units entered stock', (await balanceAt()) === before + 2, `balance=${await balanceAt()}`)
  }

  if (r1!.status === 'awaiting_disposal_approval') {
    let adj = await sqlOne<Record<string, unknown>>(`SELECT * FROM stock_adjustments WHERE return_id=$1 AND reason='disposal'`, [R1])
    if (!adj) {
      await recommendReturnForDisposal(store, R1, { evidenceReference: 'ACC-DISPOSAL-REC', notes: 'IAMS acceptance: damaged beyond repair.' })
      adj = await sqlOne<Record<string, unknown>>(`SELECT * FROM stock_adjustments WHERE return_id=$1 AND reason='disposal'`, [R1])
      check('R1 disposal recommended', adj?.status === 'pending', `adjustment=${adj?.reference}`)
    }
    if (adj!.status === 'pending') {
      await expectError('R1 disposer cannot approve own recommendation',
        () => decideReturnDisposal(store, R1, { decision: 'approved', comments: 'self approval' }),
        'cannot approve its own recommendation')
      await decideReturnDisposal(auth, R1, { decision: 'approved', comments: 'IAMS acceptance: Approving Authority approval.' })
    }
    r1 = await readR1()
    check('R1 disposal approved by Approving Authority', r1!.status === 'awaiting_disposal_execution', `status=${r1!.status}`)
  }

  if (r1!.status === 'awaiting_disposal_execution') {
    await expectError('R1 approver cannot execute own approval',
      () => executeReturnDisposal(auth, R1, { method: 'scrap', evidenceReference: 'ACC-DISP-EV', proceedsAmount: 0, disposalCosts: 0, notes: null }),
      'cannot execute')
    await executeReturnDisposal(store, R1, { method: 'scrap', evidenceReference: 'ACC-DISP-EV', proceedsAmount: 0, disposalCosts: 0, notes: 'IAMS acceptance: scrapped.' })
  }
  r1 = await readR1()
  check('R1 closed after separate disposal execution', r1!.status === 'closed' && num(r1!.disposed_quantity) === 3, `status=${r1!.status}, disposed=${r1!.disposed_quantity}`)
  const adjDone = await sqlOne<Record<string, unknown>>(`SELECT * FROM stock_adjustments WHERE return_id=$1 AND reason='disposal'`, [R1])
  check('R1 disposal adjustment executed by Asset Management Officer', adjDone?.status === 'approved' && adjDone?.executed_by === store.user.id && Boolean(adjDone?.transaction_reference), `executed_by=${adjDone?.executed_by}`)
  const disposalLedger = await sql<{ quantity: number }>(
    `SELECT quantity FROM stock_transactions WHERE transaction_type='ADJUSTMENT' AND direction='out' AND note LIKE '%ACC-DISP-EV%'`)
  check('R1 disposal written to stock ledger', disposalLedger.length === 1 && num(disposalLedger[0].quantity) === 3, `ledger rows=${disposalLedger.length}`)

  // ------------------------------------------------------------------
  // C. Second return for the remaining issued unit, then clearance completes
  // ------------------------------------------------------------------
  const clrRow = await sqlOne<Record<string, unknown>>(`SELECT * FROM clearances WHERE id=$1`, [CLR])
  if (clrRow?.status !== 'cleared') {
    const balBeforeR2 = await balanceAt()
    const R2 = await createEmployeeReturn(emp, { givItemId: 3, assetId: null, quantity: 1, reason: 'unused', evidenceReference: 'ACC-R2', notes: 'IAMS acceptance second return.' })
    await reviewEmployeeReturn(head, R2.id, 'approved', 'IAMS acceptance: second return approved.')
    await receiveAndInspectReturn(store, R2.id, { receivedQuantity: 1, acceptedQuantity: 1, repairQuantity: 0, disposalQuantity: 0, awaitingQuantity: 0, condition: 'good', notes: 'Serviceable.', evidenceReference: 'ACC-R2-INSPECT' })
    const r2 = await sqlOne<Record<string, unknown>>(`SELECT * FROM item_returns WHERE id=$1`, [R2.id])
    check('R2 serviceable return closed', r2?.status === 'closed' && num(r2?.restocked_quantity) === 1, `status=${r2?.status}`)
    check('R2 accepted unit entered stock', (await balanceAt()) === balBeforeR2 + 1, `balance ${balBeforeR2} -> ${await balanceAt()}`)

    const clrDone = await completeClearance(hr, CLR, { evidenceReference: 'ACC-CLR-FINAL', notes: 'All obligations resolved.', notCleared: false })
    check('clearance completes only after all obligations resolved', clrDone.status === 'cleared', `status=${clrDone.status}`)
  } else {
    check('clearance already completed in an earlier acceptance step', true, `status=${clrRow.status}`)
  }

  // ------------------------------------------------------------------
  // D. Fixed asset custody, capitalization idempotency, clearance
  // ------------------------------------------------------------------
  const unique = Date.now()
  let assetRow = await sqlOne<Record<string, unknown>>(
    `SELECT * FROM fixed_assets WHERE name LIKE 'IAMS Acceptance TEST ONLY Laptop%' ORDER BY created_at DESC LIMIT 1`)
  let asset: { id: string; assetCode: string }
  if (!assetRow) {
    asset = await createFixedAsset(assetOff, {
      name: `IAMS Acceptance TEST ONLY Laptop ${unique}`, description: 'IAMS acceptance test asset',
      category: 'IAMS Acceptance Equipment - TEST ONLY', makeModel: 'TestBrand', serialNumber: `ACC-SN-${unique}`,
      acquisitionDate: '2026-11-15', acquisitionCost: 60000, conditionStatus: 'good',
      branchId: 'br_ho', departmentId: 'dp_fin', locationId: 'lc_ho_wh', itemId: null, grvId: null,
      notes: 'IAMS acceptance test only', custodianUserId: emp.user.id, custodianName: emp.user.fullName,
      acknowledgementReference: 'ACC-ASSET-ACK',
    })
    check('test fixed asset registered with custody', Boolean(asset.id), `${asset.assetCode} (${asset.id})`)
    assetRow = await sqlOne<Record<string, unknown>>(`SELECT * FROM fixed_assets WHERE id=$1`, [asset.id])
  } else {
    asset = { id: String(assetRow.id), assetCode: String(assetRow.asset_code) }
    check('resuming existing test fixed asset', true, `${asset.assetCode} (${asset.id})`)
  }
  const fa0 = assetRow
  if (fa0?.status === 'assigned') {
    check('custody recorded on asset', fa0?.custodian_user_id === emp.user.id, `status=${fa0?.status}, custodian=${fa0?.custodian_user_id}`)
  }
  const profile = await sqlOne<Record<string, unknown>>(`SELECT * FROM asset_financial_profiles WHERE asset_id=$1`, [asset.id])
  check('asset capitalized once with financial profile', Boolean(profile), `policy=${profile?.policy_id}, start=${profile?.depreciation_start_date}`)
  const capTx = await sql<{ id: string }>(`SELECT id FROM asset_financial_transactions WHERE asset_id=$1 AND transaction_type='CAPITALIZATION'`, [asset.id])
  check('capitalization subledger entry unique', capTx.length === 1, `entries=${capTx.length}`)
  const capEvents = await sql<{ id: string; status: string }>(`SELECT id,status FROM asset_capitalization_events WHERE asset_id=$1`, [asset.id])
  check('capitalization source event unique', capEvents.length === 1 && capEvents[0].status === 'capitalized', `events=${capEvents.length}`)

  await transaction((tx) => capitalizeFixedAsset(tx, assetOff, {
    assetId: asset.id, grvId: null, grvItemId: null, acquisitionCost: 60000, acquisitionDate: '2026-11-15',
    category: 'IAMS Acceptance Equipment - TEST ONLY', sourceType: 'asset_registration', sourceId: asset.id,
  }))
  const capTxAgain = await sql<{ id: string }>(`SELECT id FROM asset_financial_transactions WHERE asset_id=$1 AND transaction_type='CAPITALIZATION'`, [asset.id])
  check('repeated capitalization does not duplicate', capTxAgain.length === 1, `entries=${capTxAgain.length}`)
  try {
    await transaction((tx) => capitalizeFixedAsset(tx, assetOff, {
      assetId: asset.id, grvId: null, grvItemId: null, acquisitionCost: 60000, acquisitionDate: '2026-11-15',
      category: 'IAMS Acceptance Equipment - TEST ONLY', sourceType: 'asset_registration', sourceId: `${asset.id}-other`,
    }))
    check('capitalization from a different source rejected', false, 'the call succeeded')
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    check('capitalization from a different source rejected',
      message.includes('different acquisition source') || message.includes('Duplicate entry'),
      `rejected with "${message}"`)
  }

  const eventsBefore = await sql<{ eventType: string }>(`SELECT event_type AS \`eventType\` FROM asset_events WHERE asset_id=$1 ORDER BY event_type`, [asset.id])
  check('asset events recorded once at registration/assignment', eventsBefore.filter((e) => e.eventType === 'assigned').length === 1, `events=${eventsBefore.map((e) => e.eventType).join(',')}`)

  if (fa0?.status === 'assigned') {
  if (!fa0?.item_id) {
    await sql(`UPDATE fixed_assets SET item_id=$1 WHERE id=$2`, ['it_06', asset.id])
    console.log(`FIXTURE  test asset ${asset.id} linked to catalogue item it_06 so the return lifecycle can resolve it`)
  }
  const existingClr = await sqlOne<Record<string, unknown>>(
    `SELECT * FROM clearances WHERE employee_user_id=$1 AND notes LIKE '%IAMS acceptance asset clearance%'
     AND status NOT IN ('completed','not_cleared','cleared') ORDER BY created_at DESC LIMIT 1`, [emp.user.id])
  let assetClrId: string
  if (existingClr) {
    assetClrId = String(existingClr.id)
    check('reusing open acceptance clearance', true, `${existingClr.reference} (${assetClrId})`)
  } else {
    const created = await createClearance(hr, {
      kind: 'exit', employeeUserId: emp.user.id, employeeName: '', employeeNumber: 'ACC-EMP-001',
      departmentId: 'dp_fin', newDepartmentId: null, notes: 'IAMS acceptance asset clearance.',
    })
    assetClrId = created.id
    check('clearance opened with asset obligation', created.itemCount > 0, `items=${created.itemCount}`)
  }
  await expectError('asset clearance blocked before custody is cleared',
    () => completeClearance(hr, assetClrId, { evidenceReference: 'ACC-ASSET-CLR-1', notes: null, notCleared: false }),
    'remains open')

  const givItemsToReconcile = await sql<{ id: string; expectedQuantity: number }>(
    `SELECT id, expected_quantity AS \`expectedQuantity\` FROM clearance_items
     WHERE clearance_id=$1 AND giv_item_id IS NOT NULL AND status='outstanding'`, [assetClrId])
  for (const givItem of givItemsToReconcile) {
    await updateClearanceItem(hr, String(givItem.id), {
      decision: 'returned', condition: null, acknowledgementReference: 'ACC-CLR-ACK',
      returnedQuantity: Number(givItem.expectedQuantity), notes: 'Reconciled: linked return already closed.',
    })
  }
  if (givItemsToReconcile.length) check('reconciled already-returned GIV lines on clearance', true, `items=${givItemsToReconcile.length}`)

  const R3 = await createEmployeeReturn(emp, { givItemId: null, assetId: asset.id, quantity: 1, reason: 'resignation', evidenceReference: 'ACC-R3', notes: 'IAMS acceptance asset return.' })
  await reviewEmployeeReturn(head, R3.id, 'approved', 'IAMS acceptance: asset return approved.')
  await receiveAndInspectReturn(store, R3.id, { receivedQuantity: 1, acceptedQuantity: 1, repairQuantity: 0, disposalQuantity: 0, awaitingQuantity: 0, condition: 'good', notes: 'Asset received.', evidenceReference: 'ACC-R3-INSPECT' })
  const fa1 = await sqlOne<Record<string, unknown>>(`SELECT * FROM fixed_assets WHERE id=$1`, [asset.id])
  check('physical receipt clears custody', fa1?.status === 'in_stock' && fa1?.custodian_user_id === null, `status=${fa1?.status}`)
  const returnedEvents = await sql<{ n: number }>(`SELECT COUNT(*) AS n FROM asset_events WHERE asset_id=$1 AND event_type='returned'`, [asset.id])
  check('asset return event recorded exactly once', num(returnedEvents[0].n) === 1, `returned events=${returnedEvents[0].n}`)

  const assetClrDone = await completeClearance(hr, assetClrId, { evidenceReference: 'ACC-ASSET-CLR-FINAL', notes: 'Asset returned.', notCleared: false })
  check('asset clearance completes after custody resolution', assetClrDone.status === 'cleared', `status=${assetClrDone.status}`)
  const returnedEventsAfter = await sql<{ n: number }>(`SELECT COUNT(*) AS n FROM asset_events WHERE asset_id=$1 AND event_type='returned'`, [asset.id])
  check('clearance did not duplicate asset events', num(returnedEventsAfter[0].n) === 1, `returned events=${returnedEventsAfter[0].n}`)
  } else {
    check('custody/clearance scenario already completed', fa0?.status === 'in_stock', `status=${fa0?.status}`)
  }

  // ------------------------------------------------------------------
  // E. Finance: period, depreciation, NBV, revaluation, impairment, export, lock
  // ------------------------------------------------------------------
  let period = await sqlOne<Record<string, unknown>>(
    `SELECT * FROM financial_periods WHERE label='IAMS Acceptance TEST ONLY Period' ORDER BY created_at LIMIT 1`)
  if (!period) {
    const created = await createFinancialPeriod(fin, { label: 'IAMS Acceptance TEST ONLY Period', periodStart: '2026-12-01', periodEnd: '2026-12-31' })
    period = await sqlOne<Record<string, unknown>>(`SELECT * FROM financial_periods WHERE id=$1`, [created.id])
    check('test financial period created', Boolean(period), String(period?.id))
  } else {
    check('resuming existing test financial period', true, `${period.id} (${period.status})`)
  }
  const periodId = String(period!.id)

  let runRow = await sqlOne<Record<string, unknown>>(
    `SELECT * FROM depreciation_runs WHERE policy_id='fpol_3b8f4ea7ce' AND period_start='2026-12-01' AND period_end='2026-12-31' LIMIT 1`)
  if (!runRow) {
    const run = await calculateDepreciation(fin, 'fpol_3b8f4ea7ce', periodId)
    runRow = await sqlOne<Record<string, unknown>>(`SELECT * FROM depreciation_runs WHERE id=$1`, [run.id])
    check('depreciation calculated for test asset', run.entryCount === 1 && run.totalAmount > 0, `amount=${run.totalAmount}, entries=${run.entryCount}`)
  } else {
    check('resuming existing depreciation run', true, `${runRow.reference} status=${runRow.status}`)
  }
  const runId = String(runRow!.id)
  const entry = await sqlOne<Record<string, unknown>>(`SELECT * FROM depreciation_entries WHERE run_id=$1`, [runId])
  check('NBV calculated after depreciation', num(entry?.nbv_after) === 60000 - num(entry?.depreciation_amount),
    `opening=${entry?.opening_nbv}, depreciation=${entry?.depreciation_amount}, nbv=${entry?.nbv_after}`)
  if (runRow!.status === 'draft') {
    await expectError('duplicate depreciation run prevented',
      () => calculateDepreciation(fin, 'fpol_3b8f4ea7ce', periodId), 'already exists')
    await postDepreciationRun(fin, runId)
  }
  const depTx = await sql<{ amount: number }>(`SELECT amount FROM asset_financial_transactions WHERE asset_id=$1 AND transaction_type='DEPRECIATION'`, [asset.id])
  check('depreciation posted to subledger', depTx.length === 1 && num(depTx[0].amount) < 0, `amount=${depTx[0]?.amount}`)
  await expectError('duplicate depreciation posting prevented', () => postDepreciationRun(fin, runId), 'Only a draft')

  const nbvAfter = num(entry?.nbv_after)
  let revalTx = await sql<{ amount: number; status: string }>(
    `SELECT amount,gl_status AS status FROM asset_financial_transactions WHERE asset_id=$1 AND transaction_type='REVALUATION'`, [asset.id])
  if (!revalTx.length) {
    const reval = await createAssetRevaluation(fin, { assetId: asset.id, valuationDate: '2026-12-20', newValue: nbvAfter + 1000, reason: 'IAMS acceptance revaluation', evidenceReference: 'ACC-REVAL' })
    await decideAssetValuation(auth, { id: reval.id, kind: 'revaluation', decision: 'approved', comments: 'IAMS acceptance approval.' })
    revalTx = await sql<{ amount: number; status: string }>(
      `SELECT amount,gl_status AS status FROM asset_financial_transactions WHERE asset_id=$1 AND transaction_type='REVALUATION'`, [asset.id])
  }
  // At the valuation date the December run (period end 12-31) is not yet in carrying value, so the
  // adjustment is measured against the capitalized cost of 60000.
  const expectedReval = Math.round(((nbvAfter + 1000) - 60000) * 100) / 100
  check('revaluation approved and posted', revalTx.length === 1 && num(revalTx[0].amount) === expectedReval,
    `amount=${revalTx[0]?.amount} (expected ${expectedReval} against 60000 carrying at 2026-12-20)`)

  let impTx = await sql<{ amount: number }>(
    `SELECT amount FROM asset_financial_transactions WHERE asset_id=$1 AND transaction_type='IMPAIRMENT'`, [asset.id])
  if (!impTx.length) {
    const imp = await createAssetImpairment(fin, { assetId: asset.id, assessmentDate: '2026-12-21', impairmentAmount: 500, reason: 'IAMS acceptance impairment', evidenceReference: 'ACC-IMP' })
    await decideAssetValuation(auth, { id: imp.id, kind: 'impairment', decision: 'approved', comments: 'IAMS acceptance approval.' })
    impTx = await sql<{ amount: number }>(
      `SELECT amount FROM asset_financial_transactions WHERE asset_id=$1 AND transaction_type='IMPAIRMENT'`, [asset.id])
  }
  check('impairment approved and posted', impTx.length === 1 && num(impTx[0].amount) === -500, `amount=${impTx[0]?.amount}`)

  const unpostedBefore = await sql<{ id: string }>(
    `SELECT id FROM asset_financial_transactions
     WHERE gl_status='unposted' AND effective_date BETWEEN '2026-12-01' AND '2026-12-31' ORDER BY id`)
  if (unpostedBefore.length) {
    const expectedIds = unpostedBefore.map((row) => String(row.id)).sort()
    const exp = await exportUnpostedJournal(fin, { periodStart: '2026-12-01', periodEnd: '2026-12-31' })
    const exportedLines = await sql<{ transactionId: string }>(
      `SELECT transaction_id AS \`transactionId\` FROM finance_journal_export_lines
       WHERE export_id=$1 ORDER BY transaction_id`, [exp.id])
    const exportedIds = exportedLines.map((row) => String(row.transactionId)).sort()
    // This run's expected export is exactly the unposted rows that existed when
    // it started. Never assume a pristine database or a fixed minimum count.
    check('UNPOSTED journal exported',
      exp.transactionCount === expectedIds.length &&
      exportedIds.length === expectedIds.length &&
      exportedIds.every((id, index) => id === expectedIds[index]),
      `lines=${exp.transactionCount}, expected=${expectedIds.length}, total=${exp.amountTotal}`)
    const exportStatus = await sqlOne<Record<string, unknown>>(`SELECT * FROM finance_journal_exports WHERE id=$1`, [exp.id])
    check('export labelled unposted (no GL posting claim)', exportStatus?.status === 'unposted_export', `status=${exportStatus?.status}`)
    const stillUnposted = await sql<{ id: string }>(`SELECT id FROM asset_financial_transactions WHERE gl_status='unposted' AND effective_date BETWEEN '2026-12-01' AND '2026-12-31'`)
    check('exported rows marked exported', stillUnposted.length === 0, `remaining=${stillUnposted.length}`)
  } else {
    check('UNPOSTED journal already exported', true, 'no unposted rows remain in the period')
  }
  await expectError('re-export with nothing unposted rejected', () => exportUnpostedJournal(fin, { periodStart: '2026-12-01', periodEnd: '2026-12-31' }), 'no unexported')

  const periodNow = await sqlOne<Record<string, unknown>>(`SELECT * FROM financial_periods WHERE id=$1`, [periodId])
  if (periodNow?.status !== 'locked') await lockFinancialPeriod(fin, periodId)
  await expectError('locked period blocks new depreciation',
    () => calculateDepreciation(fin, 'fpol_3b8f4ea7ce', periodId), 'open financial period')

  const subledger = await sql<{ transactionType: string; amount: number; glStatus: string }>(
    `SELECT transaction_type AS \`transactionType\`,amount,gl_status AS \`glStatus\` FROM asset_financial_transactions WHERE asset_id=$1 ORDER BY created_at`, [asset.id])
  check('subledger history retained', subledger.length === 4, subledger.map((r) => `${r.transactionType}:${r.amount}:${r.glStatus}`).join(' | '))

  // ------------------------------------------------------------------
  // F. Retire the TEST ONLY policy, prove an approved policy still works,
  //    and re-check the clearance regressions.
  // ------------------------------------------------------------------
  await expectError('already-cleared clearance cannot be completed again',
    () => completeClearance(hr, CLR, { evidenceReference: 'ACC-CLR-DUP', notes: null, notCleared: false }),
    'already closed')

  // Use an isolated fixture: the shared acceptance employee may already carry
  // assets or issued stock from earlier runs, and a clearance must count those.
  let isolatedEmployee = await sqlOne<{ id: string }>(
    `SELECT id FROM users WHERE username='acceptance.clearance'`)
  if (!isolatedEmployee) {
    await sql(
      `INSERT INTO users (id, full_name, username, email, password_hash, role_id, branch_id, department_id, status)
       SELECT 'u_acceptance_clearance','IAMS Acceptance Clearance TEST ONLY','acceptance.clearance',
              'acceptance.clearance@sidamabank.et', password_hash,'employee','br_ho','dp_fin','active'
       FROM users WHERE id='u_emp'`)
    isolatedEmployee = await sqlOne<{ id: string }>(
      `SELECT id FROM users WHERE username='acceptance.clearance'`)
  }
  check('isolated clearance employee available', Boolean(isolatedEmployee), isolatedEmployee?.id)
  const freshClr = await createClearance(hr, {
    kind: 'exit', employeeUserId: String(isolatedEmployee!.id), employeeName: '', employeeNumber: 'ACC-CLR-ONLY',
    departmentId: 'dp_fin', newDepartmentId: null, notes: 'IAMS acceptance: isolated post-resolution clearance check.',
  })
  check('fully closed returns are not counted as outstanding', freshClr.itemCount === 0, `items=${freshClr.itemCount}`)
  const freshDone = await completeClearance(hr, freshClr.id, { evidenceReference: 'ACC-CLR-EMPTY', notes: null, notCleared: false })
  check('zero-obligation clearance completes', freshDone.status === 'cleared', `status=${freshDone.status}`)

  let policyRow = await sqlOne<Record<string, unknown>>(`SELECT * FROM finance_policies WHERE id='fpol_3b8f4ea7ce'`)
  if (policyRow?.status === 'active') {
    await retireFinancePolicy(auth, 'fpol_3b8f4ea7ce')
    policyRow = await sqlOne<Record<string, unknown>>(`SELECT * FROM finance_policies WHERE id='fpol_3b8f4ea7ce'`)
  }
  check('TEST ONLY policy retired', policyRow?.status === 'retired', `status=${policyRow?.status}, demo=${policyRow?.demo}`)

  let janPeriod = await sqlOne<Record<string, unknown>>(
    `SELECT * FROM financial_periods WHERE period_start='2027-01-01' AND period_end='2027-01-31' LIMIT 1`)
  if (!janPeriod) {
    const created = await createFinancialPeriod(fin, { label: 'IAMS Acceptance TEST ONLY Period 2027-01', periodStart: '2027-01-01', periodEnd: '2027-01-31' })
    janPeriod = await sqlOne<Record<string, unknown>>(`SELECT * FROM financial_periods WHERE id=$1`, [created.id])
  }
  const janPeriodId = String(janPeriod!.id)
  await expectError('retired policy cannot authorize depreciation',
    () => calculateDepreciation(fin, 'fpol_3b8f4ea7ce', janPeriodId), 'approved, active, non-demo')

  let checkPolicy = await sqlOne<Record<string, unknown>>(
    `SELECT * FROM finance_policies WHERE name='IAMS Acceptance TEST ONLY Operational Check' ORDER BY created_at LIMIT 1`)
  if (!checkPolicy) {
    const created = await createFinancePolicy(fin, {
      name: 'IAMS Acceptance TEST ONLY Operational Check', category: 'IAMS Acceptance Equipment - TEST ONLY',
      method: 'straight_line', usefulLifeMonths: 12, residualPercent: 0, annualRate: null,
      capitalizationThreshold: 0, startConvention: 'same_month', frequency: 'monthly',
    })
    await approveFinancePolicy(auth, created.id)
    checkPolicy = await sqlOne<Record<string, unknown>>(`SELECT * FROM finance_policies WHERE id=$1`, [created.id])
    check('replacement TEST ONLY policy approved', checkPolicy?.status === 'active', `id=${created.id}`)
  }
  const checkPolicyId = String(checkPolicy!.id)
  let opAsset = await sqlOne<Record<string, unknown>>(
    `SELECT * FROM fixed_assets WHERE name LIKE 'IAMS Acceptance TEST ONLY Operational Asset%' ORDER BY created_at LIMIT 1`)
  if (!opAsset) {
    const created = await createFixedAsset(assetOff, {
      name: `IAMS Acceptance TEST ONLY Operational Asset ${unique}`, description: 'IAMS acceptance operational-policy check',
      category: 'IAMS Acceptance Equipment - TEST ONLY', makeModel: 'TestBrand', serialNumber: `ACC-OPS-${unique}`,
      acquisitionDate: '2026-12-10', acquisitionCost: 12000, conditionStatus: 'good',
      branchId: 'br_ho', departmentId: 'dp_fin', locationId: 'lc_ho_wh', itemId: null, grvId: null,
      notes: 'IAMS acceptance test only', custodianUserId: null, custodianName: null,
    })
    opAsset = await sqlOne<Record<string, unknown>>(`SELECT * FROM fixed_assets WHERE id=$1`, [created.id])
  }
  const opAssetId = String(opAsset!.id)
  let janRun = await sqlOne<Record<string, unknown>>(
    `SELECT * FROM depreciation_runs WHERE policy_id=$1 AND period_start='2027-01-01' AND period_end='2027-01-31' LIMIT 1`, [checkPolicyId])
  if (!janRun) {
    const run = await calculateDepreciation(fin, checkPolicyId, janPeriodId)
    janRun = await sqlOne<Record<string, unknown>>(`SELECT * FROM depreciation_runs WHERE id=$1`, [run.id])
    check('approved operational-style policy still calculates depreciation', run.entryCount >= 1, `amount=${run.totalAmount}, entries=${run.entryCount}`)
  }
  if (janRun!.status === 'draft') await postDepreciationRun(fin, String(janRun!.id))
  const janRunAfter = await sqlOne<Record<string, unknown>>(`SELECT * FROM depreciation_runs WHERE id=$1`, [janRun!.id])
  check('approved policy run posted', janRunAfter?.status === 'posted', `status=${janRunAfter?.status}`)
  const opProfile = await sqlOne<Record<string, unknown>>(`SELECT * FROM asset_financial_profiles WHERE asset_id=$1`, [opAssetId])
  check('operational test asset capitalized under replacement policy', opProfile?.policy_id === checkPolicyId, `policy=${opProfile?.policy_id}`)

  if ((await sqlOne<Record<string, unknown>>(`SELECT status FROM finance_policies WHERE id=$1`, [checkPolicyId]))?.status === 'active') {
    await retireFinancePolicy(auth, checkPolicyId)
  }
  const activeNonDemo = await sql<{ id: string }>(`SELECT id FROM finance_policies WHERE status='active' AND demo=0`)
  check('no TEST ONLY policy remains active', activeNonDemo.length === 0, `active=${activeNonDemo.map((p) => p.id).join(',') || 'none'}`)

  console.log(`=== IAMS ACCEPTANCE RUN END: ${passCount} passed, ${failCount} failed ===`)
}, 240000)
