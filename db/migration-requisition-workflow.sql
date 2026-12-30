-- Mandatory five-stage requisition workflow (consumables and fixed assets).
--
--   1. Employee submits
--   2. Department Head approves / rejects
--   3. Approving Authority approves / rejects (delegation policy applies)
--   4. Asset Management Officer verifies availability and issues
--   5. Employee acknowledges actual receipt / custody
--
-- Forward-only and repeatable on MariaDB 10.4. Take a database backup before
-- running it. It adds receipt evidence to the existing GIV structures and
-- removes request approval from roles that also fulfill requests, so the
-- Asset Management Officer can never substitute for either approval stage.
--
-- Run: mysql -u root -h 127.0.0.1 sidama_iam < db/migration-requisition-workflow.sql

DELIMITER $$
DROP PROCEDURE IF EXISTS iams_req_add_column$$
CREATE PROCEDURE iams_req_add_column(IN p_table VARCHAR(64), IN p_column VARCHAR(64), IN p_definition TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = p_table AND COLUMN_NAME = p_column
  ) THEN
    SET @ddl = CONCAT('ALTER TABLE `', p_table, '` ADD COLUMN `', p_column, '` ', p_definition);
    PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
  END IF;
END$$
DROP PROCEDURE IF EXISTS iams_req_add_index$$
CREATE PROCEDURE iams_req_add_index(IN p_table VARCHAR(64), IN p_index VARCHAR(64), IN p_definition TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = p_table AND INDEX_NAME = p_index
  ) THEN
    SET @ddl = CONCAT('ALTER TABLE `', p_table, '` ADD ', p_definition);
    PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
  END IF;
END$$
DROP PROCEDURE IF EXISTS iams_req_add_fk$$
CREATE PROCEDURE iams_req_add_fk(IN p_table VARCHAR(64), IN p_constraint VARCHAR(64), IN p_definition TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = p_table AND CONSTRAINT_NAME = p_constraint
  ) THEN
    SET @ddl = CONCAT('ALTER TABLE `', p_table, '` ADD CONSTRAINT `', p_constraint, '` ', p_definition);
    PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
  END IF;
END$$
DELIMITER ;

-- Employee receipt evidence lives on the GIV that was already produced for each
-- delivery, so partially issued requests keep one acknowledgement per delivery.
CALL iams_req_add_column('goods_issue_vouchers', 'acknowledged_by',
  "VARCHAR(64) NULL COMMENT 'Employee who confirmed actual receipt' AFTER acknowledgement_reference");
CALL iams_req_add_column('goods_issue_vouchers', 'acknowledged_at',
  "DATETIME(3) NULL AFTER acknowledged_by");
CALL iams_req_add_column('goods_issue_vouchers', 'received_quantity',
  "INT NULL COMMENT 'Total quantity actually received' AFTER acknowledged_at");

CALL iams_req_add_column('giv_items', 'received_quantity',
  "INT NOT NULL DEFAULT 0 COMMENT 'Quantity confirmed received by the employee' AFTER serial_numbers");
CALL iams_req_add_column('giv_items', 'fixed_asset_id',
  "VARCHAR(64) NULL COMMENT 'Fixed asset whose custody this line records' AFTER received_quantity");
CALL iams_req_add_index('giv_items', 'giv_items_asset_idx', 'INDEX giv_items_asset_idx (fixed_asset_id)');
CALL iams_req_add_fk('goods_issue_vouchers', 'goods_issue_vouchers_ack_user_fk',
  'FOREIGN KEY (acknowledged_by) REFERENCES users (id)');
CALL iams_req_add_fk('giv_items', 'giv_items_fixed_asset_fk',
  'FOREIGN KEY (fixed_asset_id) REFERENCES fixed_assets (id)');

-- The Asset Management Officer issues items and must not also decide a requisition. This
-- mirrors the separation already enforced in the application actions.
UPDATE roles
SET permissions = JSON_REMOVE(permissions, JSON_UNQUOTE(JSON_SEARCH(permissions, 'one', 'requests.approve')))
WHERE id IN ('asset_management_officer')
  AND JSON_SEARCH(permissions, 'one', 'requests.approve') IS NOT NULL;

DROP PROCEDURE IF EXISTS iams_req_add_column;
DROP PROCEDURE IF EXISTS iams_req_add_index;
DROP PROCEDURE IF EXISTS iams_req_add_fk;
