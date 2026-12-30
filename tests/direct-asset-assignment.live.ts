/**
 * Live direct fixed-asset assignment acceptance run against the local database.
 * Not part of `npm test` because it mutates the local dev DB.
 *
 * Run with: npx vitest run --config vitest.live.config.ts tests/direct-asset-assignment.live.ts
 *
 * Every fixture created here is marked "IAMS Direct Assignment TEST ONLY".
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
import { createFixedAsset, listMyAssets, pendingAssetAcknowledgementCount } from '@/lib/server/queries-assets'
import type { SessionContext } from '@/lib/server/session'
import { acknowledgeAssetAssignmentAction, assignAssetAction } from '@/app/actions/assets'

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
  check(name, result.status === 'error' && String(result.message).includes(contains), `blocked with "${result.message}"`)
}

async function ctxFor(username: string): Promise<SessionContext> {
  const user = await findUserByUsername(username)
  if (!user) throw new Error(`User ${username} not found`)
  const role = await findRole(user.roleId)
  if (!role) throw new Error(`Role ${user.roleId} not found`)
  return { user: toPublicUser(user), roleId: user.roleId, roleName: role.name, permissions: role.permissions }
}

async function makeAsset(ctx: SessionContext, branchId: string, departmentId: string, locationId: string, itemId: string, serial: string) {
  return createFixedAsset(ctx, {
    name: `IAMS Direct Assignment TEST ONLY Asset ${serial}`,
    description: 'Isolated direct-assignment acceptance fixture',
    category: 'IAMS Direct Assignment TEST ONLY',
    makeModel: 'TestBrand',
    serialNumber: serial,
    acquisitionDate: '2026-12-17',
    acquisitionCost: 1000,
    conditionStatus: 'good',
    branchId,
    departmentId,
    locationId,
    itemId,
    grvId: null,
    notes: 'IAMS Direct Assignment TEST ONLY',
    custodianUserId: null,
    custodianName: null,
  })
}

it('assigns directly with employee acknowledgement and separation of duties', async () => {
  console.log('=== IAMS DIRECT ASSET ASSIGNMENT ACCEPTANCE START ===')
  const store = await ctxFor('store.hws')
  const employee = await ctxFor('employee.hws')
  const otherEmployee = await ctxFor('employee.ho')
  const assetOfficer = await ctxFor('asset.officer')
  check('test actors loaded', true,
    [store, employee, otherEmployee, assetOfficer].map((c) => c.user.username).join(', '))

  const unique = Date.now()
  const serial = `IAMS-DIRECT-SN-${unique}`
  const asset = await makeAsset(assetOfficer, 'br_hws', 'dp_hws_cs', 'lc_hws_st', 'it_06', serial)
  await sql(
    `INSERT INTO item_serial_numbers
      (serial_number, item_id, current_location_id, status, received_date, notes)
     VALUES ($1, 'it_06', 'lc_hws_st', 'in_stock', '2026-12-17', 'IAMS Direct Assignment TEST ONLY')`,
    [serial],
  )
  check('isolated fixed asset registered', Boolean(asset.id), asset.assetCode)

  const payload = {
    assetId: asset.id,
    toUserId: employee.user.id,
    employeeNumber: 'IAMS-DA-001',
    departmentId: 'dp_hws_cs',
    locationId: 'lc_hws_st',
    conditionStatus: 'good',
    assignmentReason: 'IAMS Direct Assignment TEST ONLY handover',
    assignmentReference: `IAMS-DA-REF-${unique}`,
    notes: 'IAMS Direct Assignment TEST ONLY',
  }

  auth.ctx = employee
  const unauthorized = await assignAssetAction({ status: 'idle' }, form(payload))
  expectActionError(unauthorized, 'You do not have permission', 'employee cannot assign an asset')

  auth.ctx = store
  const assigned = await assignAssetAction({ status: 'idle' }, form(payload))
  check('Asset Management Officer assigns available asset', assigned.status === 'success', assigned.message)

  const pendingRow = await sqlOne<{
    status: string
    custodianUserId: string
    assignedBy: string
    acknowledgedAt: string | null
  }>(
    `SELECT status, custodian_user_id AS \`custodianUserId\`, custody_assigned_by AS \`assignedBy\`,
            custody_acknowledged_at AS \`acknowledgedAt\`
     FROM fixed_assets WHERE id = $1`,
    [asset.id],
  )
  check('asset is pending employee acknowledgement',
    pendingRow?.status === 'pending_acknowledgement' && pendingRow?.acknowledgedAt === null,
    `status=${pendingRow?.status}`)
  check('intended employee is the pending custodian', pendingRow?.custodianUserId === employee.user.id)
  check('assigning officer recorded', pendingRow?.assignedBy === store.user.id)

  const mine = await listMyAssets(employee.user.id)
  check('employee sees the pending asset', mine.some((row) => row.id === asset.id))
  check('pending task count is visible', (await pendingAssetAcknowledgementCount(employee.user.id)) >= 1)

  const duplicateAssign = await assignAssetAction({ status: 'idle' }, form(payload))
  expectActionError(duplicateAssign, 'Only available assets', 'duplicate assignment blocked')

  const ackPayload = {
    assetId: asset.id,
    reference: `IAMS-DA-ACK-${unique}`,
    comments: 'IAMS Direct Assignment TEST ONLY received',
    confirm: 'on',
  }

  auth.ctx = otherEmployee
  const wrongEmployee = await acknowledgeAssetAssignmentAction({ status: 'idle' }, form(ackPayload))
  expectActionError(wrongEmployee, 'Only the employee named', 'another employee cannot acknowledge')

  auth.ctx = store
  const storeAck = await acknowledgeAssetAssignmentAction({ status: 'idle' }, form(ackPayload))
  expectActionError(storeAck, 'Only the employee named', 'Asset Management Officer cannot acknowledge')

  auth.ctx = employee
  const acknowledged = await acknowledgeAssetAssignmentAction({ status: 'idle' }, form(ackPayload))
  check('intended employee acknowledges receipt', acknowledged.status === 'success', acknowledged.message)

  const ackedRow = await sqlOne<{
    status: string
    custodianUserId: string
    acknowledgedBy: string
    acknowledgedAt: string | null
    ackReference: string | null
  }>(
    `SELECT status, custodian_user_id AS \`custodianUserId\`,
            custody_acknowledged_by AS \`acknowledgedBy\`,
            custody_acknowledged_at AS \`acknowledgedAt\`,
            custody_acknowledgement_reference AS \`ackReference\`
     FROM fixed_assets WHERE id = $1`,
    [asset.id],
  )
  check('custody becomes final only after acknowledgement',
    ackedRow?.status === 'assigned' && ackedRow?.acknowledgedBy === employee.user.id && Boolean(ackedRow?.acknowledgedAt),
    `status=${ackedRow?.status}, by=${ackedRow?.acknowledgedBy}`)
  check('acknowledgement reference recorded', ackedRow?.ackReference === ackPayload.reference)

  const serialRow = await sqlOne<{ status: string; currentUserId: string | null }>(
    `SELECT status, current_user_id AS \`currentUserId\` FROM item_serial_numbers
     WHERE item_id = 'it_06' AND serial_number = $1`,
    [serial],
  )
  check('serial custody synchronized on acknowledgement',
    serialRow?.status === 'issued' && serialRow?.currentUserId === employee.user.id,
    `status=${serialRow?.status}, user=${serialRow?.currentUserId}`)

  const events = await sql<{ eventType: string; performedBy: string; ack: string | null }>(
    `SELECT event_type AS \`eventType\`, performed_by AS \`performedBy\`,
            acknowledgement_reference AS \`ack\`
     FROM asset_events WHERE asset_id = $1 ORDER BY id`,
    [asset.id],
  )
  check('distinct assignment event recorded',
    events.some((event) => event.eventType === 'assignment_pending_acknowledgement' && event.performedBy === store.user.id))
  check('distinct acknowledgement event recorded',
    events.some((event) => event.eventType === 'assignment_acknowledged' && event.performedBy === employee.user.id && event.ack === ackPayload.reference))

  const audits = await sql<{ action: string; n: number }>(
    `SELECT action, COUNT(*) AS n FROM audit_logs WHERE entity_id = $1 GROUP BY action ORDER BY action`,
    [asset.id],
  )
  check('assignment and acknowledgement have separate audit events',
    audits.some((row) => row.action === 'ASSET_ASSIGNED') && audits.some((row) => row.action === 'ACKNOWLEDGEMENT_RECORDED'),
    audits.map((row) => `${row.action}:${row.n}`).join(', '))

  const duplicateAck = await acknowledgeAssetAssignmentAction({ status: 'idle' }, form(ackPayload))
  expectActionError(duplicateAck, 'already been acknowledged', 'duplicate acknowledgement rejected')

  // Scope guard: the real Asset Management Officer role is bank-wide today, so this uses a
  // least-privilege clone of the same user to prove the server-side branch check.
  const scopedStore: SessionContext = {
    ...store,
    permissions: store.permissions.filter(
      (permission) => permission !== 'scope.all_branches' && permission !== 'scope.own_locations',
    ),
  }
  const remoteAsset = await makeAsset(assetOfficer, 'br_ho', 'dp_fin', 'lc_ho_wh', 'it_06', `IAMS-DIRECT-REMOTE-${unique}`)
  auth.ctx = scopedStore
  const outOfScope = await assignAssetAction({ status: 'idle' }, form({
    ...payload,
    assetId: remoteAsset.id,
    toUserId: otherEmployee.user.id,
    departmentId: 'dp_fin',
    locationId: 'lc_ho_wh',
  }))
  expectActionError(outOfScope, 'another branch', 'branch scope blocks out-of-scope assignment')

  console.log(`=== IAMS DIRECT ASSET ASSIGNMENT ACCEPTANCE END: ${passCount} passed ===`)
}, 240000)
