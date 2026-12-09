-- Fixed asset lifecycle, verification, clearance and delegation (Planning v2.3, 3.8–3.15)
-- Run once, after migration-consumables-workflows.sql.
--
-- The ALTER statement is intentionally one-shot: MySQL does not support
-- ADD COLUMN IF NOT EXISTS. Fresh installations should use db/schema.sql.

ALTER TABLE request_approvals
  ADD COLUMN delegated_from_user_id VARCHAR(64) NULL
    COMMENT 'Approver acting under a time-limited delegation' AFTER approver_role,
  ADD CONSTRAINT request_approvals_delegator_fk
    FOREIGN KEY (delegated_from_user_id) REFERENCES users (id);

CREATE TABLE IF NOT EXISTS fixed_assets (
  id                    VARCHAR(64) PRIMARY KEY,
  asset_code            VARCHAR(32) NOT NULL UNIQUE COMMENT 'Unique Asset ID, never reused',
  item_id               VARCHAR(64) NULL COMMENT 'Catalogue item this asset was received under',
  grv_id                VARCHAR(64) NULL COMMENT 'Receiving voucher that brought the asset in',
  name                  VARCHAR(180) NOT NULL,
  description           TEXT NULL,
  category              VARCHAR(120) NOT NULL,
  make_model            VARCHAR(180) NULL,
  serial_number         VARCHAR(120) NULL,
  acquisition_date      DATE NULL,
  acquisition_cost      DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  condition_status      ENUM('new', 'good', 'fair', 'poor', 'damaged') NOT NULL DEFAULT 'good',
  status                ENUM('in_stock', 'assigned', 'transfer_pending', 'under_maintenance',
                             'reported_missing', 'written_off_lost', 'disposed') NOT NULL DEFAULT 'in_stock',
  branch_id             VARCHAR(64) NOT NULL,
  department_id         VARCHAR(64) NULL,
  location_id           VARCHAR(64) NULL,
  custodian_user_id     VARCHAR(64) NULL,
  custodian_name        VARCHAR(120) NULL,
  notes                 VARCHAR(1000) NULL,
  created_by            VARCHAR(64) NOT NULL,
  created_at            DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at            DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (item_id) REFERENCES items (id),
  FOREIGN KEY (grv_id) REFERENCES goods_receiving_vouchers (id),
  FOREIGN KEY (branch_id) REFERENCES branches (id),
  FOREIGN KEY (department_id) REFERENCES departments (id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (custodian_user_id) REFERENCES users (id),
  FOREIGN KEY (created_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX fixed_assets_status_idx ON fixed_assets (status, asset_code);
CREATE INDEX fixed_assets_branch_idx ON fixed_assets (branch_id, status);
CREATE INDEX fixed_assets_custodian_idx ON fixed_assets (custodian_user_id);
CREATE INDEX fixed_assets_location_idx ON fixed_assets (location_id);
CREATE INDEX fixed_assets_department_idx ON fixed_assets (department_id);

CREATE TABLE IF NOT EXISTS asset_events (
  id                        BIGINT AUTO_INCREMENT PRIMARY KEY,
  asset_id                  VARCHAR(64) NOT NULL,
  event_type                VARCHAR(40) NOT NULL,
  from_user_id              VARCHAR(64) NULL,
  from_name                 VARCHAR(120) NULL,
  to_user_id                VARCHAR(64) NULL,
  to_name                   VARCHAR(120) NULL,
  to_employee_number        VARCHAR(60) NULL,
  department_id             VARCHAR(64) NULL,
  location_id               VARCHAR(64) NULL,
  condition_status          ENUM('new', 'good', 'fair', 'poor', 'damaged') NULL,
  acknowledgement_reference VARCHAR(255) NULL,
  reference_type            VARCHAR(40) NULL,
  reference_id              VARCHAR(64) NULL,
  details                   VARCHAR(1000) NULL,
  performed_by              VARCHAR(64) NOT NULL,
  performed_at              DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (asset_id) REFERENCES fixed_assets (id),
  FOREIGN KEY (from_user_id) REFERENCES users (id),
  FOREIGN KEY (to_user_id) REFERENCES users (id),
  FOREIGN KEY (department_id) REFERENCES departments (id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (performed_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX asset_events_asset_idx ON asset_events (asset_id, performed_at DESC);
CREATE INDEX asset_events_type_idx ON asset_events (event_type, performed_at DESC);

CREATE TABLE IF NOT EXISTS asset_transfers (
  id                        VARCHAR(64) PRIMARY KEY,
  reference                 VARCHAR(32) NOT NULL UNIQUE,
  asset_id                  VARCHAR(64) NOT NULL,
  from_user_id              VARCHAR(64) NULL,
  from_name                 VARCHAR(120) NULL,
  from_department_id        VARCHAR(64) NULL,
  to_user_id                VARCHAR(64) NOT NULL,
  to_name                   VARCHAR(120) NOT NULL,
  to_employee_number        VARCHAR(60) NULL,
  to_department_id          VARCHAR(64) NOT NULL,
  to_location_id            VARCHAR(64) NULL,
  reason                    VARCHAR(1000) NOT NULL,
  condition_before          ENUM('new', 'good', 'fair', 'poor', 'damaged') NOT NULL,
  condition_on_receipt      ENUM('new', 'good', 'fair', 'poor', 'damaged') NULL,
  status                    ENUM('pending_receiving_approval', 'approved', 'completed', 'rejected', 'cancelled') NOT NULL DEFAULT 'pending_receiving_approval',
  initiated_by              VARCHAR(64) NOT NULL,
  initiated_at              DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  receiving_approved_by     VARCHAR(64) NULL,
  receiving_approved_at     DATETIME(3) NULL,
  executed_by               VARCHAR(64) NULL,
  executed_at               DATETIME(3) NULL,
  received_by               VARCHAR(64) NULL,
  received_at               DATETIME(3) NULL,
  acknowledgement_reference VARCHAR(255) NULL,
  decision_comments         VARCHAR(1000) NOT NULL DEFAULT '',
  notes                     VARCHAR(1000) NULL,
  created_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (asset_id) REFERENCES fixed_assets (id),
  FOREIGN KEY (from_user_id) REFERENCES users (id),
  FOREIGN KEY (from_department_id) REFERENCES departments (id),
  FOREIGN KEY (to_user_id) REFERENCES users (id),
  FOREIGN KEY (to_department_id) REFERENCES departments (id),
  FOREIGN KEY (to_location_id) REFERENCES locations (id),
  FOREIGN KEY (initiated_by) REFERENCES users (id),
  FOREIGN KEY (receiving_approved_by) REFERENCES users (id),
  FOREIGN KEY (executed_by) REFERENCES users (id),
  FOREIGN KEY (received_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX asset_transfers_asset_idx ON asset_transfers (asset_id, initiated_at DESC);
CREATE INDEX asset_transfers_status_idx ON asset_transfers (status, initiated_at DESC);

CREATE TABLE IF NOT EXISTS asset_maintenance (
  id                        VARCHAR(64) PRIMARY KEY,
  reference                 VARCHAR(32) NOT NULL UNIQUE,
  asset_id                  VARCHAR(64) NOT NULL,
  reported_by               VARCHAR(64) NOT NULL,
  reported_at               DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  fault_description         TEXT NOT NULL,
  diagnosis                 TEXT NULL,
  route                     ENUM('internal', 'external', 'disposal') NULL,
  vendor                    VARCHAR(180) NULL,
  estimated_cost            DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  repair_cost               DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  approved_by               VARCHAR(64) NULL,
  approved_at               DATETIME(3) NULL,
  status                    ENUM('requested', 'pending_authority', 'approved', 'in_repair', 'repaired', 'returned', 'unrepairable', 'rejected') NOT NULL DEFAULT 'requested',
  final_condition           ENUM('new', 'good', 'fair', 'poor', 'damaged') NULL,
  scheduled_for             DATE NULL,
  completed_by              VARCHAR(64) NULL,
  completed_at              DATETIME(3) NULL,
  acknowledgement_reference VARCHAR(255) NULL,
  notes                     VARCHAR(1000) NULL,
  created_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (asset_id) REFERENCES fixed_assets (id),
  FOREIGN KEY (reported_by) REFERENCES users (id),
  FOREIGN KEY (approved_by) REFERENCES users (id),
  FOREIGN KEY (completed_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX asset_maintenance_asset_idx ON asset_maintenance (asset_id, reported_at DESC);
CREATE INDEX asset_maintenance_status_idx ON asset_maintenance (status, reported_at DESC);

CREATE TABLE IF NOT EXISTS asset_losses (
  id                        VARCHAR(64) PRIMARY KEY,
  reference                 VARCHAR(32) NOT NULL UNIQUE,
  asset_id                  VARCHAR(64) NOT NULL,
  loss_type                 ENUM('lost', 'missing', 'stolen') NOT NULL,
  reported_by               VARCHAR(64) NOT NULL,
  reported_at               DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  circumstances             TEXT NOT NULL,
  evidence_reference        VARCHAR(255) NULL,
  status                    ENUM('reported', 'investigating', 'recovered', 'written_off') NOT NULL DEFAULT 'reported',
  investigation_findings    TEXT NULL,
  responsible_party         VARCHAR(180) NULL,
  previous_status           VARCHAR(40) NULL,
  recovered_at              DATETIME(3) NULL,
  decided_by                VARCHAR(64) NULL,
  decided_at                DATETIME(3) NULL,
  decision_reference        VARCHAR(255) NULL,
  created_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (asset_id) REFERENCES fixed_assets (id),
  FOREIGN KEY (reported_by) REFERENCES users (id),
  FOREIGN KEY (decided_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX asset_losses_asset_idx ON asset_losses (asset_id, reported_at DESC);
CREATE INDEX asset_losses_status_idx ON asset_losses (status, reported_at DESC);

CREATE TABLE IF NOT EXISTS asset_disposals (
  id                        VARCHAR(64) PRIMARY KEY,
  reference                 VARCHAR(32) NOT NULL UNIQUE,
  asset_id                  VARCHAR(64) NOT NULL,
  reason                    VARCHAR(1000) NOT NULL,
  condition_notes           VARCHAR(1000) NULL,
  inspection_results        TEXT NULL,
  proposed_method           ENUM('sale', 'donation', 'scrap', 'recycling', 'other') NOT NULL,
  method                    ENUM('sale', 'donation', 'scrap', 'recycling', 'other') NULL,
  status                    ENUM('pending', 'approved', 'rejected', 'completed') NOT NULL DEFAULT 'pending',
  requested_by              VARCHAR(64) NOT NULL,
  requested_at              DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  decided_by                VARCHAR(64) NULL,
  decided_at                DATETIME(3) NULL,
  decision_comments         VARCHAR(1000) NOT NULL DEFAULT '',
  disposed_by               VARCHAR(64) NULL,
  disposed_at               DATETIME(3) NULL,
  evidence_reference        VARCHAR(255) NULL,
  created_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (asset_id) REFERENCES fixed_assets (id),
  FOREIGN KEY (requested_by) REFERENCES users (id),
  FOREIGN KEY (decided_by) REFERENCES users (id),
  FOREIGN KEY (disposed_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX asset_disposals_asset_idx ON asset_disposals (asset_id, requested_at DESC);
CREATE INDEX asset_disposals_status_idx ON asset_disposals (status, requested_at DESC);

CREATE TABLE IF NOT EXISTS verification_rounds (
  id            VARCHAR(64) PRIMARY KEY,
  reference     VARCHAR(32) NOT NULL UNIQUE,
  scope_type    ENUM('location', 'department', 'category') NOT NULL,
  scope_id      VARCHAR(64) NULL,
  scope_label   VARCHAR(180) NOT NULL,
  period_start  DATE NOT NULL,
  period_end    DATE NOT NULL,
  status        ENUM('draft', 'counting', 'reconciled', 'locked') NOT NULL DEFAULT 'draft',
  created_by    VARCHAR(64) NOT NULL,
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  reconciled_by VARCHAR(64) NULL,
  reconciled_at DATETIME(3) NULL,
  approved_by   VARCHAR(64) NULL,
  approved_at   DATETIME(3) NULL,
  notes         VARCHAR(1000) NULL,
  updated_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (created_by) REFERENCES users (id),
  FOREIGN KEY (reconciled_by) REFERENCES users (id),
  FOREIGN KEY (approved_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX verification_rounds_status_idx ON verification_rounds (status, period_end DESC);

CREATE TABLE IF NOT EXISTS verification_lines (
  id                VARCHAR(64) PRIMARY KEY,
  round_id          VARCHAR(64) NOT NULL,
  asset_id          VARCHAR(64) NULL,
  item_id           VARCHAR(64) NULL,
  location_id       VARCHAR(64) NULL,
  expected_quantity INT NOT NULL DEFAULT 1,
  counted_quantity  INT NULL,
  result            ENUM('pending', 'matched', 'variance', 'not_found', 'wrong_location') NOT NULL DEFAULT 'pending',
  notes             VARCHAR(1000) NULL,
  counted_by        VARCHAR(64) NULL,
  counted_at        DATETIME(3) NULL,
  adjustment_id     VARCHAR(64) NULL,
  FOREIGN KEY (round_id) REFERENCES verification_rounds (id) ON DELETE CASCADE,
  FOREIGN KEY (asset_id) REFERENCES fixed_assets (id),
  FOREIGN KEY (item_id) REFERENCES items (id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (counted_by) REFERENCES users (id),
  FOREIGN KEY (adjustment_id) REFERENCES stock_adjustments (id)
) ENGINE=InnoDB;

CREATE INDEX verification_lines_round_idx ON verification_lines (round_id, result);

CREATE TABLE IF NOT EXISTS clearances (
  id                        VARCHAR(64) PRIMARY KEY,
  reference                 VARCHAR(32) NOT NULL UNIQUE,
  kind                      ENUM('exit', 'department_transfer') NOT NULL,
  employee_user_id          VARCHAR(64) NULL,
  employee_name             VARCHAR(120) NOT NULL,
  employee_number           VARCHAR(60) NULL,
  department_id             VARCHAR(64) NOT NULL,
  new_department_id         VARCHAR(64) NULL,
  status                    ENUM('open', 'items_outstanding', 'cleared', 'not_cleared', 'completed') NOT NULL DEFAULT 'open',
  initiated_by              VARCHAR(64) NOT NULL,
  initiated_at              DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  completed_by              VARCHAR(64) NULL,
  completed_at              DATETIME(3) NULL,
  new_department_approved_by VARCHAR(64) NULL,
  new_department_approved_at DATETIME(3) NULL,
  evidence_reference        VARCHAR(255) NULL,
  notes                     VARCHAR(1000) NULL,
  created_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (employee_user_id) REFERENCES users (id),
  FOREIGN KEY (department_id) REFERENCES departments (id),
  FOREIGN KEY (new_department_id) REFERENCES departments (id),
  FOREIGN KEY (initiated_by) REFERENCES users (id),
  FOREIGN KEY (completed_by) REFERENCES users (id),
  FOREIGN KEY (new_department_approved_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX clearances_status_idx ON clearances (status, initiated_at DESC);
CREATE INDEX clearances_employee_idx ON clearances (employee_user_id, status);

CREATE TABLE IF NOT EXISTS clearance_items (
  id                VARCHAR(64) PRIMARY KEY,
  clearance_id      VARCHAR(64) NOT NULL,
  asset_id          VARCHAR(64) NULL,
  item_id           VARCHAR(64) NULL,
  expected_quantity INT NOT NULL DEFAULT 1,
  returned_quantity INT NOT NULL DEFAULT 0,
  decision          ENUM('pending', 'retained', 'returned') NOT NULL DEFAULT 'pending',
  status            ENUM('outstanding', 'returned', 'retained') NOT NULL DEFAULT 'outstanding',
  return_id         VARCHAR(64) NULL,
  notes             VARCHAR(1000) NULL,
  updated_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (clearance_id) REFERENCES clearances (id) ON DELETE CASCADE,
  FOREIGN KEY (asset_id) REFERENCES fixed_assets (id),
  FOREIGN KEY (item_id) REFERENCES items (id),
  FOREIGN KEY (return_id) REFERENCES item_returns (id)
) ENGINE=InnoDB;

CREATE INDEX clearance_items_clearance_idx ON clearance_items (clearance_id, status);

CREATE TABLE IF NOT EXISTS delegations (
  id                VARCHAR(64) PRIMARY KEY,
  delegator_user_id VARCHAR(64) NOT NULL,
  delegate_user_id  VARCHAR(64) NOT NULL,
  starts_on         DATE NOT NULL,
  ends_on           DATE NOT NULL,
  reason            VARCHAR(1000) NOT NULL,
  status            ENUM('active', 'revoked', 'expired') NOT NULL DEFAULT 'active',
  created_by        VARCHAR(64) NOT NULL,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  revoked_by        VARCHAR(64) NULL,
  revoked_at        DATETIME(3) NULL,
  CHECK (ends_on >= starts_on),
  FOREIGN KEY (delegator_user_id) REFERENCES users (id),
  FOREIGN KEY (delegate_user_id) REFERENCES users (id),
  FOREIGN KEY (created_by) REFERENCES users (id),
  FOREIGN KEY (revoked_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX delegations_delegate_idx ON delegations (delegate_user_id, status, ends_on);
CREATE INDEX delegations_delegator_idx ON delegations (delegator_user_id, status, ends_on);

DELIMITER $$

CREATE TRIGGER asset_events_no_update
  BEFORE UPDATE ON asset_events
  FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'asset_events is append-only';
END$$

CREATE TRIGGER asset_events_no_delete
  BEFORE DELETE ON asset_events
  FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'asset_events is append-only';
END$$

DELIMITER ;
