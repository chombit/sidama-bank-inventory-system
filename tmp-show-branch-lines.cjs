const fs = require('fs')
const files = [
  'app/actions/adjustments.ts', 'app/actions/assets.ts', 'app/actions/grv.ts', 'app/actions/records.ts',
  'app/actions/returns.ts', 'app/actions/unlisted.ts',
  'lib/server/queries-returns.ts', 'lib/server/queries-serials.ts', 'lib/server/queries-asset-maintenance.ts',
  'lib/server/queries-asset-losses.ts', 'lib/server/queries-asset-disposals.ts', 'lib/server/queries-return-repair-disposal.ts',
]
const pattern = /branch_?id|branchId|branchName|branch_name|branchScope|canAccessBranch|listBranches|scopedBranches|branches/i
for (const f of files) {
  const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/)
  console.log(`\n=== ${f} (${lines.length} lines)`)
  lines.forEach((line, i) => { if (pattern.test(line)) console.log(`${String(i + 1).padStart(4)}: ${line.trim().slice(0, 200)}`) })
}
