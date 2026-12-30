import { existsSync, readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createConnection, type Connection } from 'mysql2/promise'
import { createSqlRunner } from '../lib/server/db'
import { createGRVInTransaction } from '../lib/server/queries-grv'

function loadDatabaseUrl(): string | null {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL
  if (!existsSync('.env.local')) return null
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*DATABASE_URL=(.*)$/)
    if (match) return match[1].trim()
  }
  return null
}

const databaseUrl = loadDatabaseUrl()
if (databaseUrl) process.env.DATABASE_URL = databaseUrl

const schema = readFileSync('db/schema.sql', 'utf8')
const migration = readFileSync('db/migration-grv-receiving-fields.sql', 'utf8')
const form = readFileSync('components/forms/grv-form.tsx', 'utf8')
const action = readFileSync('app/actions/grv.ts', 'utf8')
const queries = readFileSync('lib/server/queries-grv.ts', 'utf8')

describe('GRV receiving migration and schema contract', () => {
  it('adds the receipt reference and supplier snapshot to the GRV header', () => {
    for (const column of ['receipt_reference', 'supplier_id', 'supplier_name']) {
      expect(migration).toContain(column)
      expect(schema).toContain(column)
    }
    expect(migration).toMatch(/FOREIGN KEY \(supplier_id\) REFERENCES suppliers \(id\)/)
  })

  it('adds a per-line unit without dropping the receipt relationship', () => {
    expect(migration).toContain('unit_of_measurement VARCHAR(40)')
    expect(migration).not.toMatch(/DROP\s+(TABLE|COLUMN)/i)
    expect(schema).toMatch(/receipt_id\s+VARCHAR\(64\) NULL[\s\S]*FOREIGN KEY \(receipt_id\)/)
  })

  it('backfills historical rows instead of discarding them', () => {
    expect(migration).toMatch(/UPDATE goods_receiving_vouchers g[\s\S]*receipt_reference = pr\.receipt_number/)
    expect(migration).toMatch(/UPDATE grv_items gi[\s\S]*unit_of_measurement = i\.unit_of_measurement/)
  })

  it('does not add a database uniqueness constraint on item names', () => {
    const itemsTable = schema.slice(schema.indexOf('CREATE TABLE items'), schema.indexOf('CREATE TABLE purchase_receipts'))
    expect(itemsTable).not.toMatch(/UNIQUE\s*\(\s*name\s*\)/)
  })
})

describe('GRV receiving UI and server contract', () => {
  it('renders editable receipt, supplier, item and unit inputs', () => {
    expect(form).toContain('list="grv-receipt-options"')
    expect(form).toContain('list="grv-supplier-options"')
    expect(form).toContain('list="grv-item-options"')
    expect(form).toContain('list="grv-unit-options"')
    expect(form).toContain('Register new catalogue item')
    expect(form).not.toContain('Derived from the selected purchase receipt')
  })

  it('requires items.manage before registering a new item', () => {
    expect(action).toContain('requiresNewItem')
    expect(action).toContain("can(ctx, 'items.manage')")
  })

  it('persists typed references and units, and deduplicates item names', () => {
    expect(queries).toContain('receipt_reference')
    expect(queries).toContain('supplier_name')
    expect(queries).toContain('INSERT INTO grv_items')
    expect(queries).toContain('unit_of_measurement')
    expect(queries).toContain('WHERE LOWER(name) = LOWER($1)')
    expect(queries).toContain('More than one catalogue item is called')
    expect(queries).not.toContain('INSERT INTO purchase_receipts')
  })
})

describe('GRV receiving save-and-retrieve (real database, rolled back)', () => {
  let connection: Connection | null = null

  beforeAll(async () => {
    if (!databaseUrl) return
    try {
      connection = await createConnection(databaseUrl)
      await connection.beginTransaction()
    } catch {
      connection = null
    }
  })

  afterAll(async () => {
    if (!connection) return
    await connection.rollback().catch(() => undefined)
    await connection.end().catch(() => undefined)
  })

  it('links matched records, snapshots unmatched ones, saves units and posts stock', async (ctx) => {
    if (!connection) ctx.skip()
    const tx = createSqlRunner(connection!)

    const location = await tx.queryOne<{ id: string }>(
      `SELECT id FROM locations WHERE status = 'active' ORDER BY id LIMIT 1`,
    )
    const user = await tx.queryOne<{ id: string }>(`SELECT id FROM users ORDER BY id LIMIT 1`)
    const existingItem = await tx.queryOne<{ id: string; unitOfMeasurement: string }>(
      `SELECT id, unit_of_measurement AS \`unitOfMeasurement\` FROM items
       WHERE status = 'active' ORDER BY item_code LIMIT 1`,
    )
    const supplier = await tx.queryOne<{ id: string; name: string }>(
      `SELECT id, name FROM suppliers ORDER BY id LIMIT 1`,
    )
    const receipt = await tx.queryOne<{ id: string; receiptNumber: string }>(
      `SELECT id, receipt_number AS \`receiptNumber\` FROM purchase_receipts ORDER BY id LIMIT 1`,
    )
    expect(location && user && existingItem && supplier && receipt).toBeTruthy()

    const balanceBefore = await tx.queryOne<{ onHand: number; reserved: number }>(
      `SELECT COALESCE(on_hand_quantity, 0) AS onHand, COALESCE(reserved_quantity, 0) AS reserved
       FROM stock_balances
       WHERE item_id = $1 AND location_id = $2`,
      [existingItem!.id, location!.id],
    )
    const startingOnHand = Number(balanceBefore?.onHand ?? 0)
    const startingAvailable = startingOnHand - Number(balanceBefore?.reserved ?? 0)

    const unique = `${Date.now()}-${Math.floor(Math.random() * 10000)}`
    const newItemName = `Test Receiving Item ${unique}`

    const acceptedId = await createGRVInTransaction(tx, {
      receiptReference: receipt!.receiptNumber.toLowerCase(),
      supplierName: supplier!.name.toLowerCase(),
      receivedDate: '2026-12-16',
      receivedBy: user!.id,
      locationId: location!.id,
      status: 'accepted',
      allowNewItems: true,
      items: [
        {
          itemId: existingItem!.id,
          quantity: 2,
          unitOfMeasurement: 'Boxes',
          serialNumbers: [`TEST-GRV-SN-${unique}-A`, `TEST-GRV-SN-${unique}-B`],
        },
        {
          itemName: newItemName,
          quantity: 3,
          unitOfMeasurement: 'Packs',
          newItem: { category: 'Stationery', itemType: 'consumable', description: 'Verification item' },
        },
      ],
    })

    const header = await tx.queryOne<{
      receiptId: string | null
      receiptReference: string | null
      supplierId: string | null
      supplierName: string | null
      status: string
    }>(
      `SELECT receipt_id AS \`receiptId\`, receipt_reference AS \`receiptReference\`,
              supplier_id AS \`supplierId\`, supplier_name AS \`supplierName\`, status
       FROM goods_receiving_vouchers WHERE id = $1`,
      [acceptedId],
    )
    expect(header).toEqual({
      receiptId: receipt!.id,
      receiptReference: receipt!.receiptNumber,
      supplierId: supplier!.id,
      supplierName: supplier!.name,
      status: 'accepted',
    })

    const lines = await tx.query<{
      itemId: string
      unit: string
      quantity: number
    }>(
      `SELECT item_id AS \`itemId\`, unit_of_measurement AS unit, quantity
       FROM grv_items WHERE grv_id = $1 ORDER BY id`,
      [acceptedId],
    )
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({ itemId: existingItem!.id, unit: 'Boxes', quantity: 2 })
    expect(lines[1]).toMatchObject({ unit: 'Packs', quantity: 3 })
    expect(lines[1].itemId).not.toBe(existingItem!.id)

    const createdItem = await tx.queryOne<{
      id: string
      name: string
      category: string
      unitOfMeasurement: string
      itemType: string
    }>(
      `SELECT id, name, category, unit_of_measurement AS \`unitOfMeasurement\`,
              item_type AS \`itemType\`
       FROM items WHERE id = $1`,
      [lines[1].itemId],
    )
    expect(createdItem).toMatchObject({
      name: newItemName,
      category: 'Stationery',
      unitOfMeasurement: 'Packs',
      itemType: 'consumable',
    })

    const balanceAfter = await tx.queryOne<{ onHand: number }>(
      `SELECT on_hand_quantity AS onHand FROM stock_balances
       WHERE item_id = $1 AND location_id = $2`,
      [existingItem!.id, location!.id],
    )
    expect(Number(balanceAfter?.onHand)).toBe(startingOnHand + 2)
    const newItemBalance = await tx.queryOne<{ onHand: number }>(
      `SELECT on_hand_quantity AS onHand FROM stock_balances
       WHERE item_id = $1 AND location_id = $2`,
      [lines[1].itemId, location!.id],
    )
    expect(Number(newItemBalance?.onHand)).toBe(3)

    const ledger = await tx.query<{ transactionType: string; quantity: number; balanceAfter: number }>(
      `SELECT transaction_type AS \`transactionType\`, quantity, balance_after AS \`balanceAfter\`
       FROM stock_transactions WHERE grv_id = $1 ORDER BY id`,
      [acceptedId],
    )
    expect(ledger).toHaveLength(2)
    expect(ledger.every((row) => row.transactionType === 'RECEIPT')).toBe(true)
    expect(ledger.find((row) => row.quantity === 2)).toMatchObject({
      quantity: 2,
      balanceAfter: startingAvailable + 2,
    })
    expect(ledger.find((row) => row.quantity === 3)).toMatchObject({ quantity: 3, balanceAfter: 3 })

    // Serial-tracked goods become individual register rows on acceptance.
    const serials = await tx.query<{ serialNumber: string; status: string; locationId: string }>(
      `SELECT serial_number AS \`serialNumber\`, status, current_location_id AS \`locationId\`
       FROM item_serial_numbers WHERE grv_id = $1 ORDER BY serial_number`,
      [acceptedId],
    )
    expect(serials.map((row) => row.serialNumber)).toEqual([
      `TEST-GRV-SN-${unique}-A`,
      `TEST-GRV-SN-${unique}-B`,
    ])
    expect(serials.every((row) => row.status === 'in_stock' && row.locationId === location!.id)).toBe(true)

    // Same name, different casing/whitespace: reuse the item, never duplicate it.
    const pendingId = await createGRVInTransaction(tx, {
      receiptReference: `INV-TEST-${unique}`,
      supplierName: `Test Supplier ${unique}`,
      receivedDate: '2026-12-16',
      receivedBy: user!.id,
      locationId: location!.id,
      status: 'pending',
      allowNewItems: true,
      items: [
        {
          itemName: `  ${newItemName.toLowerCase()}  `,
          quantity: 1,
          unitOfMeasurement: 'Packs',
          newItem: { category: 'Ignored', itemType: 'consumable' },
        },
      ],
    })

    const duplicateLines = await tx.query<{ itemId: string }>(
      `SELECT item_id AS \`itemId\` FROM grv_items WHERE grv_id = $1`,
      [pendingId],
    )
    expect(duplicateLines[0].itemId).toBe(lines[1].itemId)

    const itemCount = await tx.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM items WHERE LOWER(name) = LOWER($1)`,
      [newItemName],
    )
    expect(Number(itemCount?.count)).toBe(1)

    const pendingHeader = await tx.queryOne<{
      receiptId: string | null
      receiptReference: string | null
      supplierId: string | null
      supplierName: string | null
    }>(
      `SELECT receipt_id AS \`receiptId\`, receipt_reference AS \`receiptReference\`,
              supplier_id AS \`supplierId\`, supplier_name AS \`supplierName\`
       FROM goods_receiving_vouchers WHERE id = $1`,
      [pendingId],
    )
    expect(pendingHeader).toEqual({
      receiptId: null,
      receiptReference: `INV-TEST-${unique}`,
      supplierId: null,
      supplierName: `Test Supplier ${unique}`,
    })

    const supplierCount = await tx.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM suppliers WHERE name = $1`,
      [`Test Supplier ${unique}`],
    )
    expect(Number(supplierCount?.count)).toBe(0)

    const stockAfterPending = await tx.queryOne<{ onHand: number }>(
      `SELECT on_hand_quantity AS onHand FROM stock_balances
       WHERE item_id = $1 AND location_id = $2`,
      [existingItem!.id, location!.id],
    )
    expect(Number(stockAfterPending?.onHand)).toBe(startingOnHand + 2)
  })
})
