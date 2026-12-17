-- Integrated returns, repair, disposal, clearance and financial asset lifecycle.
-- Forward-only migration for MariaDB 10.4 (local development database only).
--
-- Apply after migration-assets-lifecycle.sql and migration-rbac-governance.sql.
-- The procedures make column/index additions repeatable; data backfills are
-- guarded with WHERE clauses so a retry does not duplicate history.

DELIMITER $$

DROP PROCEDURE IF EXISTS iams_add_column$$
CREATE PROCEDURE iams_add_column(IN p_table VARCHAR(64), IN p_column VARCHAR(64), IN p_definition TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = p_table AND COLUMN_NAME = p_column
  ) THEN
    SET @ddl = CONCAT('ALTER TABLE `', p_table, '` ADD COLUMN `', p_column, '` ', p_definition);
    PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
  END IF;
END$$

DROP PROCEDURE IF EXISTS iams_add_index$$
CREATE PROCEDURE iams_add_index(IN p_table VARCHAR(64), IN p_index VARCHAR(64), IN p_definition TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = p_table AND INDEX_NAME = p_index
  ) THEN
    SET @ddl = CONCAT('ALTER TABLE `', p_table, '` ADD ', p_definition);
    PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
  END IF;
END$$

DROP PROCEDURE IF EXISTS iams_grant_permission$$
CREATE PROCEDURE iams_grant_permission(IN p_role VARCHAR(64), IN p_permission VARCHAR(80))
BEGIN
  IF EXISTS (SELECT 1 FROM roles WHERE id = p_role)
     AND JSON_SEARCH((SELECT permissions FROM roles WHERE id = p_role), 'one', p_permission) IS NULL THEN
    UPDATE roles SET permissions = JSON_ARRAY_APPEND(permissions, '$', p_permission), updated_at = CURRENT_TIMESTAMP(3)
    WHERE id = p_role;
  END IF;
END$$

DELIMITER ;

-- ---------------------------------------------------------------------------
-- 1. Return request workflow on the existing item_returns table
-- ---------------------------------------------------------------------------

ALTER TABLE item_returns MODIFY COLUMN received_by VARCHAR(64) NULL;
ALTER TABLE item_returns MODIFY COLUMN outcome ENUM('restock','inspection','repair','disposal') NOT NULL DEFAULT 'inspection';
ALTER TABLE item_returns MODIFY COLUMN status ENUM(
  'pending_department_approval','returned_for_correction','rejected','approved','received',
  'under_inspection','partially_resolved','restocked','returned_to_store','under_repair',
  'repaired_pending_inspection','proposed_disposal','awaiting_disposal_approval',
  'awaiting_disposal_execution','disposed','closed','cancelled','sent_for_repair'
) NOT NULL DEFAULT 'pending_department_approval';

CALL iams_add_column('item_returns', 'return_type', "ENUM('consumable','fixed_asset') NOT NULL DEFAULT 'consumable' AFTER reference");
CALL iams_add_column('item_returns', 'giv_id', "VARCHAR(64) NULL AFTER request_id");
CALL iams_add_column('item_returns', 'giv_item_id', "BIGINT NULL AFTER giv_id");
CALL iams_add_column('item_returns', 'asset_id', "VARCHAR(64) NULL AFTER giv_item_id");
CALL iams_add_column('item_returns', 'branch_id', "VARCHAR(64) NULL AFTER asset_id");
CALL iams_add_column('item_returns', 'department_id', "VARCHAR(64) NULL AFTER branch_id");
CALL iams_add_column('item_returns', 'requested_by', "VARCHAR(64) NULL AFTER department_id");
CALL iams_add_column('item_returns', 'requested_at', "DATETIME(3) NULL AFTER requested_by");
CALL iams_add_column('item_returns', 'requested_quantity', "INT NOT NULL DEFAULT 0 AFTER quantity");
CALL iams_add_column('item_returns', 'received_quantity', "INT NOT NULL DEFAULT 0 AFTER requested_quantity");
CALL iams_add_column('item_returns', 'accepted_quantity', "INT NOT NULL DEFAULT 0 AFTER received_quantity");
CALL iams_add_column('item_returns', 'restocked_quantity', "INT NOT NULL DEFAULT 0 AFTER accepted_quantity");
CALL iams_add_column('item_returns', 'repair_quantity', "INT NOT NULL DEFAULT 0 AFTER restocked_quantity");
CALL iams_add_column('item_returns', 'disposal_quantity', "INT NOT NULL DEFAULT 0 AFTER repair_quantity");
CALL iams_add_column('item_returns', 'disposed_quantity', "INT NOT NULL DEFAULT 0 AFTER disposal_quantity");
CALL iams_add_column('item_returns', 'department_approved_by', "VARCHAR(64) NULL AFTER received_by");
CALL iams_add_column('item_returns', 'department_approved_at', "DATETIME(3) NULL AFTER department_approved_by");
CALL iams_add_column('item_returns', 'department_comments', "VARCHAR(1000) NULL AFTER department_approved_at");
CALL iams_add_column('item_returns', 'received_at', "DATETIME(3) NULL AFTER returned_at");
CALL iams_add_column('item_returns', 'inspection_date', "DATE NULL AFTER received_at");
CALL iams_add_column('item_returns', 'inspector_user_id', "VARCHAR(64) NULL AFTER inspection_date");
CALL iams_add_column('item_returns', 'damage_description', "VARCHAR(2000) NULL AFTER inspector_user_id");
CALL iams_add_column('item_returns', 'recommended_action', "VARCHAR(40) NULL AFTER damage_description");
CALL iams_add_column('item_returns', 'inspection_evidence_reference', "VARCHAR(255) NULL AFTER recommended_action");
CALL iams_add_column('item_returns', 'resolution', "ENUM('pending','restocked','returned_to_store','repair','disposal','mixed','closed') NOT NULL DEFAULT 'pending' AFTER status");
CALL iams_add_column('item_returns', 'repair_id', "VARCHAR(64) NULL AFTER resolution");
CALL iams_add_column('item_returns', 'disposal_id', "VARCHAR(64) NULL AFTER repair_id");
CALL iams_add_column('item_returns', 'closed_by', "VARCHAR(64) NULL AFTER disposal_id");
CALL iams_add_column('item_returns', 'closed_at', "DATETIME(3) NULL AFTER closed_by");
CALL iams_add_column('item_returns', 'legacy_record', "TINYINT(1) NOT NULL DEFAULT 0 AFTER closed_at");

-- One open return per GIV line and per fixed asset. NULL keys allow history.
CALL iams_add_column('item_returns', 'open_giv_item_key', "BIGINT AS (CASE WHEN status IN ('pending_department_approval','returned_for_correction','approved','received','under_inspection','partially_resolved','under_repair','repaired_pending_inspection','proposed_disposal','awaiting_disposal_approval','awaiting_disposal_execution') THEN giv_item_id ELSE NULL END) STORED");
CALL iams_add_column('item_returns', 'open_asset_key', "VARCHAR(64) AS (CASE WHEN status IN ('pending_department_approval','returned_for_correction','approved','received','under_inspection','partially_resolved','under_repair','repaired_pending_inspection','proposed_disposal','awaiting_disposal_approval','awaiting_disposal_execution') THEN asset_id ELSE NULL END) STORED");

CALL iams_add_index('item_returns', 'item_returns_open_giv_uq', 'UNIQUE KEY item_returns_open_giv_uq (open_giv_item_key)');
CALL iams_add_index('item_returns', 'item_returns_open_asset_uq', 'UNIQUE KEY item_returns_open_asset_uq (open_asset_key)');
CALL iams_add_index('item_returns', 'item_returns_giv_idx', 'INDEX item_returns_giv_idx (giv_item_id, status)');
CALL iams_add_index('item_returns', 'item_returns_asset_idx', 'INDEX item_returns_asset_idx (asset_id, status)');
CALL iams_add_index('item_returns', 'item_returns_requester_idx', 'INDEX item_returns_requester_idx (returning_user_id, status)');

-- Foreign keys are added only when missing.
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'item_returns' AND CONSTRAINT_NAME = 'item_returns_giv_fk');
SET @sql = IF(@fk = 0, 'ALTER TABLE item_returns ADD CONSTRAINT item_returns_giv_fk FOREIGN KEY (giv_id) REFERENCES goods_issue_vouchers (id)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'item_returns' AND CONSTRAINT_NAME = 'item_returns_giv_item_fk');
SET @sql = IF(@fk = 0, 'ALTER TABLE item_returns ADD CONSTRAINT item_returns_giv_item_fk FOREIGN KEY (giv_item_id) REFERENCES giv_items (id)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'item_returns' AND CONSTRAINT_NAME = 'item_returns_asset_fk');
SET @sql = IF(@fk = 0, 'ALTER TABLE item_returns ADD CONSTRAINT item_returns_asset_fk FOREIGN KEY (asset_id) REFERENCES fixed_assets (id)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'item_returns' AND CONSTRAINT_NAME = 'item_returns_requested_by_fk');
SET @sql = IF(@fk = 0, 'ALTER TABLE item_returns ADD CONSTRAINT item_returns_requested_by_fk FOREIGN KEY (requested_by) REFERENCES users (id)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'item_returns' AND CONSTRAINT_NAME = 'item_returns_dept_approved_fk');
SET @sql = IF(@fk = 0, 'ALTER TABLE item_returns ADD CONSTRAINT item_returns_dept_approved_fk FOREIGN KEY (department_approved_by) REFERENCES users (id)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'item_returns' AND CONSTRAINT_NAME = 'item_returns_inspector_fk');
SET @sql = IF(@fk = 0, 'ALTER TABLE item_returns ADD CONSTRAINT item_returns_inspector_fk FOREIGN KEY (inspector_user_id) REFERENCES users (id)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Map historical rows without inventing approvals. Existing records are marked
-- legacy and remain visible; they are not treated as completed workflows.
UPDATE item_returns
SET return_type = 'consumable',
    requested_by = COALESCE(requested_by, received_by),
    requested_at = COALESCE(requested_at, returned_at),
    requested_quantity = CASE WHEN requested_quantity = 0 THEN quantity ELSE requested_quantity END,
    received_quantity = CASE WHEN received_quantity = 0 THEN quantity ELSE received_quantity END,
    received_at = COALESCE(received_at, returned_at),
    legacy_record = 1,
    status = CASE status
      WHEN 'restocked' THEN 'restocked'
      WHEN 'under_inspection' THEN 'under_inspection'
      WHEN 'sent_for_repair' THEN 'under_repair'
      WHEN 'proposed_disposal' THEN 'proposed_disposal'
      ELSE status END,
    restocked_quantity = CASE WHEN status = 'restocked' THEN quantity ELSE restocked_quantity END,
    accepted_quantity = CASE WHEN status = 'restocked' THEN quantity ELSE accepted_quantity END
WHERE legacy_record = 0 AND (return_type IS NULL OR return_type = 'consumable');

UPDATE item_returns r
JOIN locations l ON l.id = r.location_id
SET r.branch_id = COALESCE(r.branch_id, l.branch_id),
    r.department_id = COALESCE(r.department_id, (SELECT department_id FROM users WHERE id = r.returning_user_id))
WHERE r.branch_id IS NULL OR r.department_id IS NULL;

-- ---------------------------------------------------------------------------
-- 2. Return audit and inspection history
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS return_status_history (
  id             BIGINT AUTO_INCREMENT PRIMARY KEY,
  return_id      VARCHAR(64) NOT NULL,
  from_status    VARCHAR(40) NULL,
  to_status      VARCHAR(40) NOT NULL,
  action         VARCHAR(40) NOT NULL,
  actor_user_id  VARCHAR(64) NULL,
  reason         VARCHAR(1000) NULL,
  notes          VARCHAR(2000) NULL,
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (return_id) REFERENCES item_returns (id) ON DELETE CASCADE,
  FOREIGN KEY (actor_user_id) REFERENCES users (id)
) ENGINE=InnoDB;
CREATE INDEX return_status_history_idx ON return_status_history (return_id, created_at);

CREATE TABLE IF NOT EXISTS return_inspections (
  id                          VARCHAR(64) PRIMARY KEY,
  return_id                   VARCHAR(64) NOT NULL,
  inspection_date             DATE NOT NULL,
  inspector_user_id           VARCHAR(64) NOT NULL,
  condition_status            ENUM('new','good','fair','poor','damaged') NOT NULL,
  damage_description          VARCHAR(2000) NULL,
  notes                       VARCHAR(2000) NULL,
  recommended_action          ENUM('restock','repair','disposal','asset_return','mixed') NOT NULL,
  serviceable_quantity        INT NOT NULL DEFAULT 0,
  repair_quantity             INT NOT NULL DEFAULT 0,
  disposal_quantity           INT NOT NULL DEFAULT 0,
  evidence_reference          VARCHAR(255) NULL,
  created_at                  DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (return_id) REFERENCES item_returns (id) ON DELETE CASCADE,
  FOREIGN KEY (inspector_user_id) REFERENCES users (id)
) ENGINE=InnoDB;
CREATE INDEX return_inspections_return_idx ON return_inspections (return_id, created_at);

CREATE TABLE IF NOT EXISTS return_repairs (
  id                   VARCHAR(64) PRIMARY KEY,
  reference            VARCHAR(32) NOT NULL UNIQUE,
  return_id            VARCHAR(64) NOT NULL,
  item_id              VARCHAR(64) NULL,
  asset_id             VARCHAR(64) NULL,
  vendor               VARCHAR(180) NULL,
  description          TEXT NOT NULL,
  start_date           DATE NULL,
  expected_completion  DATE NULL,
  actual_completion    DATE NULL,
  cost                 DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  status               ENUM('awaiting_repair','sent_for_repair','under_repair','completed','returned_from_repair','re_inspection_required','failed','cancelled') NOT NULL DEFAULT 'awaiting_repair',
  completion_notes     VARCHAR(2000) NULL,
  evidence_reference   VARCHAR(255) NULL,
  created_by           VARCHAR(64) NOT NULL,
  created_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (return_id) REFERENCES item_returns (id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items (id),
  FOREIGN KEY (asset_id) REFERENCES fixed_assets (id),
  FOREIGN KEY (created_by) REFERENCES users (id)
) ENGINE=InnoDB;
CREATE INDEX return_repairs_return_idx ON return_repairs (return_id, created_at);

CREATE TABLE IF NOT EXISTS return_repair_history (
  id             BIGINT AUTO_INCREMENT PRIMARY KEY,
  repair_id      VARCHAR(64) NOT NULL,
  from_status    VARCHAR(40) NULL,
  to_status      VARCHAR(40) NOT NULL,
  actor_user_id  VARCHAR(64) NOT NULL,
  notes          VARCHAR(2000) NULL,
  created_at     DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (repair_id) REFERENCES return_repairs (id) ON DELETE CASCADE,
  FOREIGN KEY (actor_user_id) REFERENCES users (id)
) ENGINE=InnoDB;

-- Backfill one history row per legacy return (guarded).
INSERT INTO return_status_history (return_id, from_status, to_status, action, actor_user_id, reason, notes, created_at)
SELECT r.id, NULL, r.status, 'legacy_import', r.received_by,
       'Historical return imported without reconstructing approvals.', 'Recorded before the employee-initiated workflow.', r.returned_at
FROM item_returns r
WHERE r.legacy_record = 1
  AND NOT EXISTS (SELECT 1 FROM return_status_history h WHERE h.return_id = r.id);

-- ---------------------------------------------------------------------------
-- 3. Clearance obligations for GIV consumables and in-progress asset returns
-- ---------------------------------------------------------------------------

CALL iams_add_column('clearance_items', 'source_type', "ENUM('giv','asset') NULL AFTER asset_id");
CALL iams_add_column('clearance_items', 'giv_item_id', "BIGINT NULL AFTER source_type");
CALL iams_add_column('clearance_items', 'resolution_status', "ENUM('outstanding','in_progress','resolved','retained') NOT NULL DEFAULT 'outstanding' AFTER status");
CALL iams_add_column('clearance_items', 'blocked_reason', "VARCHAR(500) NULL AFTER resolution_status");
CALL iams_add_index('clearance_items', 'clearance_items_giv_idx', 'INDEX clearance_items_giv_idx (clearance_id, giv_item_id)');
CALL iams_add_index('clearance_items', 'clearance_items_resolution_idx', 'INDEX clearance_items_resolution_idx (clearance_id, resolution_status)');
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'clearance_items' AND CONSTRAINT_NAME = 'clearance_items_giv_item_fk');
SET @sql = IF(@fk = 0, 'ALTER TABLE clearance_items ADD CONSTRAINT clearance_items_giv_item_fk FOREIGN KEY (giv_item_id) REFERENCES giv_items (id)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

UPDATE clearance_items
SET source_type = CASE WHEN asset_id IS NOT NULL THEN 'asset' ELSE 'giv' END,
    resolution_status = CASE
      WHEN status = 'returned' THEN 'resolved'
      WHEN status = 'retained' THEN 'retained'
      ELSE 'outstanding' END
WHERE source_type IS NULL;

-- ---------------------------------------------------------------------------
-- 4. Repairs, disposals and write-offs linked to returns
-- ---------------------------------------------------------------------------

ALTER TABLE fixed_assets MODIFY COLUMN status ENUM(
  'in_stock','assigned','transfer_pending','under_maintenance','pending_inspection','pending_disposal',
  'reported_missing','written_off_lost','disposed'
) NOT NULL DEFAULT 'in_stock';

CALL iams_add_column('asset_maintenance', 'return_id', "VARCHAR(64) NULL AFTER asset_id");
CALL iams_add_index('asset_maintenance', 'asset_maintenance_return_idx', 'INDEX asset_maintenance_return_idx (return_id)');
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'asset_maintenance' AND CONSTRAINT_NAME = 'asset_maintenance_return_fk');
SET @sql = IF(@fk = 0, 'ALTER TABLE asset_maintenance ADD CONSTRAINT asset_maintenance_return_fk FOREIGN KEY (return_id) REFERENCES item_returns (id)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

CALL iams_add_column('asset_disposals', 'return_id', "VARCHAR(64) NULL AFTER asset_id");
CALL iams_add_column('asset_disposals', 'proceeds_amount', "DECIMAL(14,2) NOT NULL DEFAULT 0.00 AFTER evidence_reference");
CALL iams_add_column('asset_disposals', 'disposal_costs', "DECIMAL(14,2) NOT NULL DEFAULT 0.00 AFTER proceeds_amount");
CALL iams_add_column('asset_disposals', 'net_book_value', "DECIMAL(14,2) NULL AFTER disposal_costs");
CALL iams_add_column('asset_disposals', 'gain_loss', "DECIMAL(14,2) NULL AFTER net_book_value");
CALL iams_add_column('asset_disposals', 'financial_status', "ENUM('pending','subledger_posted','not_capitalized') NOT NULL DEFAULT 'pending' AFTER gain_loss");
CALL iams_add_column('asset_disposals', 'journal_reference', "VARCHAR(80) NULL AFTER financial_status");
CALL iams_add_index('asset_disposals', 'asset_disposals_return_idx', 'INDEX asset_disposals_return_idx (return_id)');
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'asset_disposals' AND CONSTRAINT_NAME = 'asset_disposals_return_fk');
SET @sql = IF(@fk = 0, 'ALTER TABLE asset_disposals ADD CONSTRAINT asset_disposals_return_fk FOREIGN KEY (return_id) REFERENCES item_returns (id)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

ALTER TABLE stock_adjustments MODIFY COLUMN reason ENUM('damage','loss','expiry','counting_error','disposal','other') NOT NULL;
CALL iams_add_column('stock_adjustments', 'return_id', "VARCHAR(64) NULL AFTER location_id");
CALL iams_add_column('stock_adjustments', 'executed_by', "VARCHAR(64) NULL AFTER decided_at");
CALL iams_add_column('stock_adjustments', 'executed_at', "DATETIME(3) NULL AFTER executed_by");
CALL iams_add_index('stock_adjustments', 'stock_adjustments_return_idx', 'INDEX stock_adjustments_return_idx (return_id)');
SET @fk = (SELECT COUNT(*) FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = 'stock_adjustments' AND CONSTRAINT_NAME = 'stock_adjustments_return_fk');
SET @sql = IF(@fk = 0, 'ALTER TABLE stock_adjustments ADD CONSTRAINT stock_adjustments_return_fk FOREIGN KEY (return_id) REFERENCES item_returns (id)', 'SELECT 1');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ---------------------------------------------------------------------------
-- 5. Financial asset subledger (no GL integration is assumed)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS finance_policies (
  id                       VARCHAR(64) PRIMARY KEY,
  name                     VARCHAR(160) NOT NULL,
  category                 VARCHAR(120) NULL COMMENT 'NULL applies as the default policy',
  method                   ENUM('straight_line','declining_balance') NOT NULL,
  useful_life_months       INT NOT NULL,
  residual_percent         DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  annual_rate              DECIMAL(7,4) NULL COMMENT 'Required for declining balance',
  start_convention         ENUM('same_month','next_month') NOT NULL DEFAULT 'next_month',
  frequency                ENUM('monthly','quarterly','annual') NOT NULL DEFAULT 'monthly',
  capitalization_threshold DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  switch_to_straight_line  TINYINT(1) NOT NULL DEFAULT 0,
  status                   ENUM('draft','active','retired') NOT NULL DEFAULT 'draft',
  demo                     TINYINT(1) NOT NULL DEFAULT 0,
  prepared_by              VARCHAR(64) NOT NULL,
  approved_by              VARCHAR(64) NULL,
  approved_at              DATETIME(3) NULL,
  created_at               DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at               DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CHECK (useful_life_months > 0),
  CHECK (residual_percent >= 0 AND residual_percent < 100),
  FOREIGN KEY (prepared_by) REFERENCES users (id),
  FOREIGN KEY (approved_by) REFERENCES users (id)
) ENGINE=InnoDB;
CREATE INDEX finance_policies_category_idx ON finance_policies (category, status);
CREATE INDEX finance_policies_status_idx ON finance_policies (status, created_at);

CREATE TABLE IF NOT EXISTS asset_financial_profiles (
  asset_id             VARCHAR(64) PRIMARY KEY,
  policy_id            VARCHAR(64) NOT NULL,
  capitalization_date  DATE NOT NULL,
  capitalized_cost     DECIMAL(14,2) NOT NULL,
  useful_life_months   INT NOT NULL,
  residual_value       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  method               ENUM('straight_line','declining_balance') NOT NULL,
  annual_rate          DECIMAL(7,4) NULL,
  depreciation_start_date DATE NOT NULL,
  source_type          VARCHAR(40) NOT NULL DEFAULT 'asset_registration',
  source_id            VARCHAR(64) NULL,
  status               ENUM('active','fully_depreciated','disposed','pending_policy') NOT NULL DEFAULT 'active',
  created_by           VARCHAR(64) NOT NULL,
  created_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at           DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (asset_id) REFERENCES fixed_assets (id),
  FOREIGN KEY (policy_id) REFERENCES finance_policies (id),
  FOREIGN KEY (created_by) REFERENCES users (id)
) ENGINE=InnoDB;
CREATE INDEX asset_financial_profiles_policy_idx ON asset_financial_profiles (policy_id, status);

CREATE TABLE IF NOT EXISTS financial_periods (
  id           VARCHAR(64) PRIMARY KEY,
  period_start DATE NOT NULL,
  period_end   DATE NOT NULL,
  label        VARCHAR(40) NOT NULL,
  status       ENUM('open','locked') NOT NULL DEFAULT 'open',
  locked_by    VARCHAR(64) NULL,
  locked_at    DATETIME(3) NULL,
  created_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY financial_periods_start_uq (period_start),
  CHECK (period_end >= period_start),
  FOREIGN KEY (locked_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS depreciation_runs (
  id            VARCHAR(64) PRIMARY KEY,
  reference     VARCHAR(40) NOT NULL UNIQUE,
  policy_id     VARCHAR(64) NOT NULL,
  period_start  DATE NOT NULL,
  period_end    DATE NOT NULL,
  status        ENUM('draft','posted','reversed') NOT NULL DEFAULT 'draft',
  total_amount  DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  entry_count   INT NOT NULL DEFAULT 0,
  prepared_by   VARCHAR(64) NOT NULL,
  prepared_at   DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  posted_by     VARCHAR(64) NULL,
  posted_at     DATETIME(3) NULL,
  reversed_by   VARCHAR(64) NULL,
  reversed_at   DATETIME(3) NULL,
  notes         VARCHAR(1000) NULL,
  created_at    DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY depreciation_runs_period_uq (policy_id, period_start, period_end),
  FOREIGN KEY (policy_id) REFERENCES finance_policies (id),
  FOREIGN KEY (prepared_by) REFERENCES users (id),
  FOREIGN KEY (posted_by) REFERENCES users (id),
  FOREIGN KEY (reversed_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS depreciation_entries (
  id                  BIGINT AUTO_INCREMENT PRIMARY KEY,
  run_id              VARCHAR(64) NOT NULL,
  asset_id            VARCHAR(64) NOT NULL,
  period_start        DATE NOT NULL,
  period_end          DATE NOT NULL,
  opening_nbv         DECIMAL(14,2) NOT NULL,
  depreciation_amount DECIMAL(14,2) NOT NULL,
  accumulated_after   DECIMAL(14,2) NOT NULL,
  nbv_after           DECIMAL(14,2) NOT NULL,
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY depreciation_entries_run_asset_uq (run_id, asset_id),
  FOREIGN KEY (run_id) REFERENCES depreciation_runs (id),
  FOREIGN KEY (asset_id) REFERENCES fixed_assets (id)
) ENGINE=InnoDB;
CREATE INDEX depreciation_entries_asset_idx ON depreciation_entries (asset_id, period_start);

CREATE TABLE IF NOT EXISTS asset_revaluations (
  id                  VARCHAR(64) PRIMARY KEY,
  asset_id            VARCHAR(64) NOT NULL,
  valuation_date      DATE NOT NULL,
  previous_carrying   DECIMAL(14,2) NOT NULL,
  new_value           DECIMAL(14,2) NOT NULL,
  adjustment          DECIMAL(14,2) NOT NULL,
  reason              VARCHAR(2000) NOT NULL,
  evidence_reference  VARCHAR(255) NULL,
  status              ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  requested_by        VARCHAR(64) NOT NULL,
  requested_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  approved_by         VARCHAR(64) NULL,
  approved_at         DATETIME(3) NULL,
  decision_comments   VARCHAR(1000) NOT NULL DEFAULT '',
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (asset_id) REFERENCES fixed_assets (id),
  FOREIGN KEY (requested_by) REFERENCES users (id),
  FOREIGN KEY (approved_by) REFERENCES users (id)
) ENGINE=InnoDB;
CREATE INDEX asset_revaluations_asset_idx ON asset_revaluations (asset_id, valuation_date);

CREATE TABLE IF NOT EXISTS asset_impairments (
  id                  VARCHAR(64) PRIMARY KEY,
  asset_id            VARCHAR(64) NOT NULL,
  assessment_date     DATE NOT NULL,
  previous_carrying   DECIMAL(14,2) NOT NULL,
  impairment_amount   DECIMAL(14,2) NOT NULL,
  revised_carrying    DECIMAL(14,2) NOT NULL,
  reason              VARCHAR(2000) NOT NULL,
  evidence_reference  VARCHAR(255) NULL,
  status              ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  requested_by        VARCHAR(64) NOT NULL,
  requested_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  approved_by         VARCHAR(64) NULL,
  approved_at         DATETIME(3) NULL,
  decision_comments   VARCHAR(1000) NOT NULL DEFAULT '',
  created_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at          DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (asset_id) REFERENCES fixed_assets (id),
  FOREIGN KEY (requested_by) REFERENCES users (id),
  FOREIGN KEY (approved_by) REFERENCES users (id)
) ENGINE=InnoDB;
CREATE INDEX asset_impairments_asset_idx ON asset_impairments (asset_id, assessment_date);

CREATE TABLE IF NOT EXISTS asset_financial_transactions (
  id                        VARCHAR(64) PRIMARY KEY,
  asset_id                  VARCHAR(64) NOT NULL,
  transaction_type          ENUM('CAPITALIZATION','DEPRECIATION','REVALUATION','IMPAIRMENT','DISPOSAL','REVERSAL','CORRECTION') NOT NULL,
  amount                    DECIMAL(14,2) NOT NULL COMMENT 'Signed effect on carrying value',
  effective_date            DATE NOT NULL,
  source_type               VARCHAR(40) NOT NULL,
  source_id                 VARCHAR(80) NOT NULL,
  description               VARCHAR(1000) NOT NULL,
  reversal_of_transaction_id VARCHAR(64) NULL,
  gl_status                 ENUM('unposted','exported','posted') NOT NULL DEFAULT 'unposted',
  journal_reference         VARCHAR(80) NULL,
  created_by                VARCHAR(64) NOT NULL,
  created_at                DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY asset_financial_tx_source_uq (asset_id, transaction_type, source_type, source_id),
  FOREIGN KEY (asset_id) REFERENCES fixed_assets (id),
  FOREIGN KEY (reversal_of_transaction_id) REFERENCES asset_financial_transactions (id),
  FOREIGN KEY (created_by) REFERENCES users (id)
) ENGINE=InnoDB;
CREATE INDEX asset_financial_tx_asset_idx ON asset_financial_transactions (asset_id, effective_date);

-- ---------------------------------------------------------------------------
-- 6. RBAC additions (no existing user gets a new assignment)
-- ---------------------------------------------------------------------------

CALL iams_grant_permission('employee', 'returns.view');
CALL iams_grant_permission('employee', 'returns.create');
CALL iams_grant_permission('department_head', 'returns.review');
CALL iams_grant_permission('branch_manager', 'returns.review');
CALL iams_grant_permission('hr_officer', 'returns.view');
CALL iams_grant_permission('internal_auditor', 'finance.assets.view');
CALL iams_grant_permission('internal_auditor', 'finance.reports.view');
CALL iams_grant_permission('approving_authority', 'finance.assets.view');
CALL iams_grant_permission('approving_authority', 'finance.policy.approve');
CALL iams_grant_permission('approving_authority', 'finance.valuation.approve');
CALL iams_grant_permission('storekeeper', 'returns.receive');
CALL iams_grant_permission('storekeeper', 'returns.inspect');
CALL iams_grant_permission('storekeeper', 'returns.repair');
CALL iams_grant_permission('storekeeper', 'returns.disposal.recommend');
CALL iams_grant_permission('storekeeper', 'returns.disposal.execute');
CALL iams_grant_permission('asset_management_officer', 'returns.receive');
CALL iams_grant_permission('asset_management_officer', 'returns.inspect');
CALL iams_grant_permission('asset_management_officer', 'returns.repair');
CALL iams_grant_permission('asset_management_officer', 'returns.disposal.recommend');
CALL iams_grant_permission('asset_management_officer', 'returns.disposal.execute');
CALL iams_grant_permission('system_admin', 'finance.assets.view');

INSERT INTO roles (id, name, description, permissions, role_type, status)
SELECT 'finance_officer', 'Finance Officer',
       'Prepares financial asset records, capitalization, depreciation, revaluation, impairment and subledger reports. Cannot approve its own valuations or disposal decisions.',
       JSON_ARRAY('dashboard.view','assets.view','returns.view','finance.assets.view','finance.capitalize',
                  'finance.policy.manage','finance.depreciation.manage','finance.revaluation.manage',
                  'finance.impairment.manage','finance.reports.view','reports.view','reports.export',
                  'notifications.view'), 'builtin', 'active'
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE id = 'finance_officer');

-- ---------------------------------------------------------------------------
-- 7. Cleanup helpers
-- ---------------------------------------------------------------------------

DROP PROCEDURE IF EXISTS iams_add_column;
DROP PROCEDURE IF EXISTS iams_add_index;
DROP PROCEDURE IF EXISTS iams_grant_permission;
