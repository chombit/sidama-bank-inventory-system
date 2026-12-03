import type { Metadata } from 'next'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader } from '@/components/data/page-header'
import { DataCard, EmptyState } from '@/components/data/data-card'
import { TableToolbar } from '@/components/data/table-toolbar'
import { Pagination } from '@/components/data/pagination'
import { Pill, type Tone } from '@/components/data/status-badge'
import { requirePermission } from '@/lib/server/access'
import { auditFacets, searchAuditLogs } from '@/lib/server/queries'
import { param, type SearchParams } from '@/lib/list-params'
import { formatDateTime } from '@/lib/format'

export const metadata: Metadata = { title: 'Audit trail' }

const ACTION_TONES: Record<string, Tone> = {
  LOGIN_SUCCESS: 'success',
  CREATE: 'success',
  ACCOUNT_UNLOCKED: 'success',
  UPDATE: 'info',
  STATUS_CHANGE: 'info',
  ACCESS: 'neutral',
  LOGOUT: 'neutral',
  SESSION_TIMEOUT: 'warning',
  LOGIN_FAILED: 'warning',
  ACCESS_DENIED: 'critical',
  ACCOUNT_LOCKED: 'critical',
  APPROVAL_BLOCKED: 'critical',
}

function summarise(value: unknown) {
  if (!value || typeof value !== 'object') return null
  const entries = Object.entries(value as Record<string, unknown>).filter(
    ([k]) => !['id', 'createdAt', 'updatedAt'].includes(k),
  )
  if (entries.length === 0) return null
  return entries
    .slice(0, 4)
    .map(([k, v]) => `${k}: ${v === null ? '—' : String(v)}`)
    .join(' · ')
}

export default async function AuditPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePermission('audit.view', 'audit')
  const sp = await searchParams
  const q = param(sp, 'q')
  const action = param(sp, 'action')
  const entity = param(sp, 'entity')

  const [{ actions, entities }, { rows, ...pager }] = await Promise.all([
    auditFacets(),
    searchAuditLogs({ q, action, entity, page: param(sp, 'page'), pageSize: 20 }),
  ])

  return (
    <>
      <PageHeader
        title="Audit trail"
        description="Append-only record of sign-ins, access and every change to master data. Entries cannot be edited or deleted."
      />
      <DataCard>
        <TableToolbar
          searchPlaceholder="Search user, record ID or IP"
          filters={[
            { key: 'action', label: 'Actions', options: actions.map((a) => ({ value: a, label: a })) },
            { key: 'entity', label: 'Entities', options: entities.map((e) => ({ value: e, label: e })) },
          ]}
        />
        {rows.length === 0 ? (
          <EmptyState filtered={Boolean(q || action || entity)} description="Audit events appear as users work." />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Timestamp (EAT)</TableHead>
                <TableHead>User</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Entity</TableHead>
                <TableHead>Change</TableHead>
                <TableHead className="pr-4">IP address</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((l) => {
                const oldText = summarise(l.oldValue)
                const newText = summarise(l.newValue)
                return (
                  <TableRow key={l.id}>
                    <TableCell className="pl-4 font-mono text-xs tabular-nums">{formatDateTime(l.timestamp)}</TableCell>
                    <TableCell className="font-mono text-xs">{l.username ?? '—'}</TableCell>
                    <TableCell>
                      <Pill tone={ACTION_TONES[l.action] ?? 'neutral'} className="font-mono">
                        {l.action}
                      </Pill>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col">
                        <span>{l.entityType}</span>
                        {l.entityId && <span className="font-mono text-xs text-muted-foreground">{l.entityId}</span>}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-md">
                      <div className="flex flex-col gap-0.5 whitespace-normal text-xs">
                        {oldText && (
                          <span className="text-muted-foreground line-through decoration-deep/40">{oldText}</span>
                        )}
                        {newText && <span>{newText}</span>}
                        {!oldText && !newText && <span className="text-muted-foreground">—</span>}
                      </div>
                    </TableCell>
                    <TableCell className="pr-4 font-mono text-xs text-muted-foreground">{l.ipAddress ?? '—'}</TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
        <Pagination {...pager} noun="events" />
      </DataCard>
    </>
  )
}
