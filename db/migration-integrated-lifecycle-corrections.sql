-- Mandatory corrections for the integrated lifecycle.
-- Forward-only and repeatable on MariaDB 10.4; run only against local sidama_iam.

DELIMITER $$
DROP PROCEDURE IF EXISTS iams_lifecycle_add_column$$
CREATE PROCEDURE iams_lifecycle_add_column(IN p_table VARCHAR(64), IN p_column VARCHAR(64), IN p_definition TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = p_table AND COLUMN_NAME = p_column
  ) THEN
    SET @ddl = CONCAT('ALTER TABLE `', p_table, '` ADD COLUMN `', p_column, '` ', p_definition);
    PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
  END IF;
END$$
DROP PROCEDURE IF EXISTS iams_lifecycle_add_index$$
CREATE PROCEDURE iams_lifecycle_add_index(IN p_table VARCHAR(64), IN p_index VARCHAR(64), IN p_definition TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = p_table AND INDEX_NAME = p_index
  ) THEN
    SET @ddl = CONCAT('ALTER TABLE `', p_table, '` ADD ', p_definition);
    PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
  END IF;
END$$
DELIMITER ;

-- Mixed-condition resolution quantities.
CALL iams_lifecycle_add_column('item_returns', 'awaiting_quantity',
  "INT NOT NULL DEFAULT 0 AFTER disposed_quantity");
CALL iams_lifecycle_add_column('return_inspections', 'awaiting_quantity',
  "INT NOT NULL DEFAULT 0 AFTER disposal_quantity");
CALL iams_lifecycle_add_column('return_inspections', 'resolved_quantity',
  "INT NOT NULL DEFAULT 0 AFTER awaiting_quantity");

UPDATE item_returns
SET awaiting_quantity = GREATEST(
  COALESCE(requested_quantity, quantity) -
  COALESCE(restocked_quantity,0) -
  COALESCE(repair_quantity,0) -
  COALESCE(disposal_quantity,0) -
  COALESCE(disposed_quantity,0),
  0
)
WHERE legacy_record = 0 OR awaiting_quantity = 0;

-- Clearance remains linked to and blocked by the in-progress return.
CALL iams_lifecycle_add_column('clearance_items', 'return_id',
  "VARCHAR(64) NULL AFTER giv_item_id");
CALL iams_lifecycle_add_index('clearance_items', 'clearance_items_return_idx',
  'INDEX clearance_items_return_idx (return_id)');

-- The in-progress or unresolved portion can never make the clearance resolved.
UPDATE clearance_items ci
SET resolution_status = 'in_progress',
    blocked_reason = 'Asset or issued quantity remains under return resolution.'
WHERE ci.status = 'outstanding'
  AND (
    ci.asset_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM item_returns r
      WHERE r.asset_id = ci.asset_id
        AND r.status NOT IN ('closed','cancelled','restocked','disposed')
    )
    OR ci.giv_item_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM item_returns r
      WHERE r.giv_item_id = ci.giv_item_id
        AND r.status NOT IN ('closed','cancelled','restocked','disposed')
    )
  );

-- UNPOSTED export is explicitly non-GL. Reversals remain immutable subledger records.
CREATE TABLE IF NOT EXISTS finance_journal_exports (
  id                 VARCHAR(64) PRIMARY KEY,
  reference          VARCHAR(40) NOT NULL UNIQUE,
  exported_by        VARCHAR(64) NOT NULL,
  exported_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  period_start       DATE NULL,
  period_end         DATE NULL,
  transaction_count  INT NOT NULL DEFAULT 0,
  amount_total       DECIMAL(14,2) NOT NULL DEFAULT 0.00,
  payload            LONGTEXT NOT NULL,
  status             ENUM('unposted_export') NOT NULL DEFAULT 'unposted_export',
  FOREIGN KEY (exported_by) REFERENCES users (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS finance_journal_export_lines (
  id              BIGINT AUTO_INCREMENT PRIMARY KEY,
  export_id       VARCHAR(64) NOT NULL,
  transaction_id  VARCHAR(64) NOT NULL,
  asset_id        VARCHAR(64) NOT NULL,
  transaction_type VARCHAR(40) NOT NULL,
  amount          DECIMAL(14,2) NOT NULL,
  effective_date  DATE NOT NULL,
  UNIQUE KEY finance_export_line_uq (export_id, transaction_id),
  FOREIGN KEY (export_id) REFERENCES finance_journal_exports (id),
  FOREIGN KEY (transaction_id) REFERENCES asset_financial_transactions (id),
  FOREIGN KEY (asset_id) REFERENCES fixed_assets (id)
) ENGINE=InnoDB;

-- One authoritative acquisition/capitalization event per GRV line or asset
-- registration source. The event may exist before a fixed asset row is linked.
CREATE TABLE IF NOT EXISTS asset_capitalization_events (
  id                VARCHAR(64) PRIMARY KEY,
  source_type       ENUM('grv','asset_registration') NOT NULL,
  source_id         VARCHAR(80) NOT NULL,
  grv_id            VARCHAR(64) NULL,
  grv_item_id       BIGINT NULL,
  asset_id          VARCHAR(64) NULL,
  acquisition_cost  DECIMAL(14,2) NOT NULL,
  acquisition_date  DATE NULL,
  status            ENUM('pending_policy','capitalized','cancelled') NOT NULL DEFAULT 'pending_policy',
  policy_id         VARCHAR(64) NULL,
  capitalized_at    DATETIME(3) NULL,
  created_by        VARCHAR(64) NOT NULL,
  created_at        DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY asset_cap_event_source_uq (source_type, source_id),
  UNIQUE KEY asset_cap_event_asset_uq (asset_id),
  FOREIGN KEY (grv_id) REFERENCES goods_receiving_vouchers (id),
  FOREIGN KEY (grv_item_id) REFERENCES grv_items (id),
  FOREIGN KEY (asset_id) REFERENCES fixed_assets (id),
  FOREIGN KEY (policy_id) REFERENCES finance_policies (id),
  FOREIGN KEY (created_by) REFERENCES users (id)
) ENGINE=InnoDB;

-- Authoritative capitalization source uniqueness.
-- The profile PK is asset_id and the transaction source unique is already
-- asset_id + transaction_type + source_type + source_id.
CALL iams_lifecycle_add_index('asset_financial_profiles',
  'asset_financial_profile_source_uq',
  'UNIQUE INDEX asset_financial_profile_source_uq (asset_id, source_type, source_id)');

-- Prevent a locked period receiving or posting a financial transaction.
CALL iams_lifecycle_add_column('asset_financial_transactions', 'period_id',
  "VARCHAR(64) NULL AFTER effective_date");

DROP PROCEDURE IF EXISTS iams_lifecycle_add_column;
DROP PROCEDURE IF EXISTS iams_lifecycle_add_index;
