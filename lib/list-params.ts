export const PAGE_SIZE = 10

export type SearchParams = Promise<Record<string, string | string[] | undefined>>

export function param(params: Record<string, string | string[] | undefined>, key: string) {
  const v = params[key]
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? ''
}

export function matchesQuery(q: string, ...fields: (string | null | undefined)[]) {
  if (!q) return true
  const needle = q.toLowerCase()
  return fields.some((f) => f?.toLowerCase().includes(needle))
}

export function paginate<T>(rows: T[], pageParam: string, pageSize = PAGE_SIZE) {
  const total = rows.length
  const pageCount = Math.max(1, Math.ceil(total / pageSize))
  const page = Math.min(Math.max(1, Number.parseInt(pageParam, 10) || 1), pageCount)
  return { rows: rows.slice((page - 1) * pageSize, page * pageSize), total, page, pageCount, pageSize }
}
