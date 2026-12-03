-- Sidama Bank Inventory & Asset Management System
-- MySQL 8+ schema (foundation: identity, organisation, items, stock balances, audit)
--
-- Optional bootstrap (uncomment if the database does not exist yet):
-- CREATE DATABASE IF NOT EXISTS sidama_iam CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
-- USE sidama_iam;

SET NAMES utf8mb4;

CREATE TABLE roles (
  id           VARCHAR(64) PRIMARY KEY,
  name         VARCHAR(120) NOT NULL UNIQUE,
  description  TEXT,
  permissions  JSON NOT NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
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
  created_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CHECK (minimum_stock_level >= 0),
  CHECK (maximum_stock_level >= 0),
  CHECK (reorder_point >= 0),
  CHECK (maximum_stock_level = 0 OR maximum_stock_level >= minimum_stock_level)
) ENGINE=InnoDB;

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

-- Requisition workflow: requester -> level 1 (department/branch) -> optional level 2 (Facility Management)
CREATE TABLE item_requests (
  id                       VARCHAR(64) PRIMARY KEY,
  reference                VARCHAR(32) NOT NULL UNIQUE,
  requester_id             VARCHAR(64) NOT NULL,
  department_id            VARCHAR(64) NULL,
  branch_id                VARCHAR(64) NOT NULL,
  item_id                  VARCHAR(64) NOT NULL,
  quantity                 INT NOT NULL,
  unit_cost                DECIMAL(12,2) NOT NULL,
  estimated_cost           DECIMAL(14,2) NOT NULL,
  urgency                  ENUM('normal', 'urgent') NOT NULL DEFAULT 'normal',
  justification            TEXT NOT NULL,
  needed_by                DATE NOT NULL,
  delivery_location_id     VARCHAR(64) NULL,
  status                   ENUM('pending_first', 'pending_second', 'approved', 'partially_issued', 'issued', 'rejected', 'cancelled') NOT NULL DEFAULT 'pending_first',
  required_approval_levels TINYINT NOT NULL DEFAULT 1,
  submitted_at             DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at               DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CHECK (quantity > 0),
  CHECK (unit_cost >= 0),
  CHECK (required_approval_levels IN (1, 2)),
  FOREIGN KEY (requester_id) REFERENCES users (id),
  FOREIGN KEY (department_id) REFERENCES departments (id),
  FOREIGN KEY (branch_id) REFERENCES branches (id),
  FOREIGN KEY (item_id) REFERENCES items (id),
  FOREIGN KEY (delivery_location_id) REFERENCES locations (id)
) ENGINE=InnoDB;

CREATE INDEX item_requests_status_idx ON item_requests (status, branch_id);
CREATE INDEX item_requests_requester_idx ON item_requests (requester_id, submitted_at DESC);

-- Decisions are append-only evidence for the audit trail.
CREATE TABLE request_approvals (
  id            BIGINT AUTO_INCREMENT PRIMARY KEY,
  request_id    VARCHAR(64) NOT NULL,
  level         TINYINT NOT NULL,
  approver_id   VARCHAR(64) NOT NULL,
  approver_role VARCHAR(64) NOT NULL,
  decision      ENUM('approved', 'rejected') NOT NULL,
  comments      VARCHAR(1000) NOT NULL DEFAULT '',
  decided_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE (request_id, level),
  CHECK (level IN (1, 2)),
  FOREIGN KEY (request_id) REFERENCES item_requests (id),
  FOREIGN KEY (approver_id) REFERENCES users (id)
) ENGINE=InnoDB;

-- Fulfillment evidence: one row per stock issue against an approved request.
CREATE TABLE request_fulfillments (
  id              BIGINT AUTO_INCREMENT PRIMARY KEY,
  request_id      VARCHAR(64) NOT NULL,
  reference       VARCHAR(32) NOT NULL UNIQUE,
  location_id     VARCHAR(64) NOT NULL,
  quantity_issued INT NOT NULL,
  issued_by       VARCHAR(64) NOT NULL,
  issued_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  note            VARCHAR(1000) NOT NULL DEFAULT '',
  CHECK (quantity_issued > 0),
  FOREIGN KEY (request_id) REFERENCES item_requests (id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (issued_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX request_fulfillments_request_idx ON request_fulfillments (request_id, issued_at);

-- Append-only stock movement ledger. Request issues are the first supported type;
-- the remaining types are reserved for receipts, transfers and stock adjustments.
CREATE TABLE stock_transactions (
  id                 BIGINT AUTO_INCREMENT PRIMARY KEY,
  reference          VARCHAR(32) NOT NULL UNIQUE,
  transaction_type   ENUM('REQUEST_ISSUE', 'RECEIPT', 'TRANSFER_IN', 'TRANSFER_OUT', 'ADJUSTMENT', 'STOCKTAKE') NOT NULL,
  direction          ENUM('in', 'out') NOT NULL,
  item_id            VARCHAR(64) NOT NULL,
  location_id        VARCHAR(64) NOT NULL,
  quantity           INT NOT NULL,
  balance_after      INT NOT NULL,
  related_request_id VARCHAR(64) NULL,
  performed_by       VARCHAR(64) NOT NULL,
  performed_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  note               VARCHAR(1000) NOT NULL DEFAULT '',
  CHECK (quantity > 0),
  CHECK (balance_after >= 0),
  FOREIGN KEY (item_id) REFERENCES items (id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (related_request_id) REFERENCES item_requests (id),
  FOREIGN KEY (performed_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX stock_transactions_item_idx ON stock_transactions (item_id, performed_at DESC);
CREATE INDEX stock_transactions_location_idx ON stock_transactions (location_id, performed_at DESC);
CREATE INDEX stock_transactions_request_idx ON stock_transactions (related_request_id);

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

DELIMITER ;
