-- Consumables workflows (Planning & Design v2.3 sections 3.3–3.7)
-- Run once, after migration-request-lines.sql and migration-role-model.sql.
--
-- Adds:
--   * outstanding-balance cancellation on request lines (3.3)
--   * signed acknowledgement reference on fulfillments and GIVs (3.2 / 3.3)
--   * stock adjustments and write-offs (3.6)
--   * item returns and inspection outcomes (3.7)
--   * in-app notifications for low stock and outstanding balances (3.3 / 3.5)
--
-- The ALTER statements below are intentionally one-shot: MySQL does not support
-- ADD COLUMN IF NOT EXISTS. Fresh installations should use db/schema.sql instead.

ALTER TABLE item_request_lines
  ADD COLUMN cancelled_quantity INT NOT NULL DEFAULT 0 AFTER issued_quantity,
  ADD COLUMN cancellation_reason VARCHAR(1000) NULL AFTER cancelled_quantity;

ALTER TABLE request_fulfillments
  ADD COLUMN giv_id VARCHAR(64) NULL
    COMMENT 'Goods issue voucher produced for this delivery'
    AFTER line_id,
  ADD COLUMN acknowledgement_reference VARCHAR(255) NULL
    COMMENT 'Signed acknowledgement form reference or upload path'
    AFTER note;

ALTER TABLE request_fulfillments
  ADD CONSTRAINT request_fulfillments_giv_fk
  FOREIGN KEY (giv_id) REFERENCES goods_issue_vouchers (id);

ALTER TABLE goods_issue_vouchers
  ADD COLUMN acknowledgement_reference VARCHAR(255) NULL
    COMMENT 'Signed acknowledgement form reference or upload path'
    AFTER purpose;

ALTER TABLE stock_transactions
  MODIFY COLUMN transaction_type
    ENUM('REQUEST_ISSUE', 'RECEIPT', 'RETURN', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT', 'STOCKTAKE') NOT NULL;

CREATE TABLE IF NOT EXISTS notifications (
  id           VARCHAR(64) PRIMARY KEY,
  user_id      VARCHAR(64) NOT NULL,
  type         VARCHAR(64) NOT NULL,
  title        VARCHAR(180) NOT NULL,
  body         VARCHAR(1000) NOT NULL,
  entity_type  VARCHAR(64) NULL,
  entity_id    VARCHAR(64) NULL,
  read_at      DATETIME(3) NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX notifications_user_idx ON notifications (user_id, read_at, created_at DESC);
CREATE INDEX notifications_entity_idx ON notifications (entity_type, entity_id);

CREATE TABLE IF NOT EXISTS stock_adjustments (
  id                 VARCHAR(64) PRIMARY KEY,
  reference          VARCHAR(32) NOT NULL UNIQUE,
  item_id            VARCHAR(64) NOT NULL,
  location_id        VARCHAR(64) NOT NULL,
  direction          ENUM('increase', 'decrease') NOT NULL,
  reason             ENUM('damage', 'loss', 'expiry', 'counting_error', 'other') NOT NULL,
  quantity           INT NOT NULL,
  explanation        TEXT NOT NULL,
  evidence_reference VARCHAR(255) NULL,
  status             ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  requested_by       VARCHAR(64) NOT NULL,
  requested_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  decided_by         VARCHAR(64) NULL,
  decided_at         DATETIME(3) NULL,
  decision_comments  VARCHAR(1000) NOT NULL DEFAULT '',
  transaction_reference VARCHAR(32) NULL,
  created_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CHECK (quantity > 0),
  FOREIGN KEY (item_id) REFERENCES items (id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (requested_by) REFERENCES users (id),
  FOREIGN KEY (decided_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX stock_adjustments_status_idx ON stock_adjustments (status, requested_at DESC);
CREATE INDEX stock_adjustments_location_idx ON stock_adjustments (location_id, requested_at DESC);
CREATE INDEX stock_adjustments_item_idx ON stock_adjustments (item_id, requested_at DESC);

CREATE TABLE IF NOT EXISTS item_returns (
  id                  VARCHAR(64) PRIMARY KEY,
  reference           VARCHAR(32) NOT NULL UNIQUE,
  request_id          VARCHAR(64) NULL,
  item_id             VARCHAR(64) NOT NULL,
  location_id         VARCHAR(64) NOT NULL,
  quantity            INT NOT NULL,
  reason              ENUM('unused', 'damaged', 'resignation', 'department_transfer', 'other') NOT NULL,
  item_condition      ENUM('serviceable', 'damaged', 'unserviceable') NOT NULL,
  outcome             ENUM('restock', 'inspection', 'repair', 'disposal') NOT NULL,
  status              ENUM('restocked', 'under_inspection', 'sent_for_repair', 'proposed_disposal') NOT NULL,
  returning_user_id   VARCHAR(64) NULL,
  returning_name      VARCHAR(120) NOT NULL,
  received_by         VARCHAR(64) NOT NULL,
  evidence_reference  VARCHAR(255) NULL,
  inspection_notes    VARCHAR(1000) NULL,
  returned_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  transaction_reference VARCHAR(32) NULL,
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CHECK (quantity > 0),
  FOREIGN KEY (request_id) REFERENCES item_requests (id),
  FOREIGN KEY (item_id) REFERENCES items (id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (returning_user_id) REFERENCES users (id),
  FOREIGN KEY (received_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX item_returns_status_idx ON item_returns (status, returned_at DESC);
CREATE INDEX item_returns_location_idx ON item_returns (location_id, returned_at DESC);
CREATE INDEX item_returns_item_idx ON item_returns (item_id, returned_at DESC);

-- Grant the Approving Authority the new approval permission while keeping the
-- separation-of-duties rules already enforced by migration-role-model.sql.
UPDATE roles
SET permissions = JSON_ARRAY(
  'dashboard.view','branches.view','departments.view','locations.view','items.view','stock.view',
  'requests.view','requests.approve','purchases.view','grv.view','assets.view',
  'adjustments.view','adjustments.approve','returns.view','reports.view','reports.export',
  'notifications.view','delegations.manage','scope.all_branches'
)
WHERE id = 'approving_authority';
