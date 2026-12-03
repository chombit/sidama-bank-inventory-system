import 'server-only'
import { sql, sqlOne } from './db'
import type { Supplier } from '@/lib/types'

export const SUPPLIER_COLS = (t = 's') =>
  `${t}.id, ${t}.name, ${t}.tin_number AS \`tinNumber\`, ${t}.contact_person AS \`contactPerson\`,
   ${t}.phone, ${t}.email, ${t}.address, ${t}.status,
   ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\``

export async function listSuppliers(filters?: { status?: string; search?: string }) {
  let query = `SELECT ${SUPPLIER_COLS()} FROM suppliers s WHERE 1=1`
  const params: unknown[] = []

  if (filters?.status) {
    query += ` AND s.status = $${params.length + 1}`
    params.push(filters.status)
  }

  if (filters?.search) {
    query += ` AND (s.name LIKE $${params.length + 1} OR s.tin_number LIKE $${params.length + 2} OR s.contact_person LIKE $${params.length + 3})`
    const searchPattern = `%${filters.search}%`
    params.push(searchPattern, searchPattern, searchPattern)
  }

  query += ` ORDER BY s.name ASC`

  return sql<Supplier>(query, params)
}

export function findSupplier(id: string) {
  return sqlOne<Supplier>(`SELECT ${SUPPLIER_COLS()} FROM suppliers s WHERE s.id = $1`, [id])
}

export async function countSuppliers(filters?: { status?: string }) {
  let query = `SELECT COUNT(*) AS count FROM suppliers s WHERE 1=1`
  const params: unknown[] = []

  if (filters?.status) {
    query += ` AND s.status = $${params.length + 1}`
    params.push(filters.status)
  }

  const result = await sqlOne<{ count: number }>(query, params)
  return result?.count ?? 0
}

// Check if supplier name already exists (for validation)
export async function supplierNameExists(name: string, exceptId?: string) {
  const result = await sqlOne<{ id: string }>(
    `SELECT id FROM suppliers WHERE LOWER(name) = LOWER($1) AND id != $2 LIMIT 1`,
    [name, exceptId || '']
  )
  return Boolean(result)
}
