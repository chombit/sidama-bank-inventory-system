import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, CheckCircle2 } from 'lucide-react'
import { PageHeader } from '@/components/data/page-header'
import { DataCard } from '@/components/data/data-card'
import { Pill, type Tone } from '@/components/data/status-badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  ClearanceItemForm,
  CompleteClearanceForm,
  DepartmentTransferApprovalForm,
} from '@/components/forms/clearance-forms'
import { can, requirePermission } from '@/lib/server/access'
import { findClearanceWithItems } from '@/lib/server/queries-clearances'
import { formatDateTime } from '@/lib/format'
import {
  CLEARANCE_KIND_LABELS,
  CLEARANCE_STATUS_LABELS,
  type ClearanceStatus,
} from '@/lib/types'

export const metadata: Metadata = { title: 'Clearance case' }

const STATUS_TONES: Record<ClearanceStatus, Tone> = {
  open: 'info',
  items_outstanding: 'warning',
  cleared: 'success',
  not_cleared: 'critical',
  completed: 'success',
}

export default async function ClearanceDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission('clearance.view', 'clearances')
  const { id } = await params
  const clearance = await findClearanceWithItems(id)
  if (!clearance) notFound()

  const canManage = can(ctx, 'clearance.manage')
  const closed = ['completed', 'not_cleared'].includes(clearance.status)
  const outstanding = clearance.items.filter((item) => item.status === 'outstanding')
  const retained = clearance.items.filter((item) => item.status === 'retained')
  const isNewHead =
    clearance.newDepartmentId === ctx.user.departmentId &&
    (ctx.user.roleId === 'department_head' || ctx.user.roleId === 'branch_manager')
  const canApproveTransfer =
    clearance.kind === 'department_transfer' &&
    !clearance.newDepartmentApprovedBy &&
    retained.length > 0 &&
    (isNewHead || can(ctx, 'scope.all_branches'))

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/clearances" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Employee clearance
        </Link>
      </div>

      <PageHeader
        title={`${clearance.reference} — ${clearance.employeeName}`}
        description={`${CLEARANCE_KIND_LABELS[clearance.kind]}${
          clearance.newDepartmentName ? ` · ${clearance.departmentName} → ${clearance.newDepartmentName}` : ` · ${clearance.departmentName}`
        }`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canApproveTransfer && (
              <DepartmentTransferApprovalForm
                id={clearance.id}
                trigger={
                  <Button variant="outline">
                    <CheckCircle2 aria-hidden="true" />
                    Approve retained assets
                  </Button>
                }
              />
            )}
            {canManage && !closed && (
              <CompleteClearanceForm
                id={clearance.id}
                trigger={<Button>Close clearance</Button>}
              />
            )}
          </div>
        }
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <section className="xl:col-span-2" aria-labelledby="items-heading">
          <DataCard>
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div>
                <h2 id="items-heading" className="font-medium">
                  Assets on record
                </h2>
                <p className="text-sm text-muted-foreground">
                  {outstanding.length} outstanding · {clearance.items.length - outstanding.length} cleared
                </p>
              </div>
              <Pill tone={STATUS_TONES[clearance.status]}>{CLEARANCE_STATUS_LABELS[clearance.status]}</Pill>
            </div>

            {clearance.items.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                No assets are recorded against this employee. You can close the case once the signed form is provided.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Asset</TableHead>
                    <TableHead className="text-right">Expected</TableHead>
                    <TableHead className="text-right">Returned</TableHead>
                    <TableHead>Decision</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="w-28 pr-4">
                      <span className="sr-only">Action</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {clearance.items.map((item) => {
                    const label = item.assetId
                      ? `${item.assetCode} — ${item.assetName}`
                      : `${item.itemCode} — ${item.itemName}`
                    return (
                      <TableRow key={item.id}>
                        <TableCell className="pl-4">
                          {item.assetId ? (
                            <Link href={`/assets/${item.assetId}`} className="hover:underline">
                              {label}
                            </Link>
                          ) : (
                            label
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{item.expectedQuantity}</TableCell>
                        <TableCell className="text-right tabular-nums">{item.returnedQuantity}</TableCell>
                        <TableCell className="capitalize">{item.decision}</TableCell>
                        <TableCell>
                          <Pill tone={item.status === 'outstanding' ? 'warning' : 'success'}>{item.status}</Pill>
                        </TableCell>
                        <TableCell className="pr-4">
                          {canManage && item.status === 'outstanding' && !closed && (
                            <ClearanceItemForm
                              itemId={item.id}
                              label={label}
                              expected={item.expectedQuantity}
                              allowRetained={clearance.kind === 'department_transfer'}
                              trigger={<Button size="sm" variant="outline">Record</Button>}
                            />
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </DataCard>
        </section>

        <section aria-labelledby="case-heading">
          <DataCard>
            <div className="border-b px-4 py-3">
              <h2 id="case-heading" className="font-medium">
                Case details
              </h2>
            </div>
            <dl className="divide-y text-sm">
              {[
                { label: 'Employee', value: clearance.employeeName },
                { label: 'Employee number', value: clearance.employeeNumber ?? '—' },
                { label: 'Current department', value: clearance.departmentName },
                { label: 'New department', value: clearance.newDepartmentName ?? '—' },
                { label: 'Opened by', value: `${clearance.initiatedByName} · ${formatDateTime(clearance.initiatedAt)}` },
                { label: 'New department approval', value: clearance.newDepartmentApprovedByName ?? 'Not required yet' },
                { label: 'Completed by', value: clearance.completedByName ?? '—' },
                { label: 'Evidence', value: clearance.evidenceReference ?? '—' },
              ].map((row) => (
                <div key={row.label} className="flex items-start justify-between gap-3 px-4 py-2.5">
                  <dt className="text-muted-foreground">{row.label}</dt>
                  <dd className="text-right">{row.value}</dd>
                </div>
              ))}
              {clearance.notes && (
                <div className="px-4 py-2.5">
                  <dt className="text-muted-foreground">Notes</dt>
                  <dd className="mt-1">{clearance.notes}</dd>
                </div>
              )}
            </dl>
          </DataCard>
        </section>
      </div>
    </div>
  )
}
