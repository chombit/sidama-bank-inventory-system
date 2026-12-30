/**
 * Live five-stage requisition acceptance run against the local database.
 * Not part of `npm test` because it mutates the local dev DB.
 *
 * Run with: npx vitest run --config vitest.live.config.ts tests/requisition-workflow.live.ts
 *
 * Records created here use the "IAMS Requisition TEST ONLY" marker.
 */
import { existsSync, readFileSync } from 'node:fs'
import { it, vi } from 'vitest'

if (!process.env.DATABASE_URL && existsSync('.env.local')) {
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*DATABASE_URL=(.*)$/)
    if (match) process.env.DATABASE_URL = match[1].trim()
  }
}

const auth = vi.hoisted(() => ({ ctx: null as unknown }))
vi.mock('@/lib/server/session', () => ({
  SESSION_COOKIE: 'sb_session',
  getSession: async () => auth.ctx,
  hasSessionCookie: async () => Boolean(auth.ctx),
}))
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }))
vi.mock('next/headers', () => ({
  headers: async () => ({ get: () => null }),
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
}))

import { findRole } from '@/lib/server/roles'
import { findUserByUsername, sql, sqlOne, toPublicUser } from '@/lib/server/db'
import { createFixedAsset } from '@/lib/server/queries-assets'
import type { SessionContext } from '@/lib/server/session'
import { createRequest, decideRequest, issueRequest } from '@/app/actions/requests'
import { recordAcknowledgementAction } from '@/app/actions/giv'

let passCount = 0
function check(name: string, condition: boolean, detail = ''): void {
  if (!condition) throw new Error(`Acceptance check failed: ${name} ${detail}`)
  passCount += 1
  console.log(`PASS  ${name}${detail ? ` :: ${detail}` : ''}`)
}

function form(values: Record<string, string>): FormData {
  const data = new FormData()
  for (const [key, value] of Object.entries(values)) data.set(key, value)
  return data
}

function expectActionError(result: { status: string; message?: string }, contains: string, name: string) {
  check(
    name,
    result.status === 'error' && String(result.message).includes(contains),
    `blocked with "${result.message}"`,
  )
}

async function ctxFor(username: string): Promise<SessionContext> {
  const user = await findUserByUsername(username)
  if (!user) throw new Error(`User ${username} not found`)
  const role = await findRole(user.roleId)
  if (!role) throw new Error(`Role ${user.roleId} not found`)
  return { user: toPublicUser(user), roleId: user.roleId, roleName: role.name, permissions: role.permissions }
}

async function submit(ctx: SessionContext, itemId: string, quantity: number, deliveryLocationId: string) {
  auth.ctx = ctx
  const result = await createRequest({ status: 'idle' }, form({
    lines: JSON.stringify([{ itemId, quantity }]),
    neededBy: '2027-12-31',
    urgency: 'normal',
    justification: 'IAMS Requisition TEST ONLY: five-stage workflow acceptance.',
    deliveryLocationId,
  }))
  check(`submit accepted for ${ctx.user.username}`, result.status === 'success', result.message)
  const request = await sqlOne<{ id: string; reference: string; status: string }>(
    `SELECT id, reference, status FROM item_requests WHERE requester_id = $1 ORDER BY submitted_at DESC, id DESC LIMIT 1`,
    [ctx.user.id],
  )
  if (!request) throw new Error('Submitted request not found')
  return request
}

async function decide(
  ctx: SessionContext,
  requestId: string,
  decision: 'approved' | 'rejected',
) {
  auth.ctx = ctx
  return decideRequest({ status: 'idle' }, form({
    requestId,
    decision,
    comments: decision === 'rejected' ? 'IAMS Requisition TEST ONLY rejection reason.' : 'IAMS Requisition TEST ONLY approval.',
  }))
}

it('runs the mandatory five-stage workflow for consumables and fixed assets', async () => {
  console.log('=== IAMS REQUISITION ACCEPTANCE START ===')
  const employee = await ctxFor('acceptance.employee')
  const head = await ctxFor('head.finance')
  const authority = await ctxFor('approving.authority')
  const store = await ctxFor('store.ho')
  const assetOfficer = await ctxFor('asset.officer')
  check('test actors loaded', true,
    [employee, head, authority, store, assetOfficer].map((c) => c.user.username).join(', '))

  const existingBefore = await sqlOne<{ status: string }>(`SELECT status FROM item_requests WHERE id = 'rq_001'`)

  // ----------------------------------------------------------------
  // A. Consumable: five stages, partial issue and partial receipt
  // ----------------------------------------------------------------
  const consumable = await submit(employee, 'it_01', 5, 'lc_ho_wh')
  const line = await sqlOne<{ id: string }>(
    `SELECT id FROM item_request_lines WHERE request_id = $1 ORDER BY line_number LIMIT 1`,
    [consumable.id],
  )
  if (!line) throw new Error('Request line not found')

  auth.ctx = store
  const issueTooEarly = await issueRequest({ status: 'idle' }, form({
    requestId: consumable.id,
    lineId: line.id,
    locationId: 'lc_ho_wh',
    quantity: '1',
  }))
  expectActionError(issueTooEarly, 'Only approved requests can be issued', 'no issue before any approval')

  const storeApproval = await decide(store, consumable.id, 'approved')
  expectActionError(storeApproval, 'Asset Management Officers cannot approve', 'Asset Management Officer cannot approve')

  const level1 = await decide(head, consumable.id, 'approved')
  check('Department Head approval accepted', level1.status === 'success', level1.message)
  const afterLevel1 = await sqlOne<{ status: string }>(`SELECT status FROM item_requests WHERE id = $1`, [consumable.id])
  check('request waits for Approving Authority after level 1', afterLevel1?.status === 'pending_second', `status=${afterLevel1?.status}`)

  auth.ctx = store
  const issueBeforeLevel2 = await issueRequest({ status: 'idle' }, form({
    requestId: consumable.id,
    lineId: line.id,
    locationId: 'lc_ho_wh',
    quantity: '1',
  }))
  expectActionError(issueBeforeLevel2, 'Only approved requests can be issued', 'no issue before Approving Authority')

  const level2 = await decide(authority, consumable.id, 'approved')
  check('Approving Authority approval accepted', level2.status === 'success', level2.message)
  const afterLevel2 = await sqlOne<{ status: string }>(`SELECT status FROM item_requests WHERE id = $1`, [consumable.id])
  check('request approved only after both stages', afterLevel2?.status === 'approved', `status=${afterLevel2?.status}`)

  auth.ctx = employee
  const employeeIssue = await issueRequest({ status: 'idle' }, form({
    requestId: consumable.id,
    lineId: line.id,
    locationId: 'lc_ho_wh',
    quantity: '1',
  }))
  expectActionError(employeeIssue, 'You do not have permission', 'employee cannot issue')

  auth.ctx = store
  const partialIssue = await issueRequest({ status: 'idle' }, form({
    requestId: consumable.id,
    lineId: line.id,
    locationId: 'lc_ho_wh',
    quantity: '2',
    note: 'IAMS Requisition TEST ONLY partial issue',
  }))
  check('Asset Management Officer issues part of the line', partialIssue.status === 'success', partialIssue.message)
  const giv1 = await sqlOne<{ id: string; issuedToUser: string }>(
    `SELECT g.id, g.issued_to_user AS "issuedToUser" FROM goods_issue_vouchers g
     JOIN request_fulfillments f ON f.giv_id = g.id
     WHERE f.request_id = $1 ORDER BY f.issued_at DESC, f.id DESC LIMIT 1`,
    [consumable.id],
  )
  if (!giv1) throw new Error('Partial GIV not found')
  check('GIV names the receiving employee', giv1.issuedToUser === employee.user.id, `issuedTo=${giv1.issuedToUser}`)

  auth.ctx = store
  const storeAck = await recordAcknowledgementAction({ status: 'idle' }, form({
    id: giv1.id,
    reference: 'IAMS-REQ-TEST-STORE-ACK',
    receivedQuantity: '2',
  }))
  expectActionError(storeAck, 'Only the employee named as the recipient', 'Asset Management Officer cannot acknowledge')

  auth.ctx = employee
  const partialAck = await recordAcknowledgementAction({ status: 'idle' }, form({
    id: giv1.id,
    reference: 'IAMS-REQ-TEST-EMP-ACK-1',
    receivedQuantity: '1',
    notes: 'IAMS Requisition TEST ONLY received one of two.',
  }))
  check('employee acknowledges actual partial receipt', partialAck.status === 'success', partialAck.message)
  const ackRow = await sqlOne<{ acknowledgedBy: string; receivedQuantity: number }>(
    `SELECT acknowledged_by AS "acknowledgedBy", received_quantity AS "receivedQuantity"
     FROM goods_issue_vouchers WHERE id = $1`,
    [giv1.id],
  )
  check('acknowledgement recorded under employee identity', ackRow?.acknowledgedBy === employee.user.id, `by=${ackRow?.acknowledgedBy}`)
  check('actual received quantity recorded', Number(ackRow?.receivedQuantity) === 1, `received=${ackRow?.receivedQuantity}`)

  const duplicateAck = await recordAcknowledgementAction({ status: 'idle' }, form({
    id: giv1.id,
    reference: 'IAMS-REQ-TEST-EMP-ACK-DUP',
    receivedQuantity: '1',
  }))
  expectActionError(duplicateAck, 'already been acknowledged', 'duplicate acknowledgement blocked')

  auth.ctx = store
  const balanceIssue = await issueRequest({ status: 'idle' }, form({
    requestId: consumable.id,
    lineId: line.id,
    locationId: 'lc_ho_wh',
    quantity: '3',
    note: 'IAMS Requisition TEST ONLY balance issue',
  }))
  check('remaining balance can be issued after partial receipt', balanceIssue.status === 'success', balanceIssue.message)
  const requestAfter = await sqlOne<{ status: string }>(`SELECT status FROM item_requests WHERE id = $1`, [consumable.id])
  check('consumable request fully issued', requestAfter?.status === 'issued', `status=${requestAfter?.status}`)

  const giv2 = await sqlOne<{ id: string }>(
    `SELECT g.id FROM goods_issue_vouchers g
     JOIN request_fulfillments f ON f.giv_id = g.id
     WHERE f.request_id = $1 ORDER BY f.issued_at DESC, f.id DESC LIMIT 1`,
    [consumable.id],
  )
  auth.ctx = employee
  const finalAck = await recordAcknowledgementAction({ status: 'idle' }, form({
    id: String(giv2?.id),
    reference: 'IAMS-REQ-TEST-EMP-ACK-2',
    receivedQuantity: '3',
  }))
  check('employee acknowledges the balance', finalAck.status === 'success', finalAck.message)

  // ----------------------------------------------------------------
  // B. Fixed asset: same five stages, custody and acknowledgement
  // ----------------------------------------------------------------
  const unique = Date.now()
  const registeredAsset = await createFixedAsset(assetOfficer, {
    name: `IAMS Requisition TEST ONLY Asset ${unique}`,
    description: 'Isolated fixed asset for the five-stage acceptance run',
    category: 'IAMS Requisition TEST ONLY',
    makeModel: 'TestBrand',
    serialNumber: `IAMS-REQ-SN-${unique}`,
    acquisitionDate: '2026-12-17',
    acquisitionCost: 1000,
    conditionStatus: 'good',
    branchId: 'br_ho',
    departmentId: 'dp_fin',
    locationId: 'lc_ho_wh',
    itemId: 'it_06',
    grvId: null,
    notes: 'IAMS Requisition TEST ONLY: registered before custody issue.',
    custodianUserId: null,
    custodianName: null,
  })
  check('isolated fixed asset registered for this run', Boolean(registeredAsset.id), registeredAsset.assetCode)

  const fixed = await submit(employee, 'it_06', 1, 'lc_ho_wh')
  const fixedLine = await sqlOne<{ id: string }>(
    `SELECT id FROM item_request_lines WHERE request_id = $1 ORDER BY line_number LIMIT 1`,
    [fixed.id],
  )
  if (!fixedLine) throw new Error('Fixed asset request line not found')
  check('fixed asset level 1', (await decide(head, fixed.id, 'approved')).status === 'success')
  check('fixed asset level 2', (await decide(authority, fixed.id, 'approved')).status === 'success')

  auth.ctx = store
  const fixedIssue = await issueRequest({ status: 'idle' }, form({
    requestId: fixed.id,
    lineId: fixedLine.id,
    locationId: 'lc_ho_wh',
    quantity: '1',
    note: 'IAMS Requisition TEST ONLY fixed asset issue',
  }))
  check('Asset Management Officer issues fixed asset after both approvals', fixedIssue.status === 'success', fixedIssue.message)

  const custody = await sqlOne<{ id: string; assetCode: string; custodianUserId: string; status: string }>(
    `SELECT a.id, a.asset_code AS "assetCode", a.custodian_user_id AS "custodianUserId", a.status
     FROM fixed_assets a
     JOIN giv_items gi ON gi.fixed_asset_id = a.id
     JOIN request_fulfillments f ON f.giv_id = gi.giv_id
     WHERE f.request_id = $1 ORDER BY a.asset_code DESC LIMIT 1`,
    [fixed.id],
  )
  check('fixed asset custody recorded to the employee', custody?.custodianUserId === employee.user.id && custody?.status === 'assigned',
    `asset=${custody?.assetCode}, status=${custody?.status}`)

  const fixedGiv = await sqlOne<{ id: string }>(
    `SELECT g.id FROM goods_issue_vouchers g JOIN request_fulfillments f ON f.giv_id = g.id
     WHERE f.request_id = $1 ORDER BY f.issued_at DESC, f.id DESC LIMIT 1`,
    [fixed.id],
  )
  auth.ctx = employee
  const fixedAck = await recordAcknowledgementAction({ status: 'idle' }, form({
    id: String(fixedGiv?.id),
    reference: 'IAMS-REQ-TEST-ASSET-ACK',
    receivedQuantity: '1',
  }))
  check('employee acknowledges fixed asset custody', fixedAck.status === 'success', fixedAck.message)
  const assetAck = await sqlOne<{ n: number }>(
    `SELECT COUNT(*) AS n FROM asset_events WHERE asset_id = $1 AND event_type = 'acknowledged'
       AND performed_by = $2 AND acknowledgement_reference = 'IAMS-REQ-TEST-ASSET-ACK'`,
    [custody?.id, employee.user.id],
  )
  check('asset acknowledgement recorded under employee identity', Number(assetAck?.n) === 1, `events=${assetAck?.n}`)

  // ----------------------------------------------------------------
  // C. Historical records remain intact
  // ----------------------------------------------------------------
  const existingAfter = await sqlOne<{ status: string }>(`SELECT status FROM item_requests WHERE id = 'rq_001'`)
  check('existing request record unchanged', existingBefore?.status === existingAfter?.status,
    `${existingBefore?.status} -> ${existingAfter?.status}`)

  const audited = await sql<{ n: number }>(
    `SELECT COUNT(*) AS n FROM audit_logs WHERE entity_id IN ($1, $2)
       AND action IN ('REQUEST_CREATED','REQUEST_APPROVED','REQUEST_ISSUED','ACKNOWLEDGEMENT_RECORDED','ASSET_ASSIGNED')`,
    [consumable.id, fixed.id],
  )
  check('every stage is in the audit trail', Number(audited[0]?.n) >= 10, `audit rows=${audited[0]?.n}`)

  console.log(`=== IAMS REQUISITION ACCEPTANCE END: ${passCount} passed ===`)
}, 240000)
