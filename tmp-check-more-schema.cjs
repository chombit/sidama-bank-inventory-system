const mysql = require('mysql2/promise')

async function main() {
  const conn = await mysql.createConnection({ host: 'localhost', port: 3306, user: 'sidama', password: 'sidama', database: 'sidama_iam' })
  for (const t of ['item_returns', 'return_inspections', 'stock_adjustments', 'asset_events', 'goods_receiving_vouchers', 'locations']) {
    const [cols] = await conn.query(
      `SELECT column_name AS name, column_type AS type, is_nullable AS nullable, column_default AS dflt
       FROM information_schema.columns WHERE table_schema='sidama_iam' AND table_name=? ORDER BY ordinal_position`, [t])
    console.log(`\n== ${t}`)
    for (const c of cols) console.log(`  ${c.name.padEnd(30)} ${c.type.padEnd(24)} null=${c.nullable} default=${c.dflt}`)
  }
  const [triggers] = await conn.query(
    `SELECT trigger_name AS name, event_object_table AS tbl, action_timing AS timing, event_manipulation AS ev
     FROM information_schema.triggers WHERE trigger_schema='sidama_iam' ORDER BY trigger_name`)
  console.log('\n== TRIGGERS', JSON.stringify(triggers))
  const [views] = await conn.query(`SELECT table_name AS name FROM information_schema.views WHERE table_schema='sidama_iam'`)
  console.log('\n== VIEWS', JSON.stringify(views))
  const [dist] = await conn.query(`SELECT * FROM item_returns LIMIT 3`)
  console.log('\n== item_returns sample keys', Object.keys(dist[0] || {}).join(', '))
  const [fks] = await conn.query(
    `SELECT table_name AS tbl, column_name AS col, referenced_table_name AS ref
     FROM information_schema.key_column_usage WHERE table_schema='sidama_iam' AND referenced_table_name IN ('locations','departments','branches') ORDER BY table_name, column_name`)
  console.log('\n== FK references to locations/departments/branches:')
  for (const f of fks) console.log(`  ${f.tbl}.${f.col} -> ${f.ref}`)
  await conn.end()
}
main().catch((e) => { console.error(e); process.exit(1) })
