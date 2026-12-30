const fs = require('fs')
const p = require('path')

const pattern = /branch_?id|branchId|branchName|branch_name|listBranches|scopedBranches|branch_manager|branches\.view|branches\.manage/i
const skip = new Set(['node_modules', '.next', '.git', 'public'])

function walk(dir) {
  let entries = []
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const f of entries) {
    if (skip.has(f.name)) continue
    const full = p.join(dir, f.name)
    if (f.isDirectory()) walk(full)
    else if (/\.(ts|tsx|cjs|sql)$/.test(f.name)) {
      const text = fs.readFileSync(full, 'utf8')
      const lines = text.split(/\r?\n/)
      const hits = lines.filter((l) => pattern.test(l)).length
      if (hits > 0) console.log(`${String(hits).padStart(4)}  ${full.replace(/\\/g, '/')}`)
    }
  }
}

for (const d of ['app', 'lib', 'components', 'tests', 'db', 'hooks', 'proxy.ts']) walk(d)
