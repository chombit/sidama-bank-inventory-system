import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const clearances = readFileSync('lib/server/queries-clearances.ts', 'utf8')

describe('clearance regressions', () => {
  it('only subtracts fully resolved returns when computing clearance outstanding quantities', () => {
    // A closed/restocked/disposed return is resolved and must not keep the item outstanding.
    expect(clearances).toContain("AND r.status IN ('closed','restocked','disposed')")
    expect(clearances).not.toContain("AND r.status NOT IN ('closed','cancelled','restocked')")
  })

  it('refuses to complete a clearance that is already cleared', () => {
    expect(clearances).toContain("if (['completed', 'not_cleared', 'cleared'].includes(clearance.status))")
    expect(clearances).toContain("throw new ClearanceError('This clearance is already closed.')")
  })
})
