import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, ClipboardCheck, Lock, ScanLine } from 'lucide-react'
import { PageHeader } from '@/components/data/page-header'
import { DataCard } from '@/components/data/data-card'
import { Pill, type Tone } from '@/components/data/status-badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CountLineForm, LockRoundForm, ReconcileRoundForm } from '@/components/forms/verification-forms'
import { can, requirePermission } from '@/lib/server/access'
import { findVerificationRoundWithLines } from '@/lib/server/queries-verification'
import { formatDateTime } from '@/lib/format'
import {
  VERIFICATION_RESULT_LABELS,
  VERIFICATION_SCOPE_LABELS,
  VERIFICATION_STATUS_LABELS,
  type VerificationResult,
  type VerificationStatus,
} from '@/lib/types'

export const metadata: Metadata = { title: 'Verification round' }

const STATUS_TONES: Record<VerificationStatus, Tone> = {
  draft: 'neutral',
  counting: 'warning',
  reconciled: 'info',
  locked: 'success',
}

const RESULT_TONES: Record<VerificationResult, Tone> = {
  pending: 'neutral',
  matched: 'success',
  variance: 'warning',
  not_found: 'critical',
  wrong_location: 'critical',
}

export default async function VerificationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePermission('assets.view', 'verification')
  const { id } = await params
  const round = await findVerificationRoundWithLines(id)
  if (!round) notFound()

  const canVerify = can(ctx, 'assets.verify')
  const canApprove = ctx.user.roleId === 'approving_authority' && round.createdBy !== ctx.user.id
  const pendingLines = round.lines.filter((line) => line.result === 'pending').length
  const canReconcile = canVerify && round.status === 'counting' && pendingLines === 0

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/assets/verification"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Physical verification
        </Link>
      </div>

      <PageHeader
        title={round.reference}
        description={`${VERIFICATION_SCOPE_LABELS[round.scopeType]} · ${round.scopeLabel} · ${round.periodStart} to ${round.periodEnd}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canReconcile && (
              <ReconcileRoundForm
                id={round.id}
                trigger={
                  <Button variant="outline">
                    <ClipboardCheck aria-hidden="true" />
                    Reconcile
                  </Button>
                }
              />
            )}
            {canVerify && round.status === 'counting' && pendingLines > 0 && (
              <span className="text-sm text-muted-foreground">{pendingLines} line(s) still to count</span>
            )}
            {canApprove && round.status === 'reconciled' && (
              <LockRoundForm
                id={round.id}
                trigger={
                  <Button>
                    <Lock aria-hidden="true" />
                    Approve & lock
                  </Button>
                }
              />
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        {[
          { label: 'Status', value: VERIFICATION_STATUS_LABELS[round.status] },
          { label: 'Lines', value: round.lineCount },
          { label: 'Variances', value: round.varianceCount },
          { label: 'Uncounted', value: pendingLines },
        ].map((stat) => (
          <div key={stat.label} className="rounded-xl border bg-card p-4">
            <p className="text-sm text-muted-foreground">{stat.label}</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{stat.value}</p>
          </div>
        ))}
      </div>

      <DataCard>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div>
            <h2 className="font-medium">Count lines</h2>
            <p className="text-sm text-muted-foreground">
              Registered by {round.createdByName} on {formatDateTime(round.createdAt)}
            </p>
          </div>
          <Pill tone={STATUS_TONES[round.status]}>{VERIFICATION_STATUS_LABELS[round.status]}</Pill>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Asset / item</TableHead>
              <TableHead>Location</TableHead>
              <TableHead className="text-right">Expected</TableHead>
              <TableHead className="text-right">Counted</TableHead>
              <TableHead>Result</TableHead>
              <TableHead>Counted by</TableHead>
              <TableHead className="w-24 pr-4">
                <span className="sr-only">Action</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {round.lines.map((line) => {
              const label = line.assetCode
                ? `${line.assetCode} — ${line.assetName}`
                : `${line.itemCode} — ${line.itemName}`
              return (
                <TableRow key={line.id}>
                  <TableCell className="pl-4">
                    {line.assetId ? (
                      <Link href={`/assets/${line.assetId}`} className="hover:underline">
                        {label}
                      </Link>
                    ) : (
                      label
                    )}
                  </TableCell>
                  <TableCell>{line.locationName ?? '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{line.expectedQuantity}</TableCell>
                  <TableCell className="text-right tabular-nums">{line.countedQuantity ?? '—'}</TableCell>
                  <TableCell>
                    <Pill tone={RESULT_TONES[line.result]}>{VERIFICATION_RESULT_LABELS[line.result]}</Pill>
                    {line.notes && <p className="mt-1 text-xs text-muted-foreground">{line.notes}</p>}
                  </TableCell>
                  <TableCell>
                    {line.countedByName ? (
                      <div className="flex flex-col">
                        <span>{line.countedByName}</span>
                        <span className="text-xs text-muted-foreground">
                          {line.countedAt ? formatDateTime(line.countedAt) : ''}
                        </span>
                      </div>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell className="pr-4">
                    {canVerify && round.status === 'counting' && (
                      <CountLineForm
                        lineId={line.id}
                        label={label}
                        expected={line.expectedQuantity}
                        trigger={
                          <Button variant="outline" size="sm">
                            <ScanLine aria-hidden="true" />
                            Count
                          </Button>
                        }
                      />
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </DataCard>

      {(round.reconciledByName || round.approvedByName || round.notes) && (
        <DataCard>
          <div className="border-b px-4 py-3">
            <h2 className="font-medium">Reconciliation and approval</h2>
          </div>
          <dl className="divide-y text-sm">
            {round.reconciledByName && (
              <div className="flex items-start justify-between gap-3 px-4 py-2.5">
                <dt className="text-muted-foreground">Reconciled by</dt>
                <dd>
                  {round.reconciledByName}
                  {round.reconciledAt ? ` · ${formatDateTime(round.reconciledAt)}` : ''}
                </dd>
              </div>
            )}
            {round.approvedByName && (
              <div className="flex items-start justify-between gap-3 px-4 py-2.5">
                <dt className="text-muted-foreground">Approved and locked by</dt>
                <dd>
                  {round.approvedByName}
                  {round.approvedAt ? ` · ${formatDateTime(round.approvedAt)}` : ''}
                </dd>
              </div>
            )}
            {round.notes && (
              <div className="px-4 py-2.5">
                <dt className="text-muted-foreground">Notes</dt>
                <dd className="mt-1">{round.notes}</dd>
              </div>
            )}
          </dl>
        </DataCard>
      )}
    </div>
  )
}
