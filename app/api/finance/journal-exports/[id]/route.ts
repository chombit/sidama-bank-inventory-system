import { can, requirePermission } from '@/lib/server/access'
import { getFinanceJournalExport } from '@/lib/server/queries-finance'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission('finance.reports.view', 'finance_journal_export')
  if (!can(ctx, 'reports.export')) return new Response('Forbidden', { status: 403 })

  const { id } = await params
  const journal = await getFinanceJournalExport(id)
  if (!journal) return new Response('Journal export not found', { status: 404 })

  const filename = `${journal.reference.replace(/[^A-Z0-9-]/gi, '_')}.json`
  return new Response(journal.payload, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
      'X-Finance-Export-Status': journal.status,
    },
  })
}
