import 'server-only'
import { sql, sqlOne } from './db'
import type { PurchaseReceipt, PurchaseReceiptItem } from '@/lib/types'

export const PURCHASE_RECEIPT_COLS = (t = 'pr') =>
  `${t}.id, ${t}.receipt_number AS \`receiptNumber\`, ${t}.supplier_id AS \`supplierId\`,
   s.name AS \`supplierName\`, ${t}.purchase_date AS \`purchaseDate\`,
   ${t}.total_before_vat AS \`totalBeforeVat\`, ${t}.vat_amount AS \`vatAmount\`,
   ${t}.total_with_vat AS \`totalWithVat\`, ${t}.payment_status AS \`paymentStatus\`,
   ${t}.notes, ${t}.created_by AS \`createdBy\`, u.full_name AS \`createdByName\`,
   ${t}.created_at AS \`createdAt\`, ${t}.updated_at AS \`updatedAt\``

export const PURCHASE_RECEIPT_ITEM_COLS = (t = 'pri') =>
  `${t}.id, ${t}.receipt_id AS \`receiptId\`, ${t}.item_id AS \`itemId\`,
   i.item_code AS \`itemCode\`, i.name AS \`itemName\`, i.unit_of_measurement AS \`unitOfMeasurement\`,
   ${t}.quantity, ${t}.unit_price AS \`unitPrice\`,
   ${t}.line_total_before_vat AS \`lineTotalBeforeVat\`,
   ${t}.vat_amount AS \`vatAmount\`,
   ${t}.line_total_with_vat AS \`lineTotalWithVat\`,
   ${t}.serial_numbers AS \`serialNumbers\``

export async function listPurchaseReceipts(filters?: {
  supplierId?: string
  paymentStatus?: string
  fromDate?: string
  toDate?: string
  search?: string
}) {
  let query = `SELECT ${PURCHASE_RECEIPT_COLS()}
               FROM purchase_receipts pr
               JOIN suppliers s ON s.id = pr.supplier_id
               JOIN users u ON u.id = pr.created_by
               WHERE 1=1`
  const params: unknown[] = []

  if (filters?.supplierId) {
    query += ` AND pr.supplier_id = $${params.length + 1}`
    params.push(filters.supplierId)
  }

  if (filters?.paymentStatus) {
    query += ` AND pr.payment_status = $${params.length + 1}`
    params.push(filters.paymentStatus)
  }

  if (filters?.fromDate) {
    query += ` AND pr.purchase_date >= $${params.length + 1}`
    params.push(filters.fromDate)
  }

  if (filters?.toDate) {
    query += ` AND pr.purchase_date <= $${params.length + 1}`
    params.push(filters.toDate)
  }

  if (filters?.search) {
    query += ` AND (pr.receipt_number LIKE $${params.length + 1} OR s.name LIKE $${params.length + 2})`
    const searchPattern = `%${filters.search}%`
    params.push(searchPattern, searchPattern)
  }

  query += ` ORDER BY pr.purchase_date DESC, pr.created_at DESC`

  return sql<PurchaseReceipt>(query, params)
}

export async function findPurchaseReceipt(id: string) {
  return sqlOne<PurchaseReceipt>(
    `SELECT ${PURCHASE_RECEIPT_COLS()}
     FROM purchase_receipts pr
     JOIN suppliers s ON s.id = pr.supplier_id
     JOIN users u ON u.id = pr.created_by
     WHERE pr.id = $1`,
    [id]
  )
}

export async function findPurchaseReceiptItems(receiptId: string) {
  return sql<PurchaseReceiptItem>(
    `SELECT ${PURCHASE_RECEIPT_ITEM_COLS()}
     FROM purchase_receipt_items pri
     JOIN items i ON i.id = pri.item_id
     WHERE pri.receipt_id = $1
     ORDER BY pri.id ASC`,
    [receiptId]
  )
}

export async function receiptNumberExists(receiptNumber: string, exceptId?: string) {
  const result = await sqlOne<{ id: string }>(
    `SELECT id FROM purchase_receipts WHERE receipt_number = $1 AND id != $2 LIMIT 1`,
    [receiptNumber, exceptId || '']
  )
  return Boolean(result)
}

export async function getNextReceiptNumber(): Promise<string> {
  const result = await sqlOne<{ lastNumber: string | null }>(
    `SELECT receipt_number AS \`lastNumber\` FROM purchase_receipts 
     ORDER BY created_at DESC LIMIT 1`
  )
  
  if (!result?.lastNumber) {
    return 'PR-2024-0001'
  }

  // Extract number from format like "PR-2024-0001"
  const match = result.lastNumber.match(/PR-(\d{4})-(\d+)/)
  if (match) {
    const year = new Date().getFullYear()
    const lastYear = parseInt(match[1])
    const lastNum = parseInt(match[2])
    
    if (year === lastYear) {
      return `PR-${year}-${String(lastNum + 1).padStart(4, '0')}`
    }
  }
  
  return `PR-${new Date().getFullYear()}-0001`
}

export async function countPurchaseReceipts(filters?: { paymentStatus?: string }) {
  let query = `SELECT COUNT(*) AS count FROM purchase_receipts pr WHERE 1=1`
  const params: unknown[] = []

  if (filters?.paymentStatus) {
    query += ` AND pr.payment_status = $${params.length + 1}`
    params.push(filters.paymentStatus)
  }

  const result = await sqlOne<{ count: number }>(query, params)
  return result?.count ?? 0
}
