const mysql = require('mysql2/promise')

async function main() {
  const conn = await mysql.createConnection({ host: 'localhost', port: 3306, user: 'sidama', password: 'sidama', database: 'sidama_iam' })
  const tables = ['districts', 'branches', 'departments', 'locations', 'users', 'item_requests', 'fixed_assets', 'clearances', 'goods_issue_vouchers', 'goods_receiving_vouchers', 'verification_rounds']
  for (const t of tables) {
    const [cols] = await conn.query(
      `SELECT column_name AS name, column_type AS type, is_nullable AS nullable, column_key AS \`key\`, column_default AS dflt
       FROM information_schema.columns WHERE table_schema = 'sidama_iam' AND table_name = ? ORDER BY ordinal_position`,
      [t],
    )
    if (cols.length === 0) { console.log(`\n== ${t}: (missing)`); continue }
    console.log(`\n== ${t}`)
    for (const c of cols) console.log(`  ${c.name.padEnd(32)} ${c.type.padEnd(28)} null=${c.nullable} key=${c.key} default=${c.dflt}`)
    const [fks] = await conn.query(
      `SELECT column_name AS col, referenced_table_name AS refTable, referenced_column_name AS refCol
       FROM information_schema.key_column_usage
       WHERE table_schema = 'sidama_iam' AND table_name = ? AND referenced_table_name IS NOT NULL`,
      [t],
    )
    for (const fk of fks) console.log(`  FK ${fk.col} -> ${fk.refTable}.${fk.refCol}`)
  }
  const [roles] = await conn.query('SELECT id, permissions FROM roles ORDER BY id')
  console.log('\n== ROLE PERMISSIONS (scope + org perms)')
  for (const r of roles) {
    const perms = typeof r.permissions === 'string' ? JSON.parse(r.permissions) : r.permissions
    const interesting = perms.filter((p) => /scope|branch|department|location|users/.test(p))
    console.log(`${r.id}: ${interesting.join(', ')}`)
  }
  const [counts] = await conn.query(`SELECT 'users' t, COUNT(*) n FROM users UNION ALL SELECT 'requests', COUNT(*) FROM item_requests UNION ALL SELECT 'assets', COUNT(*) FROM fixed_assets UNION ALL SELECT 'stock_tx', COUNT(*) FROM stock_transactions UNION ALL SELECT 'giv', COUNT(*) FROM goods_issue_vouchers UNION ALL SELECT 'grv', COUNT(*) FROM goods_receiving_vouchers UNION ALL SELECT 'returns', COUNT(*) FROM item_returns UNION ALL SELECT 'adjustments', COUNT(*) FROM stock_adjustments UNION ALL SELECT 'clearances', COUNT(*) FROM clearances UNION ALL SELECT 'notifications', COUNT(*) FROM notifications`)
  console.log('\n== ROW COUNTS', JSON.stringify(counts))
  await conn.end()
}
main().catch((e) => { console.error(e); process.exit(1) })
