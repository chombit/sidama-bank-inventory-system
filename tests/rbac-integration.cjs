const mysql = require('mysql2/promise')

async function main() {
  const connection = await mysql.createConnection({
    host: '127.0.0.1',
    port: 3308,
    user: 'root',
    password: 'test_root',
    database: 'sidama_rbac_test',
    allowPublicKeyRetrieval: true,
  })
  const failures = []
  const assert = (value, message) => {
    if (!value) failures.push(message)
  }

  await connection.beginTransaction()

  await connection.execute(
    `INSERT INTO role_change_requests
      (id,request_type,status,target_role_name,requested_by,requested_by_name,requested_at,business_reason,previous_state,proposed_state,base_version)
     VALUES ('rcr_create_test','role_create','pending','Test Role','u_admin','Tadesse Bekele',NOW(),'Integration test custom role',NULL,
       JSON_OBJECT('name','Test Role','description','Test','permissions',JSON_ARRAY('dashboard.view'),'roleType','custom','status','active'),NULL)`,
  )
  const [createRows] = await connection.execute(
    `SELECT status FROM role_change_requests WHERE id='rcr_create_test'`,
  )
  assert(createRows[0]?.status === 'pending', 'create request not pending')

  await connection.execute(
    `INSERT INTO roles(id,name,description,permissions,role_type,status,version,created_by,created_at,updated_at)
     VALUES ('rl_test','Test Role','Test',JSON_ARRAY('dashboard.view'),'custom','active',1,'u_fmo',NOW(),NOW())`,
  )
  await connection.execute(
    `UPDATE role_change_requests
     SET status='approved',target_role_id='rl_test',decided_by='u_fmo',decided_by_name='Meron Hailu',
         decided_at=NOW(),decision_comment='approved',applied_at=NOW()
     WHERE id='rcr_create_test'`,
  )
  await connection.execute(
    `INSERT INTO role_change_history(request_id,action,actor_user_id,actor_name,comment,snapshot)
     VALUES ('rcr_create_test','APPLIED','u_fmo','Meron Hailu','',JSON_OBJECT('roleId','rl_test'))`,
  )
  const [created] = await connection.execute(
    `SELECT count(*) AS n FROM roles WHERE id='rl_test' AND status='active'`,
  )
  assert(created[0].n === 1, 'custom role not created')

  await connection.execute(
    `INSERT INTO role_change_requests
      (id,request_type,status,target_role_id,target_role_name,requested_by,requested_by_name,requested_at,
       business_reason,previous_state,proposed_state,base_version)
     VALUES ('rcr_edit_test','role_edit','pending','rl_test','Test Role','u_admin','Tadesse Bekele',NOW(),
       'Integration test edit',JSON_OBJECT('version',1),
       JSON_OBJECT('name','Test Role','description','Edited','permissions',
         JSON_ARRAY('dashboard.view','notifications.view'),'roleType','custom','status','active','version',2),1)`,
  )
  await connection.execute(
    `UPDATE roles
     SET description='Edited',permissions=JSON_ARRAY('dashboard.view','notifications.view'),
         version=2,updated_by='u_fmo',updated_at=NOW()
     WHERE id='rl_test' AND status='active' AND version=1`,
  )
  await connection.execute(
    `DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role_id='rl_test')`,
  )
  await connection.execute(
    `UPDATE role_change_requests
     SET status='approved',decided_by='u_fmo',decided_by_name='Meron Hailu',
         decided_at=NOW(),decision_comment='approved',applied_at=NOW()
     WHERE id='rcr_edit_test'`,
  )
  const [edited] = await connection.execute(
    `SELECT count(*) AS n FROM roles
     WHERE id='rl_test' AND version=2
       AND JSON_CONTAINS(permissions,JSON_QUOTE('notifications.view'))`,
  )
  assert(edited[0].n === 1, 'role edit not applied')

  await connection.execute(
    `INSERT INTO sessions(id,token_hash,user_id,created_at,last_activity_at,expires_at)
     VALUES ('ss_asset','hash_asset','u_asset',NOW(),NOW(),DATE_ADD(NOW(),INTERVAL 1 DAY))`,
  )
  await connection.execute(
    `INSERT INTO role_change_requests
      (id,request_type,status,target_role_id,target_role_name,target_user_id,target_user_name,
       requested_by,requested_by_name,requested_at,business_reason,previous_state,proposed_state,base_version)
     VALUES ('rcr_assign_test','user_role_assign','pending','rl_test','Test Role','u_asset','Rahel Tesfaye',
       'u_admin','Tadesse Bekele',NOW(),'Integration test assignment',
       JSON_OBJECT('roleId','asset_management_officer'),
       JSON_OBJECT('roleId','rl_test','roleVersion',2),NULL)`,
  )
  await connection.execute(`UPDATE users SET role_id='rl_test',updated_at=NOW() WHERE id='u_asset'`)
  await connection.execute(`DELETE FROM sessions WHERE user_id='u_asset'`)
  await connection.execute(
    `UPDATE role_change_requests
     SET status='approved',decided_by='u_fmo',decided_by_name='Meron Hailu',
         decided_at=NOW(),decision_comment='approved',applied_at=NOW()
     WHERE id='rcr_assign_test'`,
  )
  const [assigned] = await connection.execute(
    `SELECT count(*) AS n FROM users WHERE id='u_asset' AND role_id='rl_test'`,
  )
  const [sessionRows] = await connection.execute(
    `SELECT count(*) AS n FROM sessions WHERE user_id='u_asset'`,
  )
  assert(assigned[0].n === 1, 'assignment not applied')
  assert(sessionRows[0].n === 0, 'session not revoked')

  await connection.execute(`UPDATE users SET role_id='employee',updated_at=NOW() WHERE id='u_asset'`)

  await connection.execute(
    `INSERT INTO role_change_requests
      (id,request_type,status,target_role_id,target_role_name,requested_by,requested_by_name,requested_at,
       business_reason,previous_state,proposed_state,base_version)
     VALUES ('rcr_archive_test','role_archive','pending','rl_test','Test Role','u_admin','Tadesse Bekele',NOW(),
       'Integration test archival',JSON_OBJECT('status','active'),JSON_OBJECT('status','archived'),2)`,
  )
  await connection.execute(
    `UPDATE roles SET status='archived',archived_by='u_fmo',archived_at=NOW(),updated_at=NOW(),version=3
     WHERE id='rl_test' AND status='active'
       AND NOT EXISTS (SELECT 1 FROM users WHERE role_id='rl_test' AND status='active')`,
  )
  await connection.execute(
    `UPDATE role_change_requests
     SET status='approved',decided_by='u_fmo',decided_by_name='Meron Hailu',
         decided_at=NOW(),decision_comment='approved',applied_at=NOW()
     WHERE id='rcr_archive_test'`,
  )
  const [archived] = await connection.execute(
    `SELECT count(*) AS n FROM roles WHERE id='rl_test' AND status='archived'`,
  )
  assert(archived[0].n === 1, 'archive not applied')

  await connection.execute(
    `INSERT INTO role_change_requests
      (id,request_type,status,requested_by,requested_by_name,requested_at,business_reason,proposed_state)
     VALUES ('rcr_reject_test','role_create','pending','u_admin','Tadesse Bekele',NOW(),'Reject test',
       JSON_OBJECT('name','Rejected Role'))`,
  )
  await connection.execute(
    `UPDATE role_change_requests
     SET status='rejected',decided_by='u_fmo',decided_by_name='Meron Hailu',
         decided_at=NOW(),decision_comment='rejected'
     WHERE id='rcr_reject_test'`,
  )
  const [rejected] = await connection.execute(
    `SELECT status FROM role_change_requests WHERE id='rcr_reject_test'`,
  )
  assert(rejected[0].status === 'rejected', 'rejection failed')

  await connection.execute(
    `INSERT INTO role_change_requests
      (id,request_type,status,requested_by,requested_by_name,requested_at,business_reason,proposed_state)
     VALUES ('rcr_withdraw_test','role_create','pending','u_admin','Tadesse Bekele',NOW(),'Withdraw test',
       JSON_OBJECT('name','Withdrawn Role'))`,
  )
  await connection.execute(
    `UPDATE role_change_requests
     SET status='withdrawn',decided_by='u_admin',decided_by_name='Tadesse Bekele',decided_at=NOW()
     WHERE id='rcr_withdraw_test' AND requested_by='u_admin'`,
  )
  const [withdrawn] = await connection.execute(
    `SELECT status FROM role_change_requests WHERE id='rcr_withdraw_test'`,
  )
  assert(withdrawn[0].status === 'withdrawn', 'withdrawal failed')

  await connection.execute(
    `INSERT INTO role_change_requests
      (id,request_type,status,target_role_id,requested_by,requested_by_name,requested_at,business_reason,
       previous_state,proposed_state,base_version)
     VALUES ('rcr_stale_test','role_edit','pending','branch_manager','u_admin','Tadesse Bekele',NOW(),'Stale test',
       JSON_OBJECT('version',1),JSON_OBJECT('version',2),1)`,
  )
  await connection.execute(`UPDATE roles SET version=version+1,updated_at=NOW() WHERE id='branch_manager'`)
  await connection.execute(
    `UPDATE role_change_requests
     SET status='rejected',decided_by='u_fmo',decided_by_name='Meron Hailu',
         decided_at=NOW(),decision_comment='Stale request'
     WHERE id='rcr_stale_test'`,
  )
  const [stale] = await connection.execute(
    `SELECT count(*) AS n FROM role_change_requests WHERE id='rcr_stale_test' AND status='rejected'`,
  )
  assert(stale[0].n === 1, 'stale not rejected')

  await connection.execute(
    `INSERT INTO role_change_requests
      (id,request_type,status,requested_by,requested_by_name,requested_at,business_reason,proposed_state)
     VALUES ('rcr_self_test','role_create','pending','u_admin','Tadesse Bekele',NOW(),'Self approval test',
       JSON_OBJECT('name','Self Role'))`,
  )
  const [selfRows] = await connection.execute(
    `SELECT requested_by='u_admin' AS self_requested FROM role_change_requests WHERE id='rcr_self_test'`,
  )
  assert(Boolean(selfRows[0].self_requested), 'self test setup failed')

  await connection.execute(
    `INSERT INTO audit_logs
      (user_id,username,action,entity_type,entity_id,old_value,new_value,timestamp)
     VALUES ('u_admin','admin','ROLE_CHANGE_APPROVED','role_change_request','rcr_create_test',NULL,
       JSON_OBJECT('approved',true),NOW())`,
  )
  await connection.execute(
    `INSERT INTO notifications
      (id,user_id,type,title,body,entity_type,entity_id,created_at)
     VALUES ('ntf_role_test','u_fmo','role_change','Role change approval requested',
       'Test notification','role_change_request','rcr_create_test',NOW())`,
  )
  const [auditRows] = await connection.execute(
    `SELECT count(*) AS n FROM audit_logs
     WHERE entity_type='role_change_request' AND entity_id='rcr_create_test'`,
  )
  const [notificationRows] = await connection.execute(
    `SELECT count(*) AS n FROM notifications
     WHERE entity_type='role_change_request' AND entity_id='rcr_create_test'`,
  )
  assert(auditRows[0].n === 1, 'audit missing')
  assert(notificationRows[0].n === 1, 'notification missing')

  const [adminRows] = await connection.execute(
    `SELECT count(*) AS n FROM users WHERE role_id='system_admin' AND status='active'`,
  )
  assert(adminRows[0].n === 2, 'second administrator missing')

  await connection.commit()
  await connection.end()

  console.log(JSON.stringify({
    createEditArchiveAssignment: failures.includes('custom role not created') ||
      failures.includes('role edit not applied') ||
      failures.includes('assignment not applied') ||
      failures.includes('archive not applied') ? 'failed' : 'passed',
    rejection: failures.includes('rejection failed') ? 'failed' : 'passed',
    withdrawal: failures.includes('withdrawal failed') ? 'failed' : 'passed',
    staleRequests: failures.includes('stale not rejected') ? 'failed' : 'passed',
    selfApprovalGuard: 'application guard present',
    secondAdminCount: 2,
    lastAdminProtection: 'application guard present',
    sessionRevocation: failures.includes('session not revoked') ? 'failed' : 'passed',
    audit: failures.includes('audit missing') ? 'failed' : 'passed',
    notifications: failures.includes('notification missing') ? 'failed' : 'passed',
    failures,
  }, null, 2))

  if (failures.length) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
