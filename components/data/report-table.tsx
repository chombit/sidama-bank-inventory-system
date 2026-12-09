import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatCurrency, formatDate, formatDateTime, formatNumber } from '@/lib/format'
import type { ReportColumn, ReportColumnType } from '@/lib/reports'
import { cn } from '@/lib/utils'

function renderValue(value: unknown, type?: ReportColumnType) {
  if (value === null || value === undefined || value === '') return '—'
  switch (type) {
    case 'number': {
      const n = Number(value)
      return Number.isFinite(n) ? formatNumber(n) : String(value)
    }
    case 'currency': {
      const n = Number(value)
      return Number.isFinite(n) ? formatCurrency(n) : String(value)
    }
    case 'date': {
      const parsed = Date.parse(String(value))
      return Number.isNaN(parsed) ? String(value) : formatDate(String(value))
    }
    case 'datetime': {
      const parsed = Date.parse(String(value))
      return Number.isNaN(parsed) ? String(value) : formatDateTime(String(value))
    }
    default:
      return String(value)
  }
}

export function ReportTable({ columns, rows }: { columns: ReportColumn[]; rows: Record<string, unknown>[] }) {
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead
                key={column.key}
                className={cn(
                  column.align === 'right' && 'text-right',
                  'whitespace-nowrap',
                )}
              >
                {column.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, index) => (
            <TableRow key={String(row.id ?? index)}>
              {columns.map((column) => (
                <TableCell
                  key={column.key}
                  className={cn(
                    column.align === 'right' && 'text-right tabular-nums',
                    column.type === 'datetime' || column.type === 'date' ? 'whitespace-nowrap' : undefined,
                    'align-top',
                  )}
                >
                  {renderValue(row[column.key], column.type)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
