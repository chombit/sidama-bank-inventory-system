import 'server-only'
import { sql } from './db'
import { assetHistory } from './queries-assets'
import { assetAuditTrail, assetFinanceDocuments, assetGivDocuments } from './queries-asset-details'
import {
  itemAdjustmentHistory,
  itemFixedAssets,
  itemGivHistory,
  itemMovementHistory,
  itemReturnHistory,
} from './queries-item-details'
import type { SessionContext } from './session'

export interface TimelineEntry {
  id: string
  occurredAt: string
  dateOnly?: boolean
  category: string
  action: string
  actor: string
  actorRole?: string | null
  previousStatus?: string | null
  newStatus?: string | null
  quantity?: number | null
  unit?: string | null
  branch?: string | null
  department?: string | null
  location?: string | null
  reference?: string | null
  href?: string | null
  comments?: string | null
  source: string
}

type TimelineCandidate = TimelineEntry & { dedupeKey: string }

function time(value: string) {
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? 0 : parsed
}

function mergeEntry(a: TimelineCandidate, b: TimelineCandidate): TimelineCandidate {
  const merged: TimelineCandidate = { ...a }
  for (const key of Object.keys(b) as (keyof TimelineCandidate)[]) {
    if (key === 'id' || key === 'dedupeKey' || key === 'source' || key === 'occurredAt' || key === 'dateOnly') continue
    const value = b[key]
    if (value == null || value === '') continue
    if (key === 'comments' && a.comments && b.comments && a.comments !== b.comments) {
      merged.comments = `${a.comments} | ${b.comments}`
    } else {
      ;(merged as unknown as Record<string, unknown>)[key] = value
    }
  }
  return merged
}

function finalize(candidates: TimelineCandidate[]): TimelineEntry[] {
  const byKey = new Map<string, TimelineCandidate>()
  for (const candidate of candidates) {
    const existing = byKey.get(candidate.dedupeKey)
    byKey.set(candidate.dedupeKey, existing ? mergeEntry(existing, candidate) : candidate)
  }
  return [...byKey.values()]
    .map(({ dedupeKey: _dedupeKey, ...entry }) => entry)
    .sort((a, b) => time(a.occurredAt) - time(b.occurredAt) || a.id.localeCompare(b.id))
}

function jsonText(value: unknown) {
  if (value == null) return null
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return String(value)
  }
}

function stockAction(type: string, direction: string) {
  switch (type) {
    case 'RECEIPT': return 'Stock received'
    case 'REQUEST_ISSUE': return 'Stock issued'
    case 'RETURN': return 'Stock returned'
    case 'ADJUSTMENT': return direction === 'in' ? 'Stock increased by adjustment' : 'Stock reduced by adjustment'
    case 'TRANSFER_IN': return 'Stock transferred in'
    case 'TRANSFER_OUT': return 'Stock transferred out'
    case 'STOCKTAKE': return 'Stocktake adjustment'
    default: return type.replaceAll('_', ' ').toLowerCase()
  }
}

function stockCategory(type: string) {
  if (type === 'RECEIPT') return 'Receipt'
  if (type === 'REQUEST_ISSUE') return 'Issue'
  if (type === 'RETURN') return 'Return'
  if (type === 'ADJUSTMENT') return 'Adjustment'
  if (type === 'TRANSFER_IN' || type === 'TRANSFER_OUT') return 'Transfer'
  return 'Stock'
}

export async function itemTimeline(ctx: SessionContext, itemId: string): Promise<TimelineEntry[]> {
  const assets = await itemFixedAssets(ctx, itemId)
  const [movements, givs, returns, adjustments, itemAudit, requests, approvals, returnHistory, inspections, relatedAssetEvents] =
    await Promise.all([
      itemMovementHistory(ctx, itemId),
      itemGivHistory(ctx, itemId),
      itemReturnHistory(ctx, itemId),
      itemAdjustmentHistory(ctx, itemId),
      sql<{ id: string; username: string | null; action: string; oldValue: unknown; newValue: unknown; timestamp: string; ipAddress: string | null }>(
        `SELECT id, username, action, old_value AS \`oldValue\`, new_value AS \`newValue\`,
                timestamp, ip_address AS \`ipAddress\`
         FROM audit_logs WHERE entity_type = 'item' AND entity_id = $1 ORDER BY timestamp`,
        [itemId],
      ),
      sql<{ id: string; reference: string; status: string; submittedAt: string; updatedAt: string; justification: string; requesterName: string; departmentName: string | null; branchName: string }>(
        `SELECT DISTINCT r.id, r.reference, r.status, r.submitted_at AS \`submittedAt\`, r.updated_at AS \`updatedAt\`,
                r.justification, ru.full_name AS \`requesterName\`, d.name AS \`departmentName\`, b.name AS \`branchName\`
         FROM item_requests r
         JOIN item_request_lines il ON il.request_id = r.id
         JOIN users ru ON ru.id = r.requester_id
         LEFT JOIN departments d ON d.id = r.department_id
         JOIN branches b ON b.id = r.branch_id
         WHERE il.item_id = $1 ORDER BY r.submitted_at`,
        [itemId],
      ),
      sql<{ id: string; requestId: string; reference: string; level: number; approverName: string; approverRole: string; decision: string; comments: string; decidedAt: string }>(
        `SELECT a.id, a.request_id AS \`requestId\`, r.reference, a.level, u.full_name AS \`approverName\`,
                a.approver_role AS \`approverRole\`, a.decision, a.comments, a.decided_at AS \`decidedAt\`
         FROM request_approvals a
         JOIN item_requests r ON r.id = a.request_id
         JOIN users u ON u.id = a.approver_id
         WHERE r.id IN (SELECT request_id FROM item_request_lines WHERE item_id = $1)
         ORDER BY a.decided_at`,
        [itemId],
      ),
      sql<{ id: number; returnId: string; reference: string; fromStatus: string | null; toStatus: string; action: string; actorName: string | null; reason: string | null; notes: string | null; createdAt: string }>(
        `SELECT h.id, h.return_id AS \`returnId\`, r.reference, h.from_status AS \`fromStatus\`,
                h.to_status AS \`toStatus\`, h.action, u.full_name AS \`actorName\`,
                h.reason, h.notes, h.created_at AS \`createdAt\`
         FROM return_status_history h
         JOIN item_returns r ON r.id = h.return_id
         LEFT JOIN users u ON u.id = h.actor_user_id
         WHERE r.item_id = $1 ORDER BY h.created_at, h.id`,
        [itemId],
      ),
      sql<{ id: string; returnId: string; reference: string; inspectionDate: string; inspectorName: string; conditionStatus: string; damageDescription: string | null; notes: string | null; recommendedAction: string; serviceableQuantity: number; repairQuantity: number; disposalQuantity: number; awaitingQuantity: number; evidenceReference: string | null; createdAt: string }>(
        `SELECT ri.id, ri.return_id AS \`returnId\`, r.reference, ri.inspection_date AS \`inspectionDate\`,
                u.full_name AS \`inspectorName\`, ri.condition_status AS \`conditionStatus\`,
                ri.damage_description AS \`damageDescription\`, ri.notes, ri.recommended_action AS \`recommendedAction\`,
                ri.serviceable_quantity AS \`serviceableQuantity\`, ri.repair_quantity AS \`repairQuantity\`,
                ri.disposal_quantity AS \`disposalQuantity\`, ri.awaiting_quantity AS \`awaitingQuantity\`,
                ri.evidence_reference AS \`evidenceReference\`, ri.created_at AS \`createdAt\`
         FROM return_inspections ri JOIN item_returns r ON r.id = ri.return_id
         JOIN users u ON u.id = ri.inspector_user_id
         WHERE r.item_id = $1 ORDER BY ri.created_at, ri.id`,
        [itemId],
      ),
      assets.length
        ? sql<{ id: number; assetId: string; assetCode: string; eventType: string; fromName: string | null; toName: string | null; branchName: string | null; departmentName: string | null; locationName: string | null; conditionStatus: string | null; acknowledgementReference: string | null; referenceType: string | null; referenceId: string | null; details: string | null; performedByName: string; performedAt: string }>(
            `SELECT e.id, e.asset_id AS \`assetId\`, a.asset_code AS \`assetCode\`, e.event_type AS \`eventType\`,
                    e.from_name AS \`fromName\`, e.to_name AS \`toName\`, br.name AS \`branchName\`,
                    d.name AS \`departmentName\`, l.name AS \`locationName\`, e.condition_status AS \`conditionStatus\`,
                    e.acknowledgement_reference AS \`acknowledgementReference\`,
                    e.reference_type AS \`referenceType\`, e.reference_id AS \`referenceId\`,
                    e.details, u.full_name AS \`performedByName\`, e.performed_at AS \`performedAt\`
             FROM asset_events e
             JOIN fixed_assets a ON a.id = e.asset_id
             LEFT JOIN branches br ON br.id = a.branch_id
             LEFT JOIN departments d ON d.id = e.department_id
             LEFT JOIN locations l ON l.id = e.location_id
             JOIN users u ON u.id = e.performed_by
             WHERE a.item_id = $1 ORDER BY e.performed_at, e.id`,
            [itemId],
          )
        : Promise.resolve([]),
    ])

  const candidates: TimelineCandidate[] = []

  for (const movement of movements) {
    const category = stockCategory(movement.transactionType)
    candidates.push({
      id: `stock-${movement.id}`,
      dedupeKey:
        movement.transactionType === 'REQUEST_ISSUE' && movement.givId
          ? `giv-issue:${movement.givId}`
          : `stock:${movement.reference}`,
      occurredAt: movement.performedAt,
      category,
      action: stockAction(movement.transactionType, movement.direction),
      actor: movement.performedByName,
      previousStatus:
        movement.direction === 'in'
          ? String(Number(movement.balanceAfter) - Number(movement.quantity))
          : String(Number(movement.balanceAfter) + Number(movement.quantity)),
      newStatus: String(movement.balanceAfter),
      quantity: Number(movement.quantity),
      branch: movement.branchName,
      location: movement.locationName,
      reference: movement.reference,
      href: movement.givId
        ? `/giv/${movement.givId}`
        : movement.grvId
          ? `/grv/${movement.grvId}`
          : movement.requestId
            ? '/requests'
            : null,
      comments: movement.note,
      source: 'Stock ledger',
    })
  }

  for (const giv of givs) {
    candidates.push({
      id: `giv-${giv.id}`,
      dedupeKey: `giv-issue:${giv.givId}`,
      occurredAt: giv.issueDate,
      dateOnly: true,
      category: 'Issue',
      action: 'GIV issued from stock',
      actor: giv.issuedByName,
      newStatus: 'Issued',
      quantity: Number(giv.quantity),
      unit: giv.unitOfMeasurement,
      branch: giv.branchName,
      department: giv.departmentName,
      location: giv.locationName,
      reference: giv.givNumber,
      href: `/giv/${giv.givId}`,
      comments: giv.requestReference ? `Requisition ${giv.requestReference}` : 'Direct issue',
      source: 'GIV',
    })
    if (giv.acknowledgementReference) {
      candidates.push({
        id: `giv-ack-${giv.givId}`,
        dedupeKey: `giv-ack:${giv.givId}`,
        occurredAt: giv.acknowledgedAt ?? giv.issueDate,
        dateOnly: !giv.acknowledgedAt,
        category: 'Acknowledgement',
        action: 'Employee acknowledged receipt',
        actor: giv.acknowledgedByName ?? 'Not recorded (historical acknowledgement)',
        previousStatus: 'Issued',
        newStatus: 'Acknowledged',
        quantity: Number(giv.receivedQuantity),
        unit: giv.unitOfMeasurement,
        branch: giv.branchName,
        department: giv.departmentName,
        location: giv.locationName,
        reference: giv.givNumber,
        href: `/giv/${giv.givId}`,
        comments: `${giv.acknowledgementReference}${giv.acknowledgedAt ? '' : ' · exact acknowledgement time not recorded'}`,
        source: 'GIV acknowledgement',
      })
    }
  }

  const returnsWithHistory = new Set(returnHistory.map((entry) => entry.returnId))
  for (const itemReturn of returns) {
    if (returnsWithHistory.has(itemReturn.id)) continue
    candidates.push({
      id: `return-record-${itemReturn.id}`,
      dedupeKey: `return:${itemReturn.id}:submitted`,
      occurredAt: itemReturn.returnedAt,
      category: 'Return',
      action: `Return recorded (${itemReturn.status.replaceAll('_', ' ')})`,
      actor: itemReturn.returningName,
      newStatus: itemReturn.status,
      quantity: Number(itemReturn.quantity),
      branch: itemReturn.branchName,
      location: itemReturn.locationName,
      reference: itemReturn.reference,
      comments: `${itemReturn.reason} · ${itemReturn.itemCondition}${itemReturn.evidenceReference ? ` · ${itemReturn.evidenceReference}` : ''}`,
      source: 'Return record',
    })
  }
  for (const history of returnHistory) {
    candidates.push({
      id: `return-history-${history.id}`,
      dedupeKey: history.action === 'submitted' ? `return:${history.returnId}:submitted` : `return:${history.returnId}:history:${history.id}`,
      occurredAt: history.createdAt,
      category: 'Return',
      action: `Return ${history.action.replaceAll('_', ' ')}`,
      actor: history.actorName ?? 'Not recorded',
      previousStatus: history.fromStatus,
      newStatus: history.toStatus,
      reference: history.reference,
      comments: [history.reason, history.notes].filter(Boolean).join(' · ') || null,
      source: 'Return status history',
    })
  }
  for (const inspection of inspections) {
    candidates.push({
      id: `return-inspection-${inspection.id}`,
      dedupeKey: `return:${inspection.returnId}:inspection:${inspection.id}`,
      occurredAt: inspection.createdAt,
      category: 'Inspection',
      action: `Return inspected (${inspection.recommendedAction})`,
      actor: inspection.inspectorName,
      newStatus: inspection.conditionStatus,
      quantity: Number(inspection.serviceableQuantity) + Number(inspection.repairQuantity) + Number(inspection.disposalQuantity) + Number(inspection.awaitingQuantity),
      reference: inspection.reference,
      comments: [
        inspection.damageDescription,
        inspection.notes,
        `serviceable ${inspection.serviceableQuantity}, repair ${inspection.repairQuantity}, disposal ${inspection.disposalQuantity}, awaiting ${inspection.awaitingQuantity}`,
        inspection.evidenceReference,
      ].filter(Boolean).join(' · '),
      source: 'Return inspection',
    })
  }

  for (const adjustment of adjustments) {
    candidates.push({
      id: `adjustment-request-${adjustment.id}`,
      dedupeKey: `adjustment:${adjustment.id}:requested`,
      occurredAt: adjustment.requestedAt,
      category: 'Adjustment',
      action: `Stock adjustment requested (${adjustment.direction})`,
      actor: adjustment.requestedByName,
      newStatus: 'Pending',
      quantity: Number(adjustment.quantity),
      branch: adjustment.branchName,
      location: adjustment.locationName,
      reference: adjustment.reference,
      comments: `${adjustment.reason} · ${adjustment.explanation}`,
      source: 'Stock adjustment',
    })
    if (adjustment.decidedAt) {
      candidates.push({
        id: `adjustment-decision-${adjustment.id}`,
        dedupeKey: `adjustment:${adjustment.id}:decided`,
        occurredAt: adjustment.decidedAt,
        category: adjustment.status === 'rejected' ? 'Rejection' : 'Approval',
        action: `Stock adjustment ${adjustment.status}`,
        actor: adjustment.decidedByName ?? 'Not recorded',
        previousStatus: 'Pending',
        newStatus: adjustment.status,
        quantity: Number(adjustment.quantity),
        branch: adjustment.branchName,
        location: adjustment.locationName,
        reference: adjustment.reference,
        comments: [adjustment.decisionComments, adjustment.transactionReference].filter(Boolean).join(' · ') || null,
        source: 'Stock adjustment decision',
      })
    }
  }

  for (const request of requests) {
    candidates.push({
      id: `request-submitted-${request.id}`,
      dedupeKey: `request:${request.id}:submitted`,
      occurredAt: request.submittedAt,
      category: 'Requisition',
      action: 'Requisition submitted',
      actor: request.requesterName,
      newStatus: 'Pending Department Head',
      branch: request.branchName,
      department: request.departmentName,
      reference: request.reference,
      href: '/requests',
      comments: request.justification,
      source: 'Requisition',
    })
  }
  for (const approval of approvals) {
    candidates.push({
      id: `request-approval-${approval.id}`,
      dedupeKey: `request:${approval.requestId}:approval:${approval.level}`,
      occurredAt: approval.decidedAt,
      category: approval.decision === 'approved' ? 'Approval' : 'Rejection',
      action: `Requisition level ${approval.level} ${approval.decision}`,
      actor: approval.approverName,
      actorRole: approval.approverRole,
      previousStatus: approval.level === 1 ? 'Pending Department Head' : 'Pending Approving Authority',
      newStatus: approval.decision === 'rejected'
        ? 'Rejected'
        : approval.level === 1
          ? 'Pending Approving Authority'
          : 'Approved',
      reference: approval.reference,
      href: '/requests',
      comments: approval.comments || null,
      source: 'Requisition approval',
    })
  }

  for (const asset of relatedAssetEvents) {
    candidates.push({
      id: `asset-event-${asset.id}`,
      dedupeKey: `asset-event:${asset.id}`,
      occurredAt: asset.performedAt,
      category: 'Asset custody',
      action: `${asset.assetCode}: ${asset.eventType.replaceAll('_', ' ')}`,
      actor: asset.performedByName,
      previousStatus: asset.fromName,
      newStatus: asset.toName,
      branch: asset.branchName,
      department: asset.departmentName,
      location: asset.locationName,
      reference: asset.referenceId ?? asset.assetCode,
      href: `/assets/${asset.assetId}`,
      comments: [
        asset.details,
        asset.acknowledgementReference ? `Ack ${asset.acknowledgementReference}` : null,
        asset.conditionStatus ? `Condition ${asset.conditionStatus}` : null,
      ].filter(Boolean).join(' · ') || null,
      source: 'Asset event',
    })
  }

  for (const log of itemAudit) {
    candidates.push({
      id: `item-audit-${log.id}`,
      dedupeKey: `audit:item:${log.id}`,
      occurredAt: log.timestamp,
      category: 'Audit',
      action: `Item ${log.action.toLowerCase()}`,
      actor: log.username ?? 'system',
      previousStatus: jsonText(log.oldValue),
      newStatus: jsonText(log.newValue),
      reference: `AUDIT-${log.id}`,
      comments: log.ipAddress ? `IP ${log.ipAddress}` : null,
      source: 'Audit log',
    })
  }

  return finalize(candidates)
}

const ASSET_EVENT_AUDIT_ACTIONS = new Set([
  'CREATE',
  'UPDATE',
  'ACCESS',
  'ASSET_ASSIGNED',
  'ACKNOWLEDGEMENT_RECORDED',
  'ASSET_TRANSFER_REQUESTED',
  'ASSET_TRANSFER_APPROVED',
  'ASSET_TRANSFER_REJECTED',
  'ASSET_TRANSFER_COMPLETED',
  'ASSET_MAINTENANCE_REQUESTED',
  'ASSET_MAINTENANCE_ESCALATED',
  'ASSET_MAINTENANCE_APPROVED',
  'ASSET_MAINTENANCE_REJECTED',
  'ASSET_MAINTENANCE_UPDATED',
  'ASSET_LOSS_REPORTED',
  'ASSET_LOSS_INVESTIGATED',
  'ASSET_LOSS_DECIDED',
  'ASSET_DISPOSAL_REQUESTED',
  'ASSET_DISPOSAL_APPROVED',
  'ASSET_DISPOSAL_REJECTED',
  'ASSET_DISPOSAL_COMPLETED',
])

export async function assetTimeline(assetId: string): Promise<TimelineEntry[]> {
  const [events, givDocuments, financeDocuments, auditTrail] = await Promise.all([
    assetHistory(assetId),
    assetGivDocuments(assetId),
    assetFinanceDocuments(assetId),
    assetAuditTrail(assetId),
  ])

  const candidates: TimelineCandidate[] = []

  for (const event of events) {
    const dedupeKey =
      event.eventType === 'acknowledged' && event.referenceType === 'giv' && event.referenceId
        ? `giv-ack:${event.referenceId}`
        : event.eventType === 'assigned' && event.referenceType === 'giv' && event.referenceId
          ? `giv-issue:${event.referenceId}`
          : `asset-event:${event.id}`
    candidates.push({
      id: `asset-event-${event.id}`,
      dedupeKey,
      occurredAt: event.performedAt,
      category: event.eventType.includes('transfer')
        ? 'Transfer'
        : event.eventType.includes('maintenance')
          ? 'Maintenance'
          : event.eventType.includes('disposal') || event.eventType === 'disposed'
            ? 'Disposal'
            : event.eventType.includes('loss')
              ? 'Loss'
              : event.eventType.includes('acknowledg')
                ? 'Acknowledgement'
                : event.eventType.includes('assign') || event.eventType === 'assigned'
                  ? 'Assignment'
                  : event.eventType === 'returned'
                    ? 'Return'
                    : event.eventType === 'registered'
                      ? 'Registration'
                      : 'Asset event',
      action: event.eventType.replaceAll('_', ' '),
      actor: event.performedByName,
      previousStatus: event.fromName,
      newStatus: event.toName,
      branch: null,
      department: event.departmentName,
      location: event.locationName,
      reference: event.referenceId ?? event.acknowledgementReference,
      comments: [
        event.details,
        event.acknowledgementReference ? `Ack ${event.acknowledgementReference}` : null,
        event.conditionStatus ? `Condition ${event.conditionStatus}` : null,
      ].filter(Boolean).join(' · ') || null,
      source: 'Asset event',
    })
  }

  for (const giv of givDocuments) {
    candidates.push({
      id: `asset-giv-${giv.givId}`,
      dedupeKey: `giv-issue:${giv.givId}`,
      occurredAt: giv.issueDate,
      dateOnly: true,
      category: 'Issue',
      action: 'GIV issued',
      actor: giv.issuedByName,
      newStatus: 'Issued',
      quantity: Number(giv.quantity),
      reference: giv.givNumber,
      href: `/giv/${giv.givId}`,
      comments: giv.requestReference ? `Requisition ${giv.requestReference}` : 'Direct issue',
      source: 'GIV',
    })
    if (giv.acknowledgementReference) {
      candidates.push({
        id: `asset-giv-ack-${giv.givId}`,
        dedupeKey: `giv-ack:${giv.givId}`,
        occurredAt: giv.issueDate,
        dateOnly: true,
        category: 'Acknowledgement',
        action: 'Employee acknowledged receipt',
        actor: 'Receiving employee',
        previousStatus: 'Issued',
        newStatus: 'Acknowledged',
        quantity: Number(giv.receivedQuantity),
        reference: giv.givNumber,
        href: `/giv/${giv.givId}`,
        comments: `${giv.acknowledgementReference} · exact acknowledgement time not recorded in this view`,
        source: 'GIV acknowledgement',
      })
    }
  }

  for (const document of financeDocuments) {
    candidates.push({
      id: `finance-${document.kind}-${document.reference}`,
      dedupeKey: `finance:${document.kind}:${document.reference}`,
      occurredAt: document.date ?? '',
      dateOnly: true,
      category: 'Finance',
      action: document.kind,
      actor: 'Finance record',
      newStatus: document.status,
      quantity: document.amount == null ? null : Number(document.amount),
      reference: document.reference,
      comments: `${document.description ?? ''}${document.date ? '' : ' · date not recorded'} · exact time not recorded`,
      source: 'Finance subledger',
    })
  }

  for (const log of auditTrail) {
    if (ASSET_EVENT_AUDIT_ACTIONS.has(log.action)) continue
    candidates.push({
      id: `asset-audit-${log.id}`,
      dedupeKey: `audit:${log.entityType}:${log.id}`,
      occurredAt: log.timestamp,
      category: 'Audit',
      action: log.action.replaceAll('_', ' '),
      actor: log.username ?? 'system',
      previousStatus: jsonText(log.oldValue),
      newStatus: jsonText(log.newValue),
      reference: `${log.entityType} · ${log.entityId ?? '—'}`,
      comments: log.ipAddress ? `IP ${log.ipAddress}` : null,
      source: 'Audit log',
    })
  }

  return finalize(candidates)
}
