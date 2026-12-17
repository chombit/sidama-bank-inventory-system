-- Complete database-backed role governance for IAMS.
-- Authorized operator only. Create a restorable database backup before running.
-- Run once against the upgraded database, or rerun safely after a partial application.

DELIMITER $$

DROP PROCEDURE IF EXISTS iams_add_role_column$$
CREATE PROCEDURE iams_add_role_column(
  IN p_column_name VARCHAR(64),
  IN p_column_definition TEXT
)
BEGIN
  SET @exists_sql = (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'roles'
      AND COLUMN_NAME = p_column_name
  );
  IF @exists_sql = 0 THEN
    SET @ddl = CONCAT('ALTER TABLE roles ADD COLUMN ', p_column_name, ' ', p_column_definition);
    PREPARE stmt FROM @ddl;
    EXECUTE stmt;
    DEALLOCATE PREPARE stmt;
  END IF;
END$$

DROP PROCEDURE IF EXISTS iams_create_index_if_missing$$
CREATE PROCEDURE iams_create_index_if_missing(
  IN index_name VARCHAR(64),
  IN index_definition TEXT
)
BEGIN
  SET @exists_sql = (
    SELECT COUNT(*)
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'role_change_requests'
      AND INDEX_NAME = index_name
  );
  IF @exists_sql = 0 THEN
    SET @ddl = CONCAT('CREATE INDEX ', index_name, ' ON role_change_requests ', index_definition);
    PREPARE stmt FROM @ddl;
    EXECUTE stmt;
    DEALLOCATE PREPARE stmt;
  END IF;
END$$

DELIMITER ;

CALL iams_add_role_column('role_type', "ENUM('builtin','custom') NOT NULL DEFAULT 'builtin'");
CALL iams_add_role_column('status', "ENUM('active','archived') NOT NULL DEFAULT 'active'");
CALL iams_add_role_column('version', 'INT NOT NULL DEFAULT 1');
CALL iams_add_role_column('created_by', 'VARCHAR(64) NULL');
CALL iams_add_role_column('updated_by', 'VARCHAR(64) NULL');
CALL iams_add_role_column('archived_by', 'VARCHAR(64) NULL');
CALL iams_add_role_column('archived_at', 'DATETIME(3) NULL');
CALL iams_add_role_column('updated_at', "DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)");

DROP PROCEDURE IF EXISTS iams_add_role_column;
DROP PROCEDURE IF EXISTS iams_create_index_if_missing;

UPDATE roles SET role_type = 'builtin'
WHERE id IN (
  'system_admin','asset_management_officer','storekeeper','branch_manager','department_head',
  'employee','approving_authority','hr_officer','internal_auditor','it_security',
  'facility_management_officer','approver'
);
UPDATE roles SET role_type = 'custom'
WHERE role_type = 'builtin'
  AND id NOT IN (
    'system_admin','asset_management_officer','storekeeper','branch_manager','department_head',
    'employee','approving_authority','hr_officer','internal_auditor','it_security',
    'facility_management_officer','approver'
  );

INSERT INTO roles (id,name,description,permissions,role_type,status,version)
VALUES
('system_admin','System Administrator','Configures the system, users and master data. Cannot approve requests or execute stock and asset transactions.',JSON_ARRAY('dashboard.view','users.manage','roles.view','roles.manage','audit.view'),'builtin','active',1),
('asset_management_officer','Asset Management Officer','Maintains the catalogue, receives goods and manages the fixed asset register, custody, maintenance and disposal.',JSON_ARRAY('dashboard.view'),'builtin','active',1),
('storekeeper','Store Officer','Custodian of assigned stores; issues approved consumables and records receiving, returns and adjustments in own custody.',JSON_ARRAY('dashboard.view'),'builtin','active',1),
('branch_manager','Branch Manager','Oversees departments, staff, stock and first-level approvals within own branch.',JSON_ARRAY('dashboard.view'),'builtin','active',1),
('department_head','Department Head','Views departmental staff and performs first-level review of requests.',JSON_ARRAY('dashboard.view'),'builtin','active',1),
('employee','Department Employee','Browses the item catalogue and raises item requests for their department.',JSON_ARRAY('dashboard.view'),'builtin','active',1),
('approving_authority','Approving Authority','Provides final approval for fixed assets and high-value requests. Cannot approve a request they raised.',JSON_ARRAY('dashboard.view'),'builtin','active',1),
('hr_officer','HR Officer','Confirms employee return of assets and stock, and processes department and exit clearance cases.',JSON_ARRAY('dashboard.view'),'builtin','active',1),
('internal_auditor','Internal Auditor','Read-only access to all records, transactions, reports and the audit trail.',JSON_ARRAY('dashboard.view'),'builtin','active',1),
('it_security','IT Security','Monitors access, unlocks accounts and reviews the audit trail.',JSON_ARRAY('dashboard.view'),'builtin','active',1),
('facility_management_officer','Facility Management Officer (legacy)','Legacy role retained for existing accounts. New accounts should use Asset Management Officer or Approving Authority.',JSON_ARRAY('dashboard.view'),'builtin','active',1),
('approver','Approver (legacy)','Legacy first-level approver retained for existing accounts.',JSON_ARRAY('dashboard.view'),'builtin','active',1)
ON DUPLICATE KEY UPDATE role_type=VALUES(role_type), status=VALUES(status);

-- Restore the canonical baseline for all 12 built-in roles.
-- lib/rbac.ts remains the application-time baseline; this migration synchronises existing databases.
UPDATE roles SET name='System Administrator', description='Configures the system, users and master data. Cannot approve requests or execute stock and asset transactions.',
permissions=JSON_ARRAY('dashboard.view','branches.view','branches.manage','departments.view','departments.manage','locations.view','locations.manage','users.view','users.manage','users.unlock','items.view','items.manage','stock.view','roles.view','roles.manage','audit.view','requests.view','suppliers.view','suppliers.manage','purchases.view','grv.view','giv.view','serials.view','assets.view','adjustments.view','returns.view','reports.view','notifications.view','delegations.manage','scope.all_branches')
WHERE id='system_admin';

UPDATE roles SET name='Asset Management Officer', description='Registers purchased and stored items in detail by category, receives goods, manages stores/stock, and handles fixed-asset custody, maintenance and disposal.',
permissions=JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','locations.manage','locations.custody','items.view','items.manage','stock.view','requests.view','requests.cancel','requests.approve','requests.fulfill','suppliers.view','suppliers.manage','purchases.view','purchases.manage','grv.view','grv.manage','giv.view','giv.manage','serials.view','serials.manage','assets.view','assets.manage','assets.assign','assets.transfer','assets.maintenance','assets.dispose','assets.verify','adjustments.view','adjustments.manage','returns.view','returns.manage','clearance.view','clearance.manage','reports.view','reports.export','notifications.view','scope.all_branches')
WHERE id='asset_management_officer';

UPDATE roles SET name='Store Officer', description='Custodian of assigned stores; issues approved consumables and records receiving, returns and adjustments in own custody.',
permissions=JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','locations.manage','locations.custody','items.view','items.manage','stock.view','requests.view','requests.cancel','requests.approve','requests.fulfill','suppliers.view','suppliers.manage','purchases.view','purchases.manage','grv.view','grv.manage','giv.view','giv.manage','serials.view','serials.manage','assets.view','assets.manage','assets.assign','assets.transfer','assets.maintenance','assets.dispose','assets.verify','adjustments.view','adjustments.manage','returns.view','returns.manage','clearance.view','clearance.manage','reports.view','reports.export','notifications.view','scope.all_branches')
WHERE id='storekeeper';

UPDATE roles SET name='Branch Manager', description='Oversees departments, staff, stock and first-level approvals within own branch.',
permissions=JSON_ARRAY('dashboard.view','departments.view','departments.manage','locations.view','locations.custody','users.view','items.view','stock.view','requests.view','requests.create','requests.cancel','requests.approve','assets.view','assets.transfer.approve','clearance.view','clearance.approve','adjustments.view','returns.view','reports.view','notifications.view')
WHERE id='branch_manager';

UPDATE roles SET name='Department Head', description='Views departmental staff and performs first-level review of requests.',
permissions=JSON_ARRAY('dashboard.view','departments.view','users.view','items.view','stock.view','requests.view','requests.create','requests.cancel','requests.approve','assets.view','assets.transfer.approve','clearance.view','clearance.approve','returns.view','reports.view','notifications.view','scope.department')
WHERE id='department_head';

UPDATE roles SET name='Department Employee', description='Browses the item catalogue and raises item requests for their department.',
permissions=JSON_ARRAY('dashboard.view','items.view','requests.view','requests.create','notifications.view')
WHERE id='employee';

UPDATE roles SET name='Approving Authority', description='Provides final approval for fixed assets and high-value requests. Cannot approve a request they raised.',
permissions=JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','items.view','stock.view','requests.view','requests.approve','purchases.view','grv.view','assets.view','assets.maintenance.approve','assets.loss.approve','assets.disposal.approve','assets.verification.approve','adjustments.view','adjustments.approve','returns.view','reports.view','reports.export','notifications.view','scope.all_branches')
WHERE id='approving_authority';

UPDATE roles SET name='HR Officer', description='Confirms employee return of assets and stock, and processes department and exit clearance cases.',
permissions=JSON_ARRAY('dashboard.view','departments.view','users.view','items.view','stock.view','requests.view','assets.view','clearance.view','clearance.manage','reports.view','reports.export','notifications.view','scope.all_branches')
WHERE id='hr_officer';

UPDATE roles SET name='Internal Auditor', description='Read-only access to all records, transactions, reports and the audit trail.',
permissions=JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','users.view','items.view','stock.view','roles.view','audit.view','requests.view','suppliers.view','purchases.view','grv.view','giv.view','serials.view','assets.view','adjustments.view','returns.view','clearance.view','reports.view','reports.export','notifications.view','scope.all_branches')
WHERE id='internal_auditor';

UPDATE roles SET name='IT Security', description='Monitors access, unlocks accounts and reviews the audit trail.',
permissions=JSON_ARRAY('dashboard.view','branches.view','users.view','users.unlock','roles.view','audit.view','notifications.view','scope.all_branches')
WHERE id='it_security';

UPDATE roles SET name='Facility Management Officer (legacy)', description='Legacy role retained for existing accounts. New accounts should use Asset Management Officer or Approving Authority. Cannot approve requests.',
permissions=JSON_ARRAY('dashboard.view','branches.view','departments.view','locations.view','locations.manage','locations.custody','users.view','items.view','items.manage','stock.view','requests.view','requests.cancel','requests.fulfill','suppliers.view','suppliers.manage','purchases.view','purchases.manage','grv.view','grv.manage','giv.view','giv.manage','serials.view','serials.manage','assets.view','assets.manage','adjustments.view','returns.view','reports.view','notifications.view','scope.all_branches')
WHERE id='facility_management_officer';

UPDATE roles SET name='Approver (legacy)', description='Legacy first-level approver retained for existing accounts. New accounts should use Department Head, Branch Manager or Approving Authority.',
permissions=JSON_ARRAY('dashboard.view','items.view','stock.view','requests.view','requests.approve','notifications.view')
WHERE id='approver';

CREATE TABLE IF NOT EXISTS role_change_requests (
  id VARCHAR(64) PRIMARY KEY,
  request_type ENUM('role_create','role_edit','user_role_assign','role_archive') NOT NULL,
  status ENUM('pending','approved','rejected','withdrawn') NOT NULL DEFAULT 'pending',
  target_role_id VARCHAR(64) NULL,
  target_role_name VARCHAR(120) NULL,
  target_role_status ENUM('active','archived') NULL,
  target_user_id VARCHAR(64) NULL,
  target_user_name VARCHAR(150) NULL,
  target_user_status ENUM('active','inactive','locked') NULL,
  requested_by VARCHAR(64) NOT NULL,
  requested_by_name VARCHAR(150) NOT NULL,
  requested_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  business_reason VARCHAR(2000) NOT NULL,
  previous_state JSON NULL,
  proposed_state JSON NOT NULL,
  base_version INT NULL,
  decided_by VARCHAR(64) NULL,
  decided_by_name VARCHAR(150) NULL,
  decided_at DATETIME(3) NULL,
  decision_comment VARCHAR(2000) NULL,
  applied_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY (target_role_id) REFERENCES roles(id),
  FOREIGN KEY (target_user_id) REFERENCES users(id),
  FOREIGN KEY (requested_by) REFERENCES users(id),
  FOREIGN KEY (decided_by) REFERENCES users(id),
  CHECK (char_length(trim(business_reason)) >= 10)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS role_change_history (
  id BIGINT AUTO_INCREMENT PRIMARY KEY,
  request_id VARCHAR(64) NOT NULL,
  action ENUM('CREATED','APPROVED','REJECTED','WITHDRAWN','APPLIED') NOT NULL,
  actor_user_id VARCHAR(64) NULL,
  actor_name VARCHAR(150) NULL,
  comment VARCHAR(2000) NULL,
  snapshot JSON NOT NULL,
  acted_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (request_id) REFERENCES role_change_requests(id),
  FOREIGN KEY (actor_user_id) REFERENCES users(id)
) ENGINE=InnoDB;

DELIMITER $$

DROP PROCEDURE IF EXISTS iams_create_request_index$$
CREATE PROCEDURE iams_create_request_index(
  IN p_index_name VARCHAR(64),
  IN p_index_definition TEXT
)
BEGIN
  SET @exists_sql = (
    SELECT COUNT(*)
    FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'role_change_requests'
      AND INDEX_NAME = p_index_name
  );
  IF @exists_sql = 0 THEN
    SET @ddl = CONCAT('CREATE INDEX ', p_index_name, ' ON role_change_requests ', p_index_definition);
    PREPARE stmt FROM @ddl;
    EXECUTE stmt;
    DEALLOCATE PREPARE stmt;
  END IF;
END$$

DELIMITER ;

CALL iams_create_request_index('role_change_requests_status_idx', '(status, requested_at DESC)');
CALL iams_create_request_index('role_change_requests_target_role_idx', '(target_role_id, status)');
CALL iams_create_request_index('role_change_requests_target_user_idx', '(target_user_id, status)');
DROP PROCEDURE IF EXISTS iams_create_request_index;

SET @history_exists = (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='role_change_history'
    AND INDEX_NAME='role_change_history_request_idx'
);
SET @history_ddl = IF(@history_exists=0,
  'CREATE INDEX role_change_history_request_idx ON role_change_history (request_id, acted_at)',
  'SELECT 1');
PREPARE history_stmt FROM @history_ddl;
EXECUTE history_stmt;
DEALLOCATE PREPARE history_stmt;
