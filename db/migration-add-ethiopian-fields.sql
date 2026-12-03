-- Migration: Add Ethiopian inventory tracking fields
-- Adds: Suppliers, Serial Numbers, VAT tracking, GRV/GIV references, Purchase invoices
-- Run this after schema.sql and seed.sql

SET NAMES utf8mb4;

-- 1. Add Suppliers table
CREATE TABLE IF NOT EXISTS suppliers (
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

-- 2. Add Purchase Orders / Receipts table (ግዥ ደረሰኝ)
CREATE TABLE IF NOT EXISTS purchase_receipts (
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

-- 3. Add Purchase Receipt Line Items
CREATE TABLE IF NOT EXISTS purchase_receipt_items (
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

-- 4. Add Goods Receiving Vouchers (GRV) table (ገቢ ደረሰኝ)
CREATE TABLE IF NOT EXISTS goods_receiving_vouchers (
  id                 VARCHAR(64) PRIMARY KEY,
  grv_number         VARCHAR(32) NOT NULL UNIQUE COMMENT 'ገቢ ደረሰኝ ቁጥር',
  receipt_id         VARCHAR(64) NULL COMMENT 'Related purchase receipt',
  received_date      DATE NOT NULL COMMENT 'የገባበት ቀን',
  location_id        VARCHAR(64) NOT NULL COMMENT 'Storage location where goods were received',
  received_by        VARCHAR(64) NOT NULL,
  inspected_by       VARCHAR(64) NULL,
  inspection_notes   TEXT NULL COMMENT 'ምርመራ',
  status             ENUM('pending', 'inspected', 'accepted', 'rejected') NOT NULL DEFAULT 'pending',
  created_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at         DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (receipt_id) REFERENCES purchase_receipts (id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (received_by) REFERENCES users (id),
  FOREIGN KEY (inspected_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX grv_date_idx ON goods_receiving_vouchers (received_date DESC);
CREATE INDEX grv_location_idx ON goods_receiving_vouchers (location_id);

-- 5. Add GRV Line Items
CREATE TABLE IF NOT EXISTS grv_items (
  id              BIGINT AUTO_INCREMENT PRIMARY KEY,
  grv_id          VARCHAR(64) NOT NULL,
  item_id         VARCHAR(64) NOT NULL,
  quantity        INT NOT NULL,
  serial_numbers  JSON NULL COMMENT 'ተ/ቁ - Array of serial numbers',
  condition_notes TEXT NULL COMMENT 'Item condition on receipt',
  CHECK (quantity > 0),
  FOREIGN KEY (grv_id) REFERENCES goods_receiving_vouchers (id),
  FOREIGN KEY (item_id) REFERENCES items (id)
) ENGINE=InnoDB;

CREATE INDEX grv_items_grv_idx ON grv_items (grv_id);

-- 6. Add Goods Issue Vouchers (GIV) table (ወጪ ደረሰኝ)
CREATE TABLE IF NOT EXISTS goods_issue_vouchers (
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
  created_at       DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (request_id) REFERENCES item_requests (id),
  FOREIGN KEY (location_id) REFERENCES locations (id),
  FOREIGN KEY (department_id) REFERENCES departments (id),
  FOREIGN KEY (issued_to_user) REFERENCES users (id),
  FOREIGN KEY (issued_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE INDEX giv_date_idx ON goods_issue_vouchers (issue_date DESC);
CREATE INDEX giv_location_idx ON goods_issue_vouchers (location_id);
CREATE INDEX giv_department_idx ON goods_issue_vouchers (department_id);

-- 7. Add GIV Line Items
CREATE TABLE IF NOT EXISTS giv_items (
  id              BIGINT AUTO_INCREMENT PRIMARY KEY,
  giv_id          VARCHAR(64) NOT NULL,
  item_id         VARCHAR(64) NOT NULL,
  quantity        INT NOT NULL,
  serial_numbers  JSON NULL COMMENT 'Serial numbers being issued',
  CHECK (quantity > 0),
  FOREIGN KEY (giv_id) REFERENCES goods_issue_vouchers (id),
  FOREIGN KEY (item_id) REFERENCES items (id)
) ENGINE=InnoDB;

CREATE INDEX giv_items_giv_idx ON giv_items (giv_id);

-- 8. Enhance items table with supplier default
ALTER TABLE items 
  ADD COLUMN default_supplier_id VARCHAR(64) NULL COMMENT 'Default/preferred supplier' AFTER status,
  ADD COLUMN has_serial_numbers BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'Track individual serial numbers' AFTER default_supplier_id,
  ADD FOREIGN KEY (default_supplier_id) REFERENCES suppliers (id);

-- 9. Enhance stock_transactions to reference GRV/GIV
ALTER TABLE stock_transactions
  ADD COLUMN grv_id VARCHAR(64) NULL COMMENT 'Related Goods Receiving Voucher' AFTER related_request_id,
  ADD COLUMN giv_id VARCHAR(64) NULL COMMENT 'Related Goods Issue Voucher' AFTER grv_id,
  ADD FOREIGN KEY (grv_id) REFERENCES goods_receiving_vouchers (id),
  ADD FOREIGN KEY (giv_id) REFERENCES goods_issue_vouchers (id);

-- 10. Add serial number tracking table
CREATE TABLE IF NOT EXISTS item_serial_numbers (
  id              BIGINT AUTO_INCREMENT PRIMARY KEY,
  serial_number   VARCHAR(100) NOT NULL COMMENT 'ተ/ቁ',
  item_id         VARCHAR(64) NOT NULL,
  current_location_id VARCHAR(64) NULL,
  current_user_id VARCHAR(64) NULL COMMENT 'Assigned to user',
  status          ENUM('in_stock', 'issued', 'maintenance', 'retired', 'lost') NOT NULL DEFAULT 'in_stock',
  received_date   DATE NULL,
  issue_date      DATE NULL,
  grv_id          VARCHAR(64) NULL,
  giv_id          VARCHAR(64) NULL,
  notes           TEXT NULL,
  created_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at      DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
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

-- 11. Add view for complete stock transaction history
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

COMMIT;
