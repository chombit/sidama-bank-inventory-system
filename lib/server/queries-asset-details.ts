import 'server-only'
import { sql } from './db'

export interface AssetTransferHistoryRow {
  id: string
  reference: string
  status: string
  fromName: string | null
  toName: string
  toEmployeeNumber: string | null
  fromDepartmentName: string | null
  toDepartmentName: string
  toLocationName: string | null
  reason: string
  conditionBefore: string
  conditionOnReceipt: string | null
  initiatedByName: string
  initiatedAt: string
  receivingApprovedByName: string | null
  receivingApprovedAt: string | null
  executedByName: string | null
  executedAt: string | null
  receivedByName: string | null
  receivedAt: string | null
  acknowledgementReference: string | null
  decisionComments: string
  notes: string | null
}

export function assetTransferHistory(assetId: string) {
  return sql<AssetTransferHistoryRow>(
    `SELECT t.id, t.reference, t.status, fu.full_name AS \`fromName\`, t.to_name AS \`toName\`,
            t.to_employee_number AS \`toEmployeeNumber\`, fd.name AS \`fromDepartmentName\`,
            td.name AS \`toDepartmentName\`, tl.name AS \`toLocationName\`, t.reason,
            t.condition_before AS \`conditionBefore\`, t.condition_on_receipt AS \`conditionOnReceipt\`,
            iu.full_name AS \`initiatedByName\`, t.initiated_at AS \`initiatedAt\`,
            ra.full_name AS \`receivingApprovedByName\`, t.receiving_approved_at AS \`receivingApprovedAt\`,
            eu.full_name AS \`executedByName\`, t.executed_at AS \`executedAt\`,
            ru.full_name AS \`receivedByName\`, t.received_at AS \`receivedAt\`,
            t.acknowledgement_reference AS \`acknowledgementReference\`,
            t.decision_comments AS \`decisionComments\`, t.notes
     FROM asset_transfers t
     LEFT JOIN users fu ON fu.id = t.from_user_id
     JOIN users iu ON iu.id = t.initiated_by
     LEFT JOIN users ra ON ra.id = t.receiving_approved_by
     LEFT JOIN users eu ON eu.id = t.executed_by
     LEFT JOIN users ru ON ru.id = t.received_by
     LEFT JOIN departments fd ON fd.id = t.from_department_id
     JOIN departments td ON td.id = t.to_department_id
     LEFT JOIN locations tl ON tl.id = t.to_location_id
     WHERE t.asset_id = $1
     ORDER BY t.initiated_at DESC, t.id DESC`,
    [assetId],
  )
}

export interface AssetMaintenanceHistoryRow {
  id: string
  reference: string
  reportedByName: string
  reportedAt: string
  faultDescription: string
  diagnosis: string | null
  route: string | null
  vendor: string | null
  estimatedCost: number
  repairCost: number
  approvedByName: string | null
  approvedAt: string | null
  status: string
  finalCondition: string | null
  scheduledFor: string | null
  completedByName: string | null
  completedAt: string | null
  acknowledgementReference: string | null
  notes: string | null
}

export function assetMaintenanceHistory(assetId: string) {
  return sql<AssetMaintenanceHistoryRow>(
    `SELECT m.id, m.reference, ru.full_name AS \`reportedByName\`, m.reported_at AS \`reportedAt\`,
            m.fault_description AS \`faultDescription\`, m.diagnosis, m.route, m.vendor,
            m.estimated_cost AS \`estimatedCost\`, m.repair_cost AS \`repairCost\`,
            au.full_name AS \`approvedByName\`, m.approved_at AS \`approvedAt\`, m.status,
            m.final_condition AS \`finalCondition\`, m.scheduled_for AS \`scheduledFor\`,
            cu.full_name AS \`completedByName\`, m.completed_at AS \`completedAt\`,
            m.acknowledgement_reference AS \`acknowledgementReference\`, m.notes
     FROM asset_maintenance m
     JOIN users ru ON ru.id = m.reported_by
     LEFT JOIN users au ON au.id = m.approved_by
     LEFT JOIN users cu ON cu.id = m.completed_by
     WHERE m.asset_id = $1
     ORDER BY m.reported_at DESC, m.id DESC`,
    [assetId],
  )
}

export interface AssetDisposalHistoryRow {
  id: string
  reference: string
  reason: string
  conditionNotes: string | null
  inspectionResults: string | null
  proposedMethod: string
  method: string | null
  status: string
  requestedByName: string
  requestedAt: string
  decidedByName: string | null
  decidedAt: string | null
  decisionComments: string
  disposedByName: string | null
  disposedAt: string | null
  evidenceReference: string | null
}

export function assetDisposalHistory(assetId: string) {
  return sql<AssetDisposalHistoryRow>(
    `SELECT d.id, d.reference, d.reason, d.condition_notes AS \`conditionNotes\`,
            d.inspection_results AS \`inspectionResults\`, d.proposed_method AS \`proposedMethod\`,
            d.method, d.status, ru.full_name AS \`requestedByName\`, d.requested_at AS \`requestedAt\`,
            du.full_name AS \`decidedByName\`, d.decided_at AS \`decidedAt\`,
            d.decision_comments AS \`decisionComments\`, xu.full_name AS \`disposedByName\`,
            d.disposed_at AS \`disposedAt\`, d.evidence_reference AS \`evidenceReference\`
     FROM asset_disposals d
     JOIN users ru ON ru.id = d.requested_by
     LEFT JOIN users du ON du.id = d.decided_by
     LEFT JOIN users xu ON xu.id = d.disposed_by
     WHERE d.asset_id = $1
     ORDER BY d.requested_at DESC, d.id DESC`,
    [assetId],
  )
}

export interface AssetLossHistoryRow {
  id: string
  reference: string
  lossType: string
  reportedByName: string
  reportedAt: string
  circumstances: string
  evidenceReference: string | null
  status: string
  investigationFindings: string | null
  responsibleParty: string | null
  previousStatus: string | null
  recoveredAt: string | null
  decidedByName: string | null
  decidedAt: string | null
  decisionReference: string | null
}

export function assetLossHistory(assetId: string) {
  return sql<AssetLossHistoryRow>(
    `SELECT l.id, l.reference, l.loss_type AS \`lossType\`, ru.full_name AS \`reportedByName\`,
            l.reported_at AS \`reportedAt\`, l.circumstances, l.evidence_reference AS \`evidenceReference\`,
            l.status, l.investigation_findings AS \`investigationFindings\`,
            l.responsible_party AS \`responsibleParty\`, l.previous_status AS \`previousStatus\`,
            l.recovered_at AS \`recoveredAt\`, du.full_name AS \`decidedByName\`,
            l.decided_at AS \`decidedAt\`, l.decision_reference AS \`decisionReference\`
     FROM asset_losses l
     JOIN users ru ON ru.id = l.reported_by
     LEFT JOIN users du ON du.id = l.decided_by
     WHERE l.asset_id = $1
     ORDER BY l.reported_at DESC, l.id DESC`,
    [assetId],
  )
}

export interface AssetAuditRow {
  id: string
  userId: string | null
  username: string | null
  action: string
  entityType: string
  entityId: string | null
  oldValue: unknown
  newValue: unknown
  ipAddress: string | null
  timestamp: string
}

export function assetAuditTrail(assetId: string) {
  return sql<AssetAuditRow>(
    `SELECT a.id, a.user_id AS \`userId\`, a.username, a.action,
            a.entity_type AS \`entityType\`, a.entity_id AS \`entityId\`,
            a.old_value AS \`oldValue\`, a.new_value AS \`newValue\`,
            a.ip_address AS \`ipAddress\`, a.timestamp
     FROM audit_logs a
     WHERE (a.entity_type = 'fixed_asset' AND a.entity_id = $1)
        OR (a.entity_type = 'asset_transfer' AND a.entity_id IN (SELECT id FROM asset_transfers WHERE asset_id = $1))
        OR (a.entity_type = 'asset_maintenance' AND a.entity_id IN (SELECT id FROM asset_maintenance WHERE asset_id = $1))
        OR (a.entity_type = 'asset_disposal' AND a.entity_id IN (SELECT id FROM asset_disposals WHERE asset_id = $1))
        OR (a.entity_type = 'asset_loss' AND a.entity_id IN (SELECT id FROM asset_losses WHERE asset_id = $1))
     ORDER BY a.timestamp DESC, a.id DESC`,
    [assetId],
  )
}

export interface AssetGivDocumentRow {
  givId: string
  givNumber: string
  issueDate: string
  requestReference: string | null
  quantity: number
  serialNumbers: unknown
  acknowledgementReference: string | null
  receivedQuantity: number
  issuedByName: string
}

export function assetGivDocuments(assetId: string) {
  return sql<AssetGivDocumentRow>(
    `SELECT g.id AS \`givId\`, g.giv_number AS \`givNumber\`, g.issue_date AS \`issueDate\`,
            r.reference AS \`requestReference\`, gi.quantity, gi.serial_numbers AS \`serialNumbers\`,
            g.acknowledgement_reference AS \`acknowledgementReference\`,
            gi.received_quantity AS \`receivedQuantity\`, u.full_name AS \`issuedByName\`
     FROM giv_items gi
     JOIN goods_issue_vouchers g ON g.id = gi.giv_id
     JOIN users u ON u.id = g.issued_by
     LEFT JOIN item_requests r ON r.id = g.request_id
     WHERE gi.fixed_asset_id = $1
     ORDER BY g.issue_date DESC, g.id DESC`,
    [assetId],
  )
}

export interface AssetFinanceDocumentRow {
  kind: string
  reference: string
  status: string
  amount: number | null
  date: string | null
  description: string | null
}

export function assetFinanceDocuments(assetId: string) {
  return sql<AssetFinanceDocumentRow>(
    `SELECT 'Financial profile' AS kind, p.policy_id AS reference, p.status,
            p.capitalized_cost AS amount, p.capitalization_date AS date,
            fp.name AS description
     FROM asset_financial_profiles p
     LEFT JOIN finance_policies fp ON fp.id = p.policy_id
     WHERE p.asset_id = $1
     UNION ALL
     SELECT 'Subledger transaction', t.id,
            CONCAT(t.transaction_type, ' / ', t.gl_status),
            t.amount, t.effective_date, t.description
     FROM asset_financial_transactions t
     WHERE t.asset_id = $1
     ORDER BY date DESC, reference`,
    [assetId],
  )
}

export interface AssetSerialRow {
  id: string
  serialNumber: string
  status: string
  currentLocationId: string | null
  currentLocationName: string | null
  currentUserId: string | null
  currentUserName: string | null
  issueDate: string | null
  grvId: string | null
  givId: string | null
  notes: string | null
}

export function assetSerialRecords(assetId: string) {
  return sql<AssetSerialRow>(
    `SELECT s.id, s.serial_number AS \`serialNumber\`, s.status,
            s.current_location_id AS \`currentLocationId\`, l.name AS \`currentLocationName\`,
            s.current_user_id AS \`currentUserId\`, u.full_name AS \`currentUserName\`,
            s.issue_date AS \`issueDate\`, s.grv_id AS \`grvId\`, s.giv_id AS \`givId\`, s.notes
     FROM item_serial_numbers s
     LEFT JOIN locations l ON l.id = s.current_location_id
     LEFT JOIN users u ON u.id = s.current_user_id
     WHERE s.item_id = (SELECT item_id FROM fixed_assets WHERE id = $1)
       AND s.serial_number = (SELECT serial_number FROM fixed_assets WHERE id = $1)
     ORDER BY s.id`,
    [assetId],
  )
}
