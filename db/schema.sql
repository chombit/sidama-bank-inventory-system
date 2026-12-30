-- Sidama Bank Inventory & Asset Management System
-- MySQL 8+ / MariaDB (XAMPP) schema (foundation: identity, organisation, items, stock balances, audit)
--
-- Optional bootstrap (uncomment if the database does not exist yet):
-- CREATE DATABASE IF NOT EXISTS sidama_iam CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- USE sidama_iam;

SET NAMES utf8mb4;

CREATE TABLE roles (
  id           VARCHAR(64) PRIMARY KEY,
  name         VARCHAR(120) NOT NULL UNIQUE,
  description  TEXT,
  permissions  JSON NOT NULL,
  role_type    ENUM('builtin','custom') NOT NULL DEFAULT 'builtin',
  status       ENUM('active','archived') NOT NULL DEFAULT 'active',
  version      INT NOT NULL DEFAULT 1,
  created_by   VARCHAR(64) NULL,
  updated_by   VARCHAR(64) NULL,
  archived_by  VARCHAR(64) NULL,
  archived_at  DATETIME(3) NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;

CREATE TABLE branches (
  id          VARCHAR(64) PRIMARY KEY,
  name        VARCHAR(120) NOT NULL,
  code        VARCHAR(20) NOT NULL UNIQUE,
  status      ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;

CREATE TABLE departments (
  id          VARCHAR(64) PRIMARY KEY,
  name        VARCHAR(120) NOT NULL,
  branch_id   VARCHAR(64) NOT NULL,
  status      ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  created_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE (branch_id, name),
  FOREIGN KEY (branch_id) REFERENCES branches (id)
) ENGINE=InnoDB;

CREATE TABLE users (
  id                     VARCHAR(64) PRIMARY KEY,
  full_name              VARCHAR(150) NOT NULL,
  username               VARCHAR(64) NOT NULL UNIQUE,
  email                  VARCHAR(255) NOT NULL UNIQUE,
  password_hash          VARCHAR(255) NOT NULL,
  role_id                VARCHAR(64) NOT NULL,
  branch_id              VARCHAR(64) NOT NULL,
  department_id          VARCHAR(64) NULL,
  status                 ENUM('active', 'inactive', 'locked') NOT NULL DEFAULT 'active',
  failed_login_attempts  INT NOT NULL DEFAULT 0,
  locked_until           DATETIME(3) NULL,
  last_login_at          DATETIME(3) NULL,
  created_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (role_id) REFERENCES roles (id),
  FOREIGN KEY (branch_id) REFERENCES branches (id),
  FOREIGN KEY (department_id) REFERENCES departments (id)
) ENGINE=InnoDB;

CREATE INDEX users_branch_idx ON users (branch_id);

CREATE TABLE role_change_requests (
  id                    VARCHAR(64) PRIMARY KEY,
  request_type          ENUM('role_create','role_edit','user_role_assign','role_archive') NOT NULL,
  status                ENUM('pending','approved','rejected','withdrawn') NOT NULL DEFAULT 'pending',
  target_role_id        VARCHAR(64) NULL,
  target_role_name      VARCHAR(120) NULL,
  target_role_status    ENUM('active','archived') NULL,
  target_user_id        VARCHAR(64) NULL,
  target_user_name      VARCHAR(150) NULL,
  target_user_status    ENUM('active','inactive','locked') NULL,
  requested_by          VARCHAR(64) NOT NULL,
  requested_by_name     VARCHAR(150) NOT NULL,
  requested_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  business_reason       VARCHAR(2000) NOT NULL,
  previous_state        JSON NULL,
  proposed_state        JSON NOT NULL,
  base_version          INT NULL,
  decided_by            VARCHAR(64) NULL,
  decided_by_name       VARCHAR(150) NULL,
  decided_at            DATETIME(3) NULL,
  decision_comment      VARCHAR(2000) NULL,
  applied_at            DATETIME(3) NULL,
  created_at            DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at            DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (target_role_id) REFERENCES roles (id),
  FOREIGN KEY (target_user_id) REFERENCES users (id),
  FOREIGN KEY (requested_by) REFERENCES users (id),
  FOREIGN KEY (decided_by) REFERENCES users (id),
  CHECK (char_length(trim(business_reason)) >= 10)
) ENGINE=InnoDB;

CREATE INDEX role_change_requests_status_idx ON role_change_requests (status, requested_at DESC);
CREATE INDEX role_change_requests_target_role_idx ON role_change_requests (target_role_id, status);
CREATE INDEX role_change_requests_target_user_idx ON role_change_requests (target_user_id, status);

CREATE TABLE role_change_history (
  id            BIGINT AUTO_INCREMENT PRIMARY KEY,
  request_id    VARCHAR(64) NOT NULL,
  action        ENUM('CREATED','APPROVED','REJECTED','WITHDRAWN','APPLIED') NOT NULL,
  actor_user_id VARCHAR(64) NULL,
  actor_name    VARCHAR(150) NULL,
  comment       VARCHAR(2000) NULL,
  snapshot      JSON NOT NULL,
  acted_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (request_id) REFERENCES role_change_requests (id),
  FOREIGN KEY (actor_user_id) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX role_change_history_request_idx ON role_change_history (request_id, acted_at);

CREATE TABLE locations (
  id                 VARCHAR(64) PRIMARY KEY,
  name               VARCHAR(120) NOT NULL,
  type               ENUM('warehouse', 'store', 'storage_location') NOT NULL,
  branch_id          VARCHAR(64) NOT NULL,
  custodian_user_id  VARCHAR(64) NULL,
  status             ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  created_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (branch_id) REFERENCES branches (id),
  FOREIGN KEY (custodian_user_id) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX locations_branch_idx ON locations (branch_id);
CREATE INDEX locations_custodian_idx ON locations (custodian_user_id);

CREATE TABLE suppliers (
  id              VARCHAR(64) PRIMARY KEY,
  name            VARCHAR(180) NOT NULL,
  tin_number      VARCHAR(20) NULL COMMENT 'Tax Identification Number',
  contact_person  VARCHAR(120) NULL,
  phone           VARCHAR(20) NULL,
  email           VARCHAR(120) NULL,
  address         TEXT NULL,
  status          ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE (name)
) ENGINE=InnoDB;

CREATE TABLE items (
  id                   VARCHAR(64) PRIMARY KEY,
  item_code            VARCHAR(20) NOT NULL UNIQUE,
  name                 VARCHAR(180) NOT NULL,
  description          TEXT NULL,
  category             VARCHAR(80) NOT NULL,
  unit_of_measurement  VARCHAR(40) NOT NULL,
  item_type            ENUM('consumable', 'fixed_asset') NOT NULL,
  unit_cost            DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  minimum_stock_level  INT NOT NULL DEFAULT 0,
  maximum_stock_level  INT NOT NULL DEFAULT 0,
  reorder_point        INT NOT NULL DEFAULT 0,
  status               ENUM('active', 'inactive') NOT NULL DEFAULT 'active',
  default_supplier_id  VARCHAR(64) NULL COMMENT 'Default/preferred supplier',
  has_serial_numbers   TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Track individual serial numbers',
  created_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CHECK (minimum_stock_level >= 0),
  CHECK (maximum_stock_level >= 0),
  CHECK (reorder_point >= 0),
  CHECK (maximum_stock_level = 0 OR maximum_stock_level >= minimum_stock_level),
  FOREIGN KEY (default_supplier_id) REFERENCES suppliers (id)
) ENGINE=InnoDB;

-- Purchase invoice (ግዥ ደረሰኝ) recorded before goods are received.
CREATE TABLE purchase_receipts (
  id                    VARCHAR(64) PRIMARY KEY,
  receipt_number        VARCHAR(32) NOT NULL UNIQUE COMMENT 'ግዥ ደረሰኝ ቁጥር',
  supplier_id           VARCHAR(64) NOT NULL,
  purchase_date         DATE NOT NULL COMMENT 'የግዥ ቀን',
  total_before_vat      DECIMAL(14,2) NOT NULL COMMENT 'ጠቅላላ ዋጋ ከቫት በፊት',
  vat_amount            DECIMAL(14,2) NOT NULL DEFAULT 0.00 COMMENT 'ቫት መጠን (15%)',
  total_with_vat        DECIMAL(14,2) NOT NULL COMMENT 'ጠቅላላ ዋጋ ከነ ቫት',
  payment_status        ENUM('pending', 'partial', 'paid') NOT NULL DEFAULT 'pending',
  notes                 TEXT NULL,
  created_by            VARCHAR(64) NOT NULL,
  created_at            DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at            DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (supplier_id) REFERENCES suppliers (id),
  FOREIGN KEY (created_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX purchase_receipts_date_idx ON purchase_receipts (purchase_date DESC);
CREATE INDEX purchase_receipts_supplier_idx ON purchase_receipts (supplier_id);

CREATE TABLE purchase_receipt_items (
  id                    BIGINT AUTO_INCREMENT PRIMARY KEY,
  receipt_id            VARCHAR(64) NOT NULL,
  item_id               VARCHAR(64) NOT NULL,
  quantity              INT NOT NULL,
  unit_price            DECIMAL(12,2) NOT NULL COMMENT 'ያንዱ ዋጋ',
  line_total_before_vat DECIMAL(14,2) NOT NULL COMMENT 'ጠቅላላ ዋጋ',
  vat_amount            DECIMAL(14,2) NOT NULL COMMENT 'ቫት',
  line_total_with_vat   DECIMAL(14,2) NOT NULL COMMENT 'ጠ/ከነ ቫት',
  serial_numbers        JSON NULL COMMENT 'Array of serial numbers for fixed assets',
  CHECK (quantity > 0),
  CHECK (unit_price >= 0),
  FOREIGN KEY (receipt_id) REFERENCES purchase_receipts (id),
  FOREIGN KEY (item_id) REFERENCES items (id)
) ENGINE=InnoDB;

CREATE INDEX purchase_receipt_items_receipt_idx ON purchase_receipt_items (receipt_id);

-- Goods Receiving Voucher (ገቢ ደረሰኝ)
CREATE TABLE goods_receiving_vouchers (
  id                 VARCHAR(64) PRIMARY KEY,
  grv_number         VARCHAR(32) NOT NULL UNIQUE COMMENT 'ገቢ ደረሰኝ ቁጥር',
  receipt_id         VARCHAR(64) NULL COMMENT 'Related purchase receipt',
  receipt_reference  VARCHAR(64) NULL COMMENT 'Typed purchase receipt / invoice reference',
  supplier_id        VARCHAR(64) NULL COMMENT 'Matched supplier master record, when one exists',
  supplier_name      VARCHAR(180) NULL COMMENT 'Supplier name captured on receipt',
  received_date      DATE NOT NULL COMMENT 'የገባበት ቀን',
  location_id        VARCHAR(64) NOT NULL COMMENT 'Storage location where goods were received',
  received_by        VARCHAR(64) NOT NULL,
  inspected_by       VARCHAR(64) NULL,
  inspection_notes   TEXT NULL COMMENT 'ምርመራ',
  status             ENUM('pending', 'inspected', 'accepted', 'rejected') NOT NULL DEFAULT 'pending',
  created_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (receipt_id) REFERENCES purchase_receipts (id),
  FOREIGN KEY (supplier_id) REFERENCES suppliers (id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (received_by) REFERENCES users (id),
  FOREIGN KEY (inspected_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX grv_date_idx ON goods_receiving_vouchers (received_date DESC);
CREATE INDEX grv_location_idx ON goods_receiving_vouchers (location_id);
CREATE INDEX grv_supplier_idx ON goods_receiving_vouchers (supplier_id);

CREATE TABLE grv_items (
  id              BIGINT AUTO_INCREMENT PRIMARY KEY,
  grv_id          VARCHAR(64) NOT NULL,
  item_id         VARCHAR(64) NOT NULL,
  quantity        INT NOT NULL,
  unit_of_measurement VARCHAR(40) NULL COMMENT 'Unit used on this receiving line (independent of catalogue unit)',
  serial_numbers  JSON NULL COMMENT 'ተ/ቁ - Array of serial numbers',
  condition_notes TEXT NULL COMMENT 'Item condition on receipt',
  CHECK (quantity > 0),
  FOREIGN KEY (grv_id) REFERENCES goods_receiving_vouchers (id),
  FOREIGN KEY (item_id) REFERENCES items (id)
) ENGINE=InnoDB;

CREATE INDEX grv_items_grv_idx ON grv_items (grv_id);

-- Stock is held per item per location; available = on hand - reserved
CREATE TABLE stock_balances (
  id                  VARCHAR(64) PRIMARY KEY,
  item_id             VARCHAR(64) NOT NULL,
  location_id         VARCHAR(64) NOT NULL,
  on_hand_quantity    INT NOT NULL DEFAULT 0,
  reserved_quantity   INT NOT NULL DEFAULT 0,
  available_quantity  INT GENERATED ALWAYS AS (on_hand_quantity - reserved_quantity) STORED,
  updated_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE (item_id, location_id),
  CHECK (on_hand_quantity >= 0),
  CHECK (reserved_quantity >= 0),
  CHECK (reserved_quantity <= on_hand_quantity),
  FOREIGN KEY (item_id) REFERENCES items (id),
  FOREIGN KEY (location_id) REFERENCES locations (id)
) ENGINE=InnoDB;

-- Requisition workflow header: one request can contain several catalogue or unlisted lines.
CREATE TABLE item_requests (
  id                       VARCHAR(64) PRIMARY KEY,
  reference                VARCHAR(32) NOT NULL UNIQUE,
  requester_id             VARCHAR(64) NOT NULL,
  department_id            VARCHAR(64) NULL,
  branch_id                VARCHAR(64) NOT NULL,
  urgency                  ENUM('normal', 'urgent') NOT NULL DEFAULT 'normal',
  justification            TEXT NOT NULL,
  needed_by                DATE NOT NULL,
  delivery_location_id     VARCHAR(64) NULL,
  status                   ENUM('pending_first', 'pending_second', 'approved', 'partially_issued', 'issued', 'rejected', 'cancelled') NOT NULL DEFAULT 'pending_first',
  required_approval_levels TINYINT NOT NULL DEFAULT 1,
  total_estimated_cost     DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  submitted_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at               DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CHECK (required_approval_levels IN (1, 2)),
  CHECK (total_estimated_cost >= 0),
  FOREIGN KEY (requester_id) REFERENCES users (id),
  FOREIGN KEY (department_id) REFERENCES departments (id),
  FOREIGN KEY (branch_id) REFERENCES branches (id),
  FOREIGN KEY (delivery_location_id) REFERENCES locations (id)
) ENGINE=InnoDB;

CREATE INDEX item_requests_status_idx ON item_requests (status, branch_id);
CREATE INDEX item_requests_requester_idx ON item_requests (requester_id, submitted_at DESC);

-- Each line is either a catalogue item (item_id set, stock-backed) or an unlisted
-- item recorded from free text. Unlisted lines are not issued from stock.
CREATE TABLE item_request_lines (
  id                        VARCHAR(64) PRIMARY KEY,
  request_id                VARCHAR(64) NOT NULL,
  line_number               INT NOT NULL,
  item_id                   VARCHAR(64) NULL,
  item_name                 VARCHAR(180) NOT NULL,
  description               TEXT NULL,
  unit_of_measurement       VARCHAR(40) NOT NULL DEFAULT 'Unit',
  item_type                 ENUM('consumable', 'fixed_asset') NULL,
  quantity                  INT NOT NULL,
  issued_quantity           INT NOT NULL DEFAULT 0,
  cancelled_quantity        INT NOT NULL DEFAULT 0,
  cancellation_reason       VARCHAR(1000) NULL,
  unit_cost                 DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  estimated_cost            DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  requires_stock            TINYINT(1) NOT NULL DEFAULT 1,
  already_ordered_reference VARCHAR(64) NULL,
  created_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE (request_id, line_number),
  CHECK (quantity > 0),
  CHECK (issued_quantity >= 0),
  CHECK (cancelled_quantity >= 0),
  CHECK (issued_quantity + cancelled_quantity <= quantity),
  CHECK (unit_cost >= 0),
  CHECK (estimated_cost >= 0),
  FOREIGN KEY (request_id) REFERENCES item_requests (id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items (id)
) ENGINE=InnoDB;

CREATE INDEX item_request_lines_request_idx ON item_request_lines (request_id);
CREATE INDEX item_request_lines_item_idx ON item_request_lines (item_id);

-- Decisions are append-only evidence for the audit trail.
CREATE TABLE request_approvals (
  id            BIGINT AUTO_INCREMENT PRIMARY KEY,
  request_id    VARCHAR(64) NOT NULL,
  level         TINYINT NOT NULL,
  approver_id   VARCHAR(64) NOT NULL,
  approver_role VARCHAR(64) NOT NULL,
  delegated_from_user_id VARCHAR(64) NULL COMMENT 'Approver acting under a time-limited delegation',
  decision      ENUM('approved', 'rejected') NOT NULL,
  comments      VARCHAR(1000) NOT NULL DEFAULT '',
  decided_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (request_id, level),
  CHECK (level IN (1, 2)),
  FOREIGN KEY (request_id) REFERENCES item_requests (id),
  FOREIGN KEY (approver_id) REFERENCES users (id),
  FOREIGN KEY (delegated_from_user_id) REFERENCES users (id)
) ENGINE=InnoDB;

-- Fulfillment evidence: one row per stock issue against an approved request.
CREATE TABLE request_fulfillments (
  id              BIGINT AUTO_INCREMENT PRIMARY KEY,
  request_id      VARCHAR(64) NOT NULL,
  line_id         VARCHAR(64) NULL,
  giv_id          VARCHAR(64) NULL COMMENT 'Goods issue voucher produced for this delivery',
  reference       VARCHAR(32) NOT NULL UNIQUE,
  location_id     VARCHAR(64) NOT NULL,
  quantity_issued INT NOT NULL,
  issued_by       VARCHAR(64) NOT NULL,
  issued_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  note            VARCHAR(1000) NOT NULL DEFAULT '',
  acknowledgement_reference VARCHAR(255) NULL COMMENT 'Signed acknowledgement form reference or upload path',
  CHECK (quantity_issued > 0),
  FOREIGN KEY (request_id) REFERENCES item_requests (id),
  FOREIGN KEY (line_id) REFERENCES item_request_lines (id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (issued_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX request_fulfillments_request_idx ON request_fulfillments (request_id, issued_at);
CREATE INDEX request_fulfillments_line_idx ON request_fulfillments (line_id);

-- In-app notifications for low stock, outstanding balances, unlisted receipts and approvals.
CREATE TABLE notifications (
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

-- Stock adjustments and write-offs. Every decrease or increase is posted to the
-- append-only stock ledger only after the required approval (3.6).
CREATE TABLE stock_adjustments (
  id                 VARCHAR(64) PRIMARY KEY,
  reference          VARCHAR(32) NOT NULL UNIQUE,
  item_id            VARCHAR(64) NOT NULL,
  location_id        VARCHAR(64) NOT NULL,
  direction          ENUM('increase', 'decrease') NOT NULL,
  reason             ENUM('damage', 'loss', 'expiry', 'counting_error', 'other') NOT NULL,
  quantity           INT NOT NULL,
  explanation        TEXT NOT NULL,
  evidence_reference VARCHAR(255) NULL COMMENT 'Evidence document reference or upload path',
  status             ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  requested_by       VARCHAR(64) NOT NULL,
  requested_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  decided_by         VARCHAR(64) NULL,
  decided_at         DATETIME(3) NULL,
  decision_comments  VARCHAR(1000) NOT NULL DEFAULT '',
  transaction_reference VARCHAR(32) NULL COMMENT 'Ledger reference once posted',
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

-- Item returns (3.7). Serviceable returns are posted back to stock; damaged or
-- unserviceable returns stay under inspection and are not available for issue.
CREATE TABLE item_returns (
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
  evidence_reference  VARCHAR(255) NULL COMMENT 'Signed return acknowledgement reference or upload path',
  inspection_notes    VARCHAR(1000) NULL,
  returned_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  transaction_reference VARCHAR(32) NULL COMMENT 'Ledger reference when returned to stock',
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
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

-- Goods Issue Voucher (ወጪ ደረሰኝ)
CREATE TABLE goods_issue_vouchers (
  id               VARCHAR(64) PRIMARY KEY,
  giv_number       VARCHAR(32) NOT NULL UNIQUE COMMENT 'ወጪ ደረሰኝ ቁጥር',
  request_id       VARCHAR(64) NULL COMMENT 'Related item request if applicable',
  issue_date       DATE NOT NULL COMMENT 'የወጣበት ቀን',
  location_id      VARCHAR(64) NOT NULL COMMENT 'Source location',
  department_id    VARCHAR(64) NULL COMMENT 'ያወጣው ክፍል',
  issued_to_user   VARCHAR(64) NULL COMMENT 'ያወጣው ሰው',
  issued_to_name   VARCHAR(120) NULL COMMENT 'Name if not a system user',
  issued_by        VARCHAR(64) NOT NULL,
  purpose          VARCHAR(500) NULL,
  acknowledgement_reference VARCHAR(255) NULL COMMENT 'Signed acknowledgement form reference or upload path',
  acknowledged_by  VARCHAR(64) NULL COMMENT 'Employee who confirmed actual receipt',
  acknowledged_at  DATETIME(3) NULL,
  received_quantity INT NULL COMMENT 'Total quantity actually received',
  created_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (request_id) REFERENCES item_requests (id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (department_id) REFERENCES departments (id),
  FOREIGN KEY (issued_to_user) REFERENCES users (id),
  FOREIGN KEY (issued_by) REFERENCES users (id),
  FOREIGN KEY (acknowledged_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX giv_date_idx ON goods_issue_vouchers (issue_date DESC);
CREATE INDEX giv_location_idx ON goods_issue_vouchers (location_id);
CREATE INDEX giv_department_idx ON goods_issue_vouchers (department_id);

CREATE TABLE giv_items (
  id              BIGINT AUTO_INCREMENT PRIMARY KEY,
  giv_id          VARCHAR(64) NOT NULL,
  item_id         VARCHAR(64) NOT NULL,
  quantity        INT NOT NULL,
  serial_numbers  JSON NULL COMMENT 'Serial numbers being issued',
  received_quantity INT NOT NULL DEFAULT 0 COMMENT 'Quantity confirmed received by the employee',
  fixed_asset_id  VARCHAR(64) NULL COMMENT 'Fixed asset whose custody this line records',
  CHECK (quantity > 0),
  CHECK (received_quantity >= 0 AND received_quantity <= quantity),
  FOREIGN KEY (giv_id) REFERENCES goods_issue_vouchers (id),
  FOREIGN KEY (item_id) REFERENCES items (id)
) ENGINE=InnoDB;

CREATE INDEX giv_items_giv_idx ON giv_items (giv_id);
CREATE INDEX giv_items_asset_idx ON giv_items (fixed_asset_id);

-- Fulfillments are append-only; the acknowledgement itself is recorded on the GIV
-- that was produced for the delivery and read through this link.
ALTER TABLE request_fulfillments
  ADD CONSTRAINT request_fulfillments_giv_fk
  FOREIGN KEY (giv_id) REFERENCES goods_issue_vouchers (id);

-- Individual serial numbers for tracked fixed assets.
CREATE TABLE item_serial_numbers (
  id                  BIGINT AUTO_INCREMENT PRIMARY KEY,
  serial_number       VARCHAR(100) NOT NULL COMMENT 'ተ/ቁ',
  item_id             VARCHAR(64) NOT NULL,
  current_location_id VARCHAR(64) NULL,
  current_user_id     VARCHAR(64) NULL COMMENT 'Assigned to user',
  status              ENUM('in_stock', 'issued', 'maintenance', 'retired', 'lost') NOT NULL DEFAULT 'in_stock',
  received_date       DATE NULL,
  issue_date          DATE NULL,
  grv_id              VARCHAR(64) NULL,
  giv_id              VARCHAR(64) NULL,
  notes               TEXT NULL,
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE (serial_number, item_id),
  FOREIGN KEY (item_id) REFERENCES items (id),
  FOREIGN KEY (current_location_id) REFERENCES locations (id),
  FOREIGN KEY (current_user_id) REFERENCES users (id),
  FOREIGN KEY (grv_id) REFERENCES goods_receiving_vouchers (id),
  FOREIGN KEY (giv_id) REFERENCES goods_issue_vouchers (id)
) ENGINE=InnoDB;

CREATE INDEX serial_numbers_item_idx ON item_serial_numbers (item_id, status);
CREATE INDEX serial_numbers_location_idx ON item_serial_numbers (current_location_id);
CREATE INDEX serial_numbers_user_idx ON item_serial_numbers (current_user_id);

-- Append-only stock movement ledger. Request issues are the first supported type;
-- the remaining types are reserved for receipts, transfers and stock adjustments.
CREATE TABLE stock_transactions (
  id                 BIGINT AUTO_INCREMENT PRIMARY KEY,
  reference          VARCHAR(32) NOT NULL UNIQUE,
  transaction_type   ENUM('REQUEST_ISSUE', 'RECEIPT', 'RETURN', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT', 'STOCKTAKE') NOT NULL,
  direction          ENUM('in', 'out') NOT NULL,
  item_id            VARCHAR(64) NOT NULL,
  location_id        VARCHAR(64) NOT NULL,
  quantity           INT NOT NULL,
  balance_after      INT NOT NULL,
  related_request_id VARCHAR(64) NULL,
  grv_id             VARCHAR(64) NULL COMMENT 'Related Goods Receiving Voucher',
  giv_id             VARCHAR(64) NULL COMMENT 'Related Goods Issue Voucher',
  performed_by       VARCHAR(64) NOT NULL,
  performed_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  note               VARCHAR(1000) NOT NULL DEFAULT '',
  CHECK (quantity > 0),
  CHECK (balance_after >= 0),
  FOREIGN KEY (item_id) REFERENCES items (id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (related_request_id) REFERENCES item_requests (id),
  FOREIGN KEY (grv_id) REFERENCES goods_receiving_vouchers (id),
  FOREIGN KEY (giv_id) REFERENCES goods_issue_vouchers (id),
  FOREIGN KEY (performed_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX stock_transactions_item_idx ON stock_transactions (item_id, performed_at DESC);
CREATE INDEX stock_transactions_location_idx ON stock_transactions (location_id, performed_at DESC);
CREATE INDEX stock_transactions_request_idx ON stock_transactions (related_request_id);

-- Human-readable stock ledger combining item, location, voucher and actor.
CREATE OR REPLACE VIEW stock_transaction_details AS
SELECT
  st.id,
  st.reference,
  st.transaction_type,
  st.direction,
  i.item_code,
  i.name AS item_name,
  l.name AS location_name,
  b.name AS branch_name,
  st.quantity,
  st.balance_after AS remaining_balance,
  u.full_name AS performed_by_name,
  st.performed_at,
  COALESCE(grv.grv_number, '') AS grv_number,
  COALESCE(giv.giv_number, '') AS giv_number,
  st.note AS remarks
FROM stock_transactions st
JOIN items i ON i.id = st.item_id
JOIN locations l ON l.id = st.location_id
JOIN branches b ON b.id = l.branch_id
JOIN users u ON u.id = st.performed_by
LEFT JOIN goods_receiving_vouchers grv ON grv.id = st.grv_id
LEFT JOIN goods_issue_vouchers giv ON giv.id = st.giv_id
ORDER BY st.performed_at DESC;

-- ---------------------------------------------------------------------------
-- Fixed assets, custody, transfers, maintenance, loss and disposal (3.8–3.12)
-- ---------------------------------------------------------------------------
CREATE TABLE fixed_assets (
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
                             'reported_missing', 'written_off_lost', 'disposed',
                             'pending_acknowledgement') NOT NULL DEFAULT 'in_stock',
  branch_id             VARCHAR(64) NOT NULL,
  department_id         VARCHAR(64) NULL,
  location_id           VARCHAR(64) NULL,
  custodian_user_id     VARCHAR(64) NULL,
  custodian_name        VARCHAR(120) NULL,
  custody_assigned_by   VARCHAR(64) NULL COMMENT 'Officer who placed the asset in pending custody',
  custody_assigned_at   DATETIME(3) NULL,
  custody_assignment_reason VARCHAR(1000) NULL,
  custody_assignment_reference VARCHAR(255) NULL,
  custody_acknowledged_by VARCHAR(64) NULL COMMENT 'Employee who personally acknowledged receipt',
  custody_acknowledged_at DATETIME(3) NULL,
  custody_acknowledgement_reference VARCHAR(255) NULL,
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
  FOREIGN KEY (custody_assigned_by) REFERENCES users (id),
  FOREIGN KEY (custody_acknowledged_by) REFERENCES users (id),
  FOREIGN KEY (created_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX fixed_assets_status_idx ON fixed_assets (status, asset_code);
CREATE INDEX fixed_assets_branch_idx ON fixed_assets (branch_id, status);
CREATE INDEX fixed_assets_custodian_idx ON fixed_assets (custodian_user_id);
CREATE INDEX fixed_assets_location_idx ON fixed_assets (location_id);
CREATE INDEX fixed_assets_department_idx ON fixed_assets (department_id);

-- GIV lines may record the specific fixed asset whose custody was issued.
ALTER TABLE giv_items
  ADD CONSTRAINT giv_items_fixed_asset_fk
  FOREIGN KEY (fixed_asset_id) REFERENCES fixed_assets (id);

-- Append-only custody and lifecycle history for every fixed asset.
CREATE TABLE asset_events (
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

CREATE TABLE asset_transfers (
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

CREATE TABLE asset_maintenance (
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

CREATE TABLE asset_losses (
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

CREATE TABLE asset_disposals (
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

-- ---------------------------------------------------------------------------
-- Physical verification, clearance and department transfer (3.13–3.15)
-- ---------------------------------------------------------------------------
CREATE TABLE verification_rounds (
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

CREATE TABLE verification_lines (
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

CREATE TABLE clearances (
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

CREATE TABLE clearance_items (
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

-- Time-limited approval delegation (3.2). Only the System Administrator creates
-- these on written instruction; every use is recorded on the approval row.
CREATE TABLE delegations (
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

CREATE TABLE sessions (
  id                VARCHAR(64) PRIMARY KEY,
  token_hash        VARCHAR(64) NOT NULL UNIQUE,
  user_id           VARCHAR(64) NOT NULL,
  ip_address        VARCHAR(64) NULL,
  user_agent        VARCHAR(255) NULL,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_activity_at  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  expires_at        DATETIME(3) NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX sessions_user_idx ON sessions (user_id);

-- Append-only audit trail
CREATE TABLE audit_logs (
  id           BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id      VARCHAR(64) NULL,
  username     VARCHAR(64) NULL,
  action       VARCHAR(64) NOT NULL,
  entity_type  VARCHAR(64) NOT NULL,
  entity_id    VARCHAR(64) NULL,
  old_value    JSON NULL,
  new_value    JSON NULL,
  ip_address   VARCHAR(64) NULL,
  timestamp    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (user_id) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX audit_logs_timestamp_idx ON audit_logs (timestamp DESC);
CREATE INDEX audit_logs_user_idx ON audit_logs (user_id);
CREATE INDEX audit_logs_entity_idx ON audit_logs (entity_type, entity_id);

DELIMITER $$

CREATE TRIGGER audit_logs_no_update
  BEFORE UPDATE ON audit_logs
  FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs is append-only';
END$$

CREATE TRIGGER audit_logs_no_delete
  BEFORE DELETE ON audit_logs
  FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_logs is append-only';
END$$

CREATE TRIGGER request_approvals_no_update
  BEFORE UPDATE ON request_approvals
  FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'request_approvals is append-only';
END$$

CREATE TRIGGER request_approvals_no_delete
  BEFORE DELETE ON request_approvals
  FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'request_approvals is append-only';
END$$

CREATE TRIGGER request_fulfillments_no_update
  BEFORE UPDATE ON request_fulfillments
  FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'request_fulfillments is append-only';
END$$

CREATE TRIGGER request_fulfillments_no_delete
  BEFORE DELETE ON request_fulfillments
  FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'request_fulfillments is append-only';
END$$

CREATE TRIGGER stock_transactions_no_update
  BEFORE UPDATE ON stock_transactions
  FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'stock_transactions is append-only';
END$$

CREATE TRIGGER stock_transactions_no_delete
  BEFORE DELETE ON stock_transactions
  FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'stock_transactions is append-only';
END$$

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
