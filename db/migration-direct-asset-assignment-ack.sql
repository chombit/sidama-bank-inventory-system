-- Direct fixed-asset assignment with employee acknowledgement.
--
-- The direct Asset Register assignment now reserves an in-stock asset for the
-- intended employee and stays pending until that employee acknowledges receipt.
-- The five-stage requisition/GIV workflow is not changed.
--
-- Forward-only and repeatable on MariaDB 10.4. Back up the database first.

DELIMITER $$
DROP PROCEDURE IF EXISTS iams_ack_add_column$$
CREATE PROCEDURE iams_ack_add_column(IN p_table VARCHAR(64), IN p_column VARCHAR(64), IN p_definition TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = p_table AND COLUMN_NAME = p_column
  ) THEN
    SET @ddl = CONCAT('ALTER TABLE `', p_table, '` ADD COLUMN `', p_column, '` ', p_definition);
    PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
  END IF;
END$$
DROP PROCEDURE IF EXISTS iams_ack_add_fk$$
CREATE PROCEDURE iams_ack_add_fk(IN p_table VARCHAR(64), IN p_constraint VARCHAR(64), IN p_definition TEXT)
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.REFERENTIAL_CONSTRAINTS
    WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = p_table AND CONSTRAINT_NAME = p_constraint
  ) THEN
    SET @ddl = CONCAT('ALTER TABLE `', p_table, '` ADD CONSTRAINT `', p_constraint, '` ', p_definition);
    PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;
  END IF;
END$$
DROP PROCEDURE IF EXISTS iams_ack_ensure_status$$
CREATE PROCEDURE iams_ack_ensure_status()
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'fixed_assets'
      AND COLUMN_NAME = 'status' AND COLUMN_TYPE LIKE '%pending_acknowledgement%'
  ) THEN
    ALTER TABLE fixed_assets
      MODIFY COLUMN status ENUM(
        'in_stock', 'assigned', 'transfer_pending', 'under_maintenance',
        'reported_missing', 'written_off_lost', 'disposed', 'pending_acknowledgement'
      ) NOT NULL DEFAULT 'in_stock';
  END IF;
END$$
DELIMITER ;

CALL iams_ack_ensure_status();

CALL iams_ack_add_column('fixed_assets', 'custody_assigned_by',
  "VARCHAR(64) NULL COMMENT 'Officer who placed the asset in pending custody' AFTER custodian_name");
CALL iams_ack_add_column('fixed_assets', 'custody_assigned_at',
  "DATETIME(3) NULL AFTER custody_assigned_by");
CALL iams_ack_add_column('fixed_assets', 'custody_assignment_reason',
  "VARCHAR(1000) NULL AFTER custody_assigned_at");
CALL iams_ack_add_column('fixed_assets', 'custody_assignment_reference',
  "VARCHAR(255) NULL AFTER custody_assignment_reason");
CALL iams_ack_add_column('fixed_assets', 'custody_acknowledged_by',
  "VARCHAR(64) NULL COMMENT 'Employee who personally acknowledged receipt' AFTER custody_assignment_reference");
CALL iams_ack_add_column('fixed_assets', 'custody_acknowledged_at',
  "DATETIME(3) NULL AFTER custody_acknowledged_by");
CALL iams_ack_add_column('fixed_assets', 'custody_acknowledgement_reference',
  "VARCHAR(255) NULL AFTER custody_acknowledged_at");

CALL iams_ack_add_fk('fixed_assets', 'fixed_assets_custody_assigned_by_fk',
  'FOREIGN KEY (custody_assigned_by) REFERENCES users (id)');
CALL iams_ack_add_fk('fixed_assets', 'fixed_assets_custody_acknowledged_by_fk',
  'FOREIGN KEY (custody_acknowledged_by) REFERENCES users (id)');

DROP PROCEDURE IF EXISTS iams_ack_add_column;
DROP PROCEDURE IF EXISTS iams_ack_add_fk;
DROP PROCEDURE IF EXISTS iams_ack_ensure_status;
