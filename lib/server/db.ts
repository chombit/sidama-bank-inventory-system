import 'server-only'
import { randomUUID } from 'node:crypto'
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise'
import type { Branch, Department, Item, Location, PublicUser, StockBalance, User } from '@/lib/types'

// The rest of the app speaks PostgreSQL-style SQL ($1 placeholders, "aliases", ::casts).
// This adapter translates those query strings to MySQL so the call sites stay readable.
function poolOptions() {
  const raw = process.env.DATABASE_URL
  if (!raw) throw new Error('DATABASE_URL must be set to a mysql://user:password@host:3306/database URL')
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error('DATABASE_URL is not a valid URL')
  }
  if (url.protocol !== 'mysql:' && url.protocol !== 'mysql2:') {
    throw new Error('DATABASE_URL must use the mysql:// protocol')
  }
  const database = decodeURIComponent(url.pathname.slice(1))
  if (!database) throw new Error('DATABASE_URL must include a database name')
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : 3306,
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
    connectionLimit: 5,
    charset: 'utf8mb4',
    // Keep DATETIME values in UTC so toISOString() produces the timestamps the UI expects.
    timezone: 'Z' as const,
    // Local MySQL 8+ commonly uses caching_sha2_password; allow public key retrieval for non-TLS dev connections.
    allowPublicKeyRetrieval: true,
  }
}

const globalForDb = globalThis as unknown as { __sidamaPool?: Pool }
// Created lazily so `next build` does not require a live DATABASE_URL.
export const getPool = () => {
  if (!globalForDb.__sidamaPool) {
    const created = createPool(poolOptions())
    // Keep server-side NOW()/CURRENT_TIMESTAMP values in UTC to match the JS clock.
    // The promise pool's 'connection' event is inherited from the callback-style core
    // pool, but its types describe a promise connection. Subscribe on the core pool
    // directly so the callback overload of query() is used and the session time zone
    // is set on every new physical connection.
    created.pool.on('connection', (connection) => {
      connection.query("SET time_zone = '+00:00'", (error) => {
        if (error) console.error('Failed to set MySQL session time zone:', error)
      })
    })
    globalForDb.__sidamaPool = created
  }
  return globalForDb.__sidamaPool
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/

function serialise(value: unknown): unknown {
  if (typeof value === 'string' && ISO_DATE.test(value)) return new Date(value)
  if (value !== null && typeof value === 'object' && !(value instanceof Date)) return JSON.stringify(value)
  return value
}

/** Convert an existing PostgreSQL-style query to MySQL and build its value list. */
function toMysql(text: string, params: unknown[]) {
  const values: unknown[] = []
  const aliases: string[] = []
  // Hide quoted aliases before expanding $n placeholders, otherwise the alias
  // name would be mistaken for a parameter (e.g. "fullName" -> `?`).
  const statement = text
    .replace(/"([A-Za-z_][A-Za-z0-9_]*)"/g, (_match, name: string) => `\u0000${aliases.push(name) - 1}\u0000`)
    .replace(/\bILIKE\b/gi, 'LIKE')
    .replace(/::(?:int|integer|bigint|text|jsonb)/gi, '')
    .replace(/\$(\d+)/g, (_match, digits: string) => {
      const index = Number(digits) - 1
      if (index < 0 || index >= params.length) throw new Error(`Missing SQL parameter $${digits}`)
      values.push(serialise(params[index]))
      return '?'
    })
    .replace(/\u0000(\d+)\u0000/g, (_match, index: string) => `\`${aliases[Number(index)]}\``)
  return { statement, values }
}

function normaliseRow(row: RowDataPacket): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) {
    if (/^\d+$/.test(key)) continue
    if (value instanceof Date) {
      out[key] = value.toISOString()
    } else if (key === 'id' && typeof value === 'number') {
      // audit_logs.id is BIGINT AUTO_INCREMENT but the app models ids as strings
      out[key] = String(value)
    } else if ((key === 'oldValue' || key === 'newValue') && typeof value === 'string') {
      try {
        out[key] = JSON.parse(value)
      } catch {
        out[key] = value
      }
    } else if (
      (key === 'unitCost' ||
        key === 'estimatedCost' ||
        key === 'totalEstimatedCost' ||
        key === 'issuedQuantity' ||
        key === 'available' ||
        key === 'acquisitionCost' ||
        key === 'capitalizedCost' ||
        key === 'residualValue' ||
        key === 'accumulatedDepreciation' ||
        key === 'netBookValue' ||
        key === 'openingNbv' ||
        key === 'depreciationAmount' ||
        key === 'accumulatedAfter' ||
        key === 'nbvAfter' ||
        key === 'amount' ||
        key === 'amountTotal' ||
        key === 'adjustment' ||
        key === 'impairmentAmount' ||
        key === 'revisedCarrying' ||
        key === 'repairCost' ||
        key === 'expectedQuantity' ||
        key === 'countedQuantity') &&
      typeof value === 'string'
    ) {
      // mysql2 returns DECIMAL columns (including SUM results) as strings to preserve precision.
      out[key] = Number(value)
    } else {
      out[key] = value
    }
  }
  return out
}

export async function sql<T>(text: string, params: unknown[] = []): Promise<T[]> {
  const { statement, values } = toMysql(text, params)
  const [rows] = await getPool().query<RowDataPacket[]>(statement, values)
  if (!Array.isArray(rows)) {
    // INSERT/UPDATE/DELETE returns ResultSetHeader, not rows
    return [] as T[]
  }
  return (rows as RowDataPacket[]).map(normaliseRow) as T[]
}

export async function sqlOne<T>(text: string, params: unknown[] = []): Promise<T | null> {
  return (await sql<T>(text, params))[0] ?? null
}

export interface SqlRunner {
  query<T>(text: string, params?: unknown[]): Promise<T[]>
  queryOne<T>(text: string, params?: unknown[]): Promise<T | null>
}

/**
 * Build the PostgreSQL-style runner the app uses around a single MySQL
 * connection. Exposed so a caller that owns the connection (for example a
 * verification script) can run the same transaction-scoped queries.
 */
export function createSqlRunner(connection: {
  query: (statement: string, values?: unknown[]) => Promise<unknown>
}): SqlRunner {
  const query = async <Row>(text: string, params: unknown[] = []) => {
    const { statement, values } = toMysql(text, params)
    const [rows] = (await connection.query(statement, values)) as unknown as [RowDataPacket[], unknown]
    if (!Array.isArray(rows)) return [] as Row[]
    return rows.map(normaliseRow) as Row[]
  }
  return {
    query,
    queryOne: async <Row>(text: string, params: unknown[] = []) => (await query<Row>(text, params))[0] ?? null,
  }
}

/** Runs a set of queries on one connection inside a transaction. */
export async function transaction<T>(work: (tx: SqlRunner) => Promise<T>): Promise<T> {
  const connection = await getPool().getConnection()
  const tx = createSqlRunner(connection)
  try {
    await connection.beginTransaction()
    const result = await work(tx)
    await connection.commit()
    return result
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

export const newId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 10)}`
export const now = () => new Date().toISOString()

const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)

type Table =
  | 'branches'
  | 'departments'
  | 'users'
  | 'locations'
  | 'items'
  | 'stock_balances'
  | 'item_requests'
  | 'request_approvals'
  | 'request_fulfillments'
  | 'stock_transactions'
  | 'suppliers'
  | 'purchase_receipts'
  | 'purchase_receipt_items'

/** Inserts a row; keys come from validated server-side objects, values are parameterised. */
export async function insertRow(table: Table, data: Record<string, unknown>) {
  const keys = Object.keys(data)
  const placeholders = keys.map(() => '?').join(', ')
  await getPool().query(
    `INSERT INTO ${table} (${keys.map(snake).join(', ')}) VALUES (${placeholders})`,
    keys.map((k) => serialise(data[k])),
  )
}

/** Updates a row by id and bumps updated_at. */
export async function updateRow(table: Table, id: string, data: Record<string, unknown>) {
  const keys = Object.keys(data).filter((k) => k !== 'id' && k !== 'updatedAt' && k !== 'createdAt')
  if (keys.length === 0) return
  const sets = keys.map((k) => `${snake(k)} = ?`)
  await getPool().query(`UPDATE ${table} SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, [
    ...keys.map((k) => serialise(data[k])),
    serialise(now()),
    id,
  ])
}

export const BRANCH_COLS = (t = 'b') =>
  `${t}.id, ${t}.name, ${t}.code, ${t}.status, ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\``

export const DEPARTMENT_COLS = (t = 'd') =>
  `${t}.id, ${t}.name, ${t}.branch_id AS \`branchId\`, ${t}.status, ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\``

export const PUBLIC_USER_COLS = (t = 'u') =>
  `${t}.id, ${t}.full_name AS \`fullName\`, ${t}.username, ${t}.email, ${t}.role_id AS \`roleId\`,
   ${t}.branch_id AS \`branchId\`, ${t}.department_id AS \`departmentId\`, ${t}.status,
   ${t}.failed_login_attempts AS \`failedLoginAttempts\`, ${t}.locked_until AS \`lockedUntil\`,
   ${t}.last_login_at AS \`lastLoginAt\`, ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\``

const USER_COLS = (t = 'u') => `${PUBLIC_USER_COLS(t)}, ${t}.password_hash AS \`passwordHash\``

export const LOCATION_COLS = (t = 'l') =>
  `${t}.id, ${t}.name, ${t}.type, ${t}.branch_id AS \`branchId\`, ${t}.custodian_user_id AS \`custodianUserId\`,
   ${t}.status, ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\``

export const ITEM_COLS = (t = 'i') =>
  `${t}.id, ${t}.item_code AS \`itemCode\`, ${t}.name, COALESCE(${t}.description, '') AS description,
   ${t}.category, ${t}.unit_of_measurement AS \`unitOfMeasurement\`, ${t}.item_type AS \`itemType\`,
   ${t}.unit_cost AS \`unitCost\`, ${t}.minimum_stock_level AS \`minimumStockLevel\`, ${t}.maximum_stock_level AS \`maximumStockLevel\`,
   ${t}.reorder_point AS \`reorderPoint\`, ${t}.status, ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\``

export const STOCK_COLS = (t = 's') =>
  `${t}.id, ${t}.item_id AS \`itemId\`, ${t}.location_id AS \`locationId\`, ${t}.on_hand_quantity AS \`onHandQuantity\`,
   ${t}.reserved_quantity AS \`reservedQuantity\`, ${t}.updated_at AS \`updatedAt\``

export const REQUEST_COLS = (t = 'r') =>
  `${t}.id, ${t}.reference, ${t}.requester_id AS \`requesterId\`, requester.full_name AS \`requesterName\`,
   ${t}.department_id AS \`departmentId\`, d.name AS \`departmentName\`,
   ${t}.branch_id AS \`branchId\`, b.name AS \`branchName\`,
   ${t}.urgency, ${t}.justification, ${t}.needed_by AS \`neededBy\`,
   ${t}.delivery_location_id AS \`deliveryLocationId\`, l.name AS \`deliveryLocationName\`,
   ${t}.status, ${t}.required_approval_levels AS \`requiredApprovalLevels\`,
   ${t}.total_estimated_cost AS \`totalEstimatedCost\`,
   ${t}.submitted_at AS \`submittedAt\`, ${t}.updated_at AS \`updatedAt\``

export const APPROVAL_COLS = (t = 'a') =>
  `${t}.id, ${t}.request_id AS \`requestId\`, ${t}.level, ${t}.approver_id AS \`approverId\`,
   approver.full_name AS \`approverName\`, ${t}.approver_role AS \`approverRole\`,
   ${t}.decision, ${t}.comments, ${t}.decided_at AS \`decidedAt\``

export const REQUEST_JOINS = `
  JOIN users requester ON requester.id = r.requester_id
  LEFT JOIN departments d ON d.id = r.department_id
  JOIN branches b ON b.id = r.branch_id
  LEFT JOIN locations l ON l.id = r.delivery_location_id`

export const FULFILLMENT_COLS = (t = 'f') =>
  `${t}.id, ${t}.request_id AS \`requestId\`, ${t}.line_id AS \`lineId\`, ${t}.giv_id AS \`givId\`, ${t}.reference, ${t}.location_id AS \`locationId\`,
   l.name AS \`locationName\`, ${t}.quantity_issued AS \`quantityIssued\`,
   ${t}.issued_by AS \`issuedBy\`, u.full_name AS \`issuedByName\`,
   ${t}.issued_at AS \`issuedAt\`, ${t}.note,
   COALESCE(${t}.acknowledgement_reference, g.acknowledgement_reference) AS \`acknowledgementReference\``

export const FULFILLMENT_JOINS = `
  JOIN locations l ON l.id = f.location_id
  LEFT JOIN goods_issue_vouchers g ON g.id = f.giv_id
  JOIN users u ON u.id = f.issued_by`

export const STOCK_TRANSACTION_COLS = (t = 'tx') =>
  `${t}.id, ${t}.reference, ${t}.transaction_type AS \`transactionType\`, ${t}.direction,
   ${t}.item_id AS \`itemId\`, i.item_code AS \`itemCode\`, i.name AS \`itemName\`,
   ${t}.location_id AS \`locationId\`, l.name AS \`locationName\`,
   ${t}.quantity, ${t}.balance_after AS \`balanceAfter\`,
   ${t}.related_request_id AS \`relatedRequestId\`,
   ${t}.performed_by AS \`performedBy\`, u.full_name AS \`performedByName\`,
   ${t}.performed_at AS \`performedAt\`, ${t}.note`

export const STOCK_TRANSACTION_JOINS = `
  JOIN items i ON i.id = tx.item_id
  JOIN locations l ON l.id = tx.location_id
  JOIN users u ON u.id = tx.performed_by`

export function toPublicUser(user: User): PublicUser {
  const { passwordHash: _omit, ...rest } = user
  return rest
}

export const findBranch = (id: string) => sqlOne<Branch>(`SELECT ${BRANCH_COLS()} FROM branches b WHERE b.id = $1`, [id])
export const findDepartment = (id: string) =>
  sqlOne<Department>(`SELECT ${DEPARTMENT_COLS()} FROM departments d WHERE d.id = $1`, [id])
export const findUser = (id: string) => sqlOne<User>(`SELECT ${USER_COLS()} FROM users u WHERE u.id = $1`, [id])
export const findLocation = (id: string) =>
  sqlOne<Location>(`SELECT ${LOCATION_COLS()} FROM locations l WHERE l.id = $1`, [id])
export const findItem = (id: string) => sqlOne<Item>(`SELECT ${ITEM_COLS()} FROM items i WHERE i.id = $1`, [id])
export const findUserByUsername = (username: string) =>
  sqlOne<User>(`SELECT ${USER_COLS()} FROM users u WHERE LOWER(u.username) = LOWER($1)`, [username])

/** True when another row (excluding `exceptId`) already has this value. */
export async function exists(table: Table, where: string, params: unknown[], exceptId?: string | null) {
  const row = await sqlOne<{ id: string }>(
    `SELECT id FROM ${table} WHERE (${where}) AND id <> $${params.length + 1} LIMIT 1`,
    [...params, exceptId || ''],
  )
  return Boolean(row)
}

export type { StockBalance }
