-- Initial secure setup only.
-- Replace the placeholder username with an existing active account using an out-of-band
-- administrator-approved identity. Do not place a password in this file.
-- Run inside an authorized DBA session after backing up the database.

DELIMITER $$

DROP PROCEDURE IF EXISTS iams_bootstrap_second_administrator$$
CREATE PROCEDURE iams_bootstrap_second_administrator(IN bootstrap_username VARCHAR(64))
BEGIN
  DECLARE target_user_id VARCHAR(64);
  DECLARE target_role_id VARCHAR(64);
  DECLARE system_admin_count INT;

  IF bootstrap_username = 'REPLACE_WITH_EXISTING_ACTIVE_USERNAME' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Replace the bootstrap username placeholder';
  END IF;

  START TRANSACTION;

  SELECT id, role_id INTO target_user_id, target_role_id
  FROM users
  WHERE username = bootstrap_username
    AND status = 'active'
  LIMIT 1
  FOR UPDATE;

  IF target_user_id IS NULL THEN
    ROLLBACK;
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Bootstrap target must be an existing active user';
  END IF;

  IF target_role_id = 'system_admin' THEN
    ROLLBACK;
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Bootstrap target must not already be a System Administrator';
  END IF;

  SELECT COUNT(*) INTO system_admin_count
  FROM users
  WHERE role_id = 'system_admin'
    AND status = 'active';

  IF system_admin_count < 1 THEN
    ROLLBACK;
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Initial setup requires one existing active administrator';
  END IF;

  IF system_admin_count >= 2 THEN
    ROLLBACK;
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'A second active administrator already exists';
  END IF;

  UPDATE users
  SET role_id = 'system_admin', updated_at = CURRENT_TIMESTAMP(3)
  WHERE id = target_user_id
    AND status = 'active';

  DELETE FROM sessions WHERE user_id = target_user_id;

  INSERT INTO audit_logs
    (user_id, username, action, entity_type, entity_id, old_value, new_value, timestamp)
  VALUES
    (NULL, 'secure-bootstrap', 'UPDATE', 'user', target_user_id,
     JSON_OBJECT('roleId','bootstrap_target'),
     JSON_OBJECT('roleId','system_admin'), CURRENT_TIMESTAMP(3));

  COMMIT;
END$$

DELIMITER ;

CALL iams_bootstrap_second_administrator('REPLACE_WITH_EXISTING_ACTIVE_USERNAME');
DROP PROCEDURE IF EXISTS iams_bootstrap_second_administrator;
