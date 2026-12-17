import 'server-only'
import type { SqlRunner } from './db'
import { newId, now, sql, transaction } from './db'
import type { SessionContext } from './session'
import { writeAudit } from './audit'

export class FinanceError extends Error {}

export function halfUpMoney(value: number): number {
  if (!Number.isFinite(value)) throw new FinanceError('Invalid financial amount.')
  if (Math.abs(value) > 999_999_999_999.99) throw new FinanceError('Financial amount exceeds DECIMAL(14,2).')
  const [mantissa, exponentText] = Math.abs(value).toString().toLowerCase().split('e')
  const exponent = Number(exponentText ?? 0)
  const [integer, fraction = ''] = mantissa.split('.')
  const digits = `${integer}${fraction}`
  const centsEnd = integer.length + exponent + 2
  const centsText = centsEnd <= 0
    ? '0'
    : `${digits.slice(0, centsEnd)}${'0'.repeat(Math.max(0, centsEnd - digits.length))}` || '0'
  const cents = Number(centsText || '0')
  const roundDigit = centsEnd >= 0 ? digits[centsEnd] : undefined
  const rounded = cents + (roundDigit && roundDigit >= '5' ? 1 : 0)
  return (value < 0 ? -rounded : rounded) / 100
}

export function straightLineMonthly(cost: number, residual: number, months: number): number {
  if (months <= 0) throw new FinanceError('Useful life must be greater than zero.')
  return halfUpMoney((cost - residual) / months)
}

export function decliningBalanceMonthly(opening: number, rate: number, residual: number): number {
  if (rate <= 0) throw new FinanceError('Annual declining-balance rate is required.')
  return halfUpMoney(Math.min(opening * rate / 100 / 12, Math.max(0, opening - residual)))
}

export async function listFinancePolicies() {
  return sql<{
    id: string; name: string; category: string | null; method: 'straight_line' | 'declining_balance'
    usefulLifeMonths: number; residualPercent: number; annualRate: number | null
    capitalizationThreshold: number; status: 'draft' | 'active' | 'retired'; demo: number
    startConvention: 'same_month' | 'next_month'; frequency: 'monthly' | 'quarterly' | 'annual'
    preparedByName: string; approvedByName: string | null
  }>(
    `SELECT fp.id,fp.name,fp.category,fp.method,fp.useful_life_months AS \`usefulLifeMonths\`,
            fp.residual_percent AS \`residualPercent\`,fp.annual_rate AS \`annualRate\`,
            fp.capitalization_threshold AS \`capitalizationThreshold\`,fp.status,fp.demo,
            fp.start_convention AS \`startConvention\`,fp.frequency,
            p.full_name AS \`preparedByName\`,a.full_name AS \`approvedByName\`
     FROM finance_policies fp
     JOIN users p ON p.id=fp.prepared_by
     LEFT JOIN users a ON a.id=fp.approved_by
     ORDER BY fp.created_at DESC`,
  )
}

export async function listAssetFinanceSummary() {
  return sql<{
    assetId: string; assetCode: string; assetName: string; category: string
    acquisitionCost: number | null; accumulatedDepreciation: number; netBookValue: number | null; capitalized: boolean
    policyId: string | null; policyName: string | null; method: 'straight_line' | 'declining_balance' | null
    usefulLifeMonths: number | null; residualValue: number | null; depreciationStartDate: string | null
  }>(
    `SELECT a.id AS \`assetId\`,a.asset_code AS \`assetCode\`,a.name AS \`assetName\`,a.category,
            afp.capitalized_cost AS \`acquisitionCost\`,
            COALESCE((SELECT SUM(de.depreciation_amount) FROM depreciation_entries de
              JOIN depreciation_runs dr ON dr.id=de.run_id AND dr.status='posted'
              WHERE de.asset_id=a.id),0) AS \`accumulatedDepreciation\`,
            CASE WHEN afp.asset_id IS NULL THEN NULL ELSE GREATEST(afp.capitalized_cost
              +COALESCE((SELECT SUM(ar.adjustment) FROM asset_revaluations ar
                WHERE ar.asset_id=a.id AND ar.status='approved'),0)
              -COALESCE((SELECT SUM(de.depreciation_amount) FROM depreciation_entries de
                JOIN depreciation_runs dr ON dr.id=de.run_id AND dr.status='posted'
                WHERE de.asset_id=a.id),0)
              -COALESCE((SELECT SUM(ai.impairment_amount) FROM asset_impairments ai
                WHERE ai.asset_id=a.id AND ai.status='approved'),0),0) END AS \`netBookValue\`,
                afp.asset_id IS NOT NULL AS capitalized,afp.policy_id AS \`policyId\`,
                fp.name AS \`policyName\`,afp.method,
                afp.useful_life_months AS \`usefulLifeMonths\`,afp.residual_value AS \`residualValue\`,
                afp.depreciation_start_date AS \`depreciationStartDate\`
     FROM fixed_assets a LEFT JOIN asset_financial_profiles afp ON afp.asset_id=a.id
     LEFT JOIN finance_policies fp ON fp.id=afp.policy_id
     WHERE a.status<> 'disposed' ORDER BY a.asset_code`,
  )
}

export async function createFinancePolicy(ctx: SessionContext, input: {
  name: string; category: string | null; method: 'straight_line' | 'declining_balance'
  usefulLifeMonths: number; residualPercent: number; annualRate: number | null; capitalizationThreshold: number
  startConvention: 'same_month' | 'next_month'; frequency: 'monthly' | 'quarterly' | 'annual'
}) {
  return transaction(async (tx) => {
    if (input.usefulLifeMonths <= 0) throw new FinanceError('Useful life must be greater than zero.')
    if (input.residualPercent < 0 || input.residualPercent >= 100) throw new FinanceError('Residual percent must be 0 to 99.99.')
    if (input.method === 'declining_balance' && (!input.annualRate || input.annualRate <= 0)) throw new FinanceError('Annual rate is required.')
    const id = newId('fpol')
    await tx.query(
      `INSERT INTO finance_policies
       (id,name,category,method,useful_life_months,residual_percent,annual_rate,start_convention,frequency,
        capitalization_threshold,switch_to_straight_line,status,demo,prepared_by,created_at,updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,'draft',0,$11,$12,$12)`,
      [id, input.name, input.category, input.method, input.usefulLifeMonths, input.residualPercent,
       input.method === 'declining_balance' ? input.annualRate : null,
       input.startConvention, input.frequency, halfUpMoney(input.capitalizationThreshold), ctx.user.id, now()],
    )
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'FINANCE_POLICY_PREPARED',
      entityType: 'finance_policy', entityId: id, newValue: { status: 'draft', demo: false } }, tx.query)
    return { id }
  })
}

export async function approveFinancePolicy(ctx: SessionContext, id: string) {
  return transaction(async (tx) => {
    const policy = await tx.queryOne<{ status: string; demo: number; preparedBy: string }>(
      `SELECT status,demo,prepared_by AS \`preparedBy\` FROM finance_policies WHERE id=$1 FOR UPDATE`, [id],
    )
    if (!policy) throw new FinanceError('Policy not found.')
    if (policy.demo) throw new FinanceError('Demo policies cannot be approved.')
    if (policy.status !== 'draft') throw new FinanceError('Only draft policies can be approved.')
    if (policy.preparedBy === ctx.user.id) throw new FinanceError('A Finance Officer cannot approve their own policy.')
    await tx.query(`UPDATE finance_policies SET status='active',approved_by=$1,approved_at=$2,updated_at=$2 WHERE id=$3`,
      [ctx.user.id, now(), id])
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'FINANCE_POLICY_APPROVED',
      entityType: 'finance_policy', entityId: id, newValue: { status: 'active', demo: false } }, tx.query)
    return { id }
  })
}

export async function retireFinancePolicy(ctx: SessionContext, id: string) {
  return transaction(async (tx) => {
    const policy = await tx.queryOne<{ status: string; demo: number }>(
      `SELECT status,demo FROM finance_policies WHERE id=$1 FOR UPDATE`, [id])
    if (!policy) throw new FinanceError('Policy not found.')
    if (policy.demo) throw new FinanceError('Demo policies are already blocked from financial processing.')
    if (policy.status === 'retired') throw new FinanceError('This policy is already retired.')
    const draft = await tx.queryOne<{ id: string }>(
      `SELECT id FROM depreciation_runs WHERE policy_id=$1 AND status='draft' LIMIT 1`, [id])
    if (draft) throw new FinanceError('Post or reverse draft depreciation runs before retiring this policy.')
    const timestamp = now()
    await tx.query(`UPDATE finance_policies SET status='retired',updated_at=$1 WHERE id=$2`, [timestamp, id])
    await writeAudit({
      userId: ctx.user.id, username: ctx.user.username, action: 'FINANCE_POLICY_RETIRED',
      entityType: 'finance_policy', entityId: id,
      oldValue: { status: policy.status }, newValue: { status: 'retired' },
    }, tx.query)
    return { id }
  })
}

export interface FinancialPeriod {
  id: string
  label: string
  periodStart: string
  periodEnd: string
  status: 'open' | 'locked'
  lockedByName: string | null
  lockedAt: string | null
}

export async function listFinancialPeriods() {
  return sql<FinancialPeriod>(
    `SELECT fp.id,fp.label,fp.period_start AS \`periodStart\`,fp.period_end AS \`periodEnd\`,
            fp.status,u.full_name AS \`lockedByName\`,fp.locked_at AS \`lockedAt\`
     FROM financial_periods fp LEFT JOIN users u ON u.id=fp.locked_by
     ORDER BY fp.period_start DESC`,
  )
}

export async function createFinancialPeriod(ctx: SessionContext, input: {
  label: string
  periodStart: string
  periodEnd: string
}) {
  if (!isIsoDate(input.periodStart) || !isIsoDate(input.periodEnd) || input.periodEnd < input.periodStart) {
    throw new FinanceError('Enter a valid period with an end date on or after its start date.')
  }
  return transaction(async (tx) => {
    const overlapping = await tx.queryOne<{ id: string }>(
      `SELECT id FROM financial_periods WHERE period_start <= $1 AND period_end >= $2 LIMIT 1 FOR UPDATE`,
      [input.periodEnd, input.periodStart],
    )
    if (overlapping) throw new FinanceError('Financial periods cannot overlap.')
    const id = newId('fper')
    await tx.query(
      `INSERT INTO financial_periods (id,period_start,period_end,label,status,created_at)
       VALUES ($1,$2,$3,$4,'open',$5)`,
      [id, input.periodStart, input.periodEnd, input.label, now()],
    )
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'FINANCIAL_PERIOD_CREATED',
      entityType: 'financial_period', entityId: id,
      newValue: { label: input.label, periodStart: input.periodStart, periodEnd: input.periodEnd } }, tx.query)
    return { id }
  })
}

export async function lockFinancialPeriod(ctx: SessionContext, id: string) {
  return transaction(async (tx) => {
    const period = await tx.queryOne<{ status: string; periodStart: string; periodEnd: string }>(
      `SELECT status,period_start AS \`periodStart\`,period_end AS \`periodEnd\`
       FROM financial_periods WHERE id=$1 FOR UPDATE`,
      [id],
    )
    if (!period) throw new FinanceError('Financial period not found.')
    if (period.status !== 'open') throw new FinanceError('This financial period is already locked.')
    const draft = await tx.queryOne<{ id: string }>(
      `SELECT id FROM depreciation_runs WHERE status='draft'
       AND period_start=$1 AND period_end=$2 LIMIT 1`,
      [period.periodStart, period.periodEnd],
    )
    if (draft) throw new FinanceError('Post or reverse draft depreciation runs before locking this period.')
    const timestamp = now()
    await tx.query(`UPDATE financial_periods SET status='locked',locked_by=$1,locked_at=$2 WHERE id=$3`,
      [ctx.user.id, timestamp, id])
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'FINANCIAL_PERIOD_LOCKED',
      entityType: 'financial_period', entityId: id, newValue: { status: 'locked' } }, tx.query)
    return { id }
  })
}

export interface DepreciationRun {
  id: string
  reference: string
  policyId: string
  policyName: string
  periodStart: string
  periodEnd: string
  status: 'draft' | 'posted' | 'reversed'
  totalAmount: number
  entryCount: number
  preparedByName: string
  postedAt: string | null
}

export async function listDepreciationRuns() {
  return sql<DepreciationRun>(
    `SELECT dr.id,dr.reference,dr.policy_id AS \`policyId\`,fp.name AS \`policyName\`,
            dr.period_start AS \`periodStart\`,dr.period_end AS \`periodEnd\`,dr.status,
            dr.total_amount AS \`totalAmount\`,dr.entry_count AS \`entryCount\`,
            u.full_name AS \`preparedByName\`,dr.posted_at AS \`postedAt\`
     FROM depreciation_runs dr JOIN finance_policies fp ON fp.id=dr.policy_id
     JOIN users u ON u.id=dr.prepared_by
     ORDER BY dr.period_start DESC,dr.created_at DESC`,
  )
}

export async function listAssetFinancialTransactions() {
  return sql<{
    id: string
    assetId: string
    assetCode: string
    assetName: string
    transactionType: string
    amount: number
    effectiveDate: string
    sourceType: string
    sourceId: string
    description: string
    glStatus: string
    reversalOfTransactionId: string | null
  }>(
    `SELECT t.id,t.asset_id AS \`assetId\`,a.asset_code AS \`assetCode\`,a.name AS \`assetName\`,
            t.transaction_type AS \`transactionType\`,t.amount,t.effective_date AS \`effectiveDate\`,
            t.source_type AS \`sourceType\`,t.source_id AS \`sourceId\`,t.description,t.gl_status AS \`glStatus\`,
            t.reversal_of_transaction_id AS \`reversalOfTransactionId\`
     FROM asset_financial_transactions t JOIN fixed_assets a ON a.id=t.asset_id
     ORDER BY t.effective_date DESC,t.created_at DESC`,
  )
}

export async function listAssetValuations() {
  const [revaluations, impairments] = await Promise.all([
    sql<{
      id: string; assetId: string; assetCode: string; assetName: string; date: string
      previousCarrying: number; adjustment: number; status: string; requestedByName: string
      approvedByName: string | null; evidenceReference: string | null; kind: 'revaluation'
    }>(
      `SELECT ar.id,ar.asset_id AS \`assetId\`,a.asset_code AS \`assetCode\`,a.name AS \`assetName\`,
              ar.valuation_date AS \`date\`,ar.previous_carrying AS \`previousCarrying\`,
              ar.adjustment,ar.status,ru.full_name AS \`requestedByName\`,au.full_name AS \`approvedByName\`,
              ar.evidence_reference AS \`evidenceReference\`,'revaluation' AS \`kind\`
       FROM asset_revaluations ar JOIN fixed_assets a ON a.id=ar.asset_id
       JOIN users ru ON ru.id=ar.requested_by LEFT JOIN users au ON au.id=ar.approved_by
       ORDER BY ar.valuation_date DESC`,
    ),
    sql<{
      id: string; assetId: string; assetCode: string; assetName: string; date: string
      previousCarrying: number; adjustment: number; status: string; requestedByName: string
      approvedByName: string | null; evidenceReference: string | null; kind: 'impairment'
    }>(
      `SELECT ai.id,ai.asset_id AS \`assetId\`,a.asset_code AS \`assetCode\`,a.name AS \`assetName\`,
              ai.assessment_date AS \`date\`,ai.previous_carrying AS \`previousCarrying\`,
              -ai.impairment_amount AS \`adjustment\`,ai.status,ru.full_name AS \`requestedByName\`,
              au.full_name AS \`approvedByName\`,ai.evidence_reference AS \`evidenceReference\`,
              'impairment' AS \`kind\`
       FROM asset_impairments ai JOIN fixed_assets a ON a.id=ai.asset_id
       JOIN users ru ON ru.id=ai.requested_by LEFT JOIN users au ON au.id=ai.approved_by
       ORDER BY ai.assessment_date DESC`,
    ),
  ])
  return [...revaluations, ...impairments].sort((a, b) => b.date.localeCompare(a.date))
}

export async function listDisposalFinancialReview() {
  return sql<{
    id: string
    reference: string
    assetCode: string
    assetName: string
    disposedAt: string
    proceedsAmount: number
    disposalCosts: number
    netBookValue: number | null
    gainLoss: number | null
    financialStatus: string
    capitalized: boolean
  }>(
    `SELECT d.id,d.reference,a.asset_code AS \`assetCode\`,a.name AS \`assetName\`,
            d.disposed_at AS \`disposedAt\`,d.proceeds_amount AS \`proceedsAmount\`,
            d.disposal_costs AS \`disposalCosts\`,d.net_book_value AS \`netBookValue\`,
            d.gain_loss AS \`gainLoss\`,d.financial_status AS \`financialStatus\`,
            afp.asset_id IS NOT NULL AS capitalized
     FROM asset_disposals d JOIN fixed_assets a ON a.id=d.asset_id
     LEFT JOIN asset_financial_profiles afp ON afp.asset_id=a.id
     WHERE d.status='completed' ORDER BY d.disposed_at DESC`,
  )
}

function isIsoDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function monthCount(start: string, end: string) {
  const [startYear, startMonth] = start.slice(0, 7).split('-').map(Number)
  const [endYear, endMonth] = end.slice(0, 7).split('-').map(Number)
  return (endYear - startYear) * 12 + endMonth - startMonth + 1
}

async function findOpenPeriod(tx: SqlRunner, date: string) {
  const period = await tx.queryOne<{ id: string; periodStart: string; periodEnd: string }>(
    `SELECT id,period_start AS \`periodStart\`,period_end AS \`periodEnd\`
     FROM financial_periods WHERE status='open' AND period_start<=$1 AND period_end>=$1
     LIMIT 1 FOR UPDATE`,
    [date],
  )
  if (!period) throw new FinanceError('An open financial period must cover this effective date.')
  return period
}

async function carryingValueAt(tx: SqlRunner, assetId: string, date: string) {
  const profile = await tx.queryOne<{
    capitalizedCost: number
    residualValue: number
    usefulLifeMonths: number
    depreciationStartDate: string
    method: 'straight_line' | 'declining_balance'
    annualRate: number | null
    policyId: string
  }>(
    `SELECT capitalized_cost AS \`capitalizedCost\`,residual_value AS \`residualValue\`,
            useful_life_months AS \`usefulLifeMonths\`,depreciation_start_date AS \`depreciationStartDate\`,
            method,annual_rate AS \`annualRate\`,policy_id AS \`policyId\`
     FROM asset_financial_profiles WHERE asset_id=$1`,
    [assetId],
  )
  if (!profile) throw new FinanceError('This asset has no approved financial profile; historical values are not inferred.')
  const totals = await tx.queryOne<{ depreciation: number; revaluation: number; impairment: number }>(
    `SELECT
       COALESCE((SELECT SUM(de.depreciation_amount) FROM depreciation_entries de
         JOIN depreciation_runs dr ON dr.id=de.run_id AND dr.status='posted'
         WHERE de.asset_id=$1 AND de.period_end<$2),0) AS \`depreciation\`,
       COALESCE((SELECT SUM(ar.adjustment) FROM asset_revaluations ar
         WHERE ar.asset_id=$1 AND ar.status='approved' AND ar.valuation_date<$2),0) AS \`revaluation\`,
       COALESCE((SELECT SUM(ai.impairment_amount) FROM asset_impairments ai
         WHERE ai.asset_id=$1 AND ai.status='approved' AND ai.assessment_date<$2),0) AS \`impairment\``,
    [assetId, date],
  )
  const nbv = halfUpMoney(Math.max(0, Number(profile.capitalizedCost) + Number(totals?.revaluation ?? 0)
    - Number(totals?.depreciation ?? 0) - Number(totals?.impairment ?? 0)))
  return { ...profile, nbv }
}

export async function calculateDepreciation(ctx: SessionContext, policyId: string, periodId: string) {
  return transaction(async (tx) => {
    const period = await tx.queryOne<{ id: string; periodStart: string; periodEnd: string; status: string }>(
      `SELECT id,period_start AS \`periodStart\`,period_end AS \`periodEnd\`,status
       FROM financial_periods WHERE id=$1 FOR UPDATE`,
      [periodId],
    )
    if (!period || period.status !== 'open') throw new FinanceError('Choose an open financial period.')
    const policy = await tx.queryOne<{
      id: string
      name: string
      method: 'straight_line' | 'declining_balance'
      usefulLifeMonths: number
      frequency: 'monthly' | 'quarterly' | 'annual'
      demo: number
      status: string
    }>(
      `SELECT id,name,method,useful_life_months AS \`usefulLifeMonths\`,frequency,demo,status
       FROM finance_policies WHERE id=$1 FOR UPDATE`,
      [policyId],
    )
    if (!policy || policy.status !== 'active' || policy.demo) {
      throw new FinanceError('Depreciation requires an approved, active, non-demo Finance policy.')
    }
    const months = monthCount(period.periodStart, period.periodEnd)
    const expectedMonths = policy.frequency === 'monthly' ? 1 : policy.frequency === 'quarterly' ? 3 : 12
    if (months !== expectedMonths) throw new FinanceError(`The selected policy requires a ${policy.frequency} period.`)
    if (await tx.queryOne<{ id: string }>(
      `SELECT id FROM depreciation_runs WHERE policy_id=$1 AND period_start=$2 AND period_end=$3 LIMIT 1`,
      [policyId, period.periodStart, period.periodEnd],
    )) throw new FinanceError('A depreciation run already exists for this policy and period.')
    const profiles = await tx.query<{
      assetId: string
      residualValue: number
      usefulLifeMonths: number
      depreciationStartDate: string
      method: 'straight_line' | 'declining_balance'
      annualRate: number | null
    }>(
      `SELECT afp.asset_id AS \`assetId\`,afp.residual_value AS \`residualValue\`,
              afp.useful_life_months AS \`usefulLifeMonths\`,
              afp.depreciation_start_date AS \`depreciationStartDate\`,afp.method,afp.annual_rate AS \`annualRate\`
       FROM asset_financial_profiles afp JOIN fixed_assets a ON a.id=afp.asset_id
       WHERE afp.policy_id=$1 AND afp.status='active' AND a.status<>'disposed'
         AND afp.depreciation_start_date<=$2
       ORDER BY afp.asset_id FOR UPDATE`,
      [policyId, period.periodEnd],
    )
    const id = newId('dpr')
    let reference: string
    do reference = `DPR-${new Date().getFullYear()}-${newId('dpr').slice(-8).toUpperCase()}`
    while (await tx.queryOne<{ id: string }>(`SELECT id FROM depreciation_runs WHERE reference=$1`, [reference]))
    let totalAmount = 0
    let count = 0
    const timestamp = now()
    await tx.query(
      `INSERT INTO depreciation_runs
       (id,reference,policy_id,period_start,period_end,status,total_amount,entry_count,prepared_by,prepared_at,created_at)
       VALUES ($1,$2,$3,$4,$5,'draft',0,0,$6,$7,$7)`,
      [id, reference, policy.id, period.periodStart, period.periodEnd, ctx.user.id, timestamp],
    )
    for (const asset of profiles) {
      if (asset.depreciationStartDate > period.periodEnd) continue
      const carrying = await carryingValueAt(tx, asset.assetId, period.periodStart)
      const elapsed = Math.max(0, monthCount(asset.depreciationStartDate, period.periodStart) - 1)
      const remainingLife = Math.max(1, Number(asset.usefulLifeMonths) - elapsed)
      const openingNbv = carrying.nbv
      const depreciable = Math.max(0, openingNbv - Number(asset.residualValue))
      const amount = asset.method === 'straight_line'
        ? halfUpMoney(Math.min(depreciable, (depreciable / remainingLife) * months))
        : halfUpMoney(Math.min(depreciable, openingNbv * Number(asset.annualRate ?? 0) / 100 * months / 12))
      if (amount <= 0) continue
      const accumulated = await tx.queryOne<{ amount: number }>(
        `SELECT COALESCE(SUM(de.depreciation_amount),0) AS amount FROM depreciation_entries de
         JOIN depreciation_runs dr ON dr.id=de.run_id AND dr.status='posted' WHERE de.asset_id=$1`,
        [asset.assetId],
      )
      await tx.query(
        `INSERT INTO depreciation_entries
         (run_id,asset_id,period_start,period_end,opening_nbv,depreciation_amount,accumulated_after,nbv_after,created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [id, asset.assetId, period.periodStart, period.periodEnd, openingNbv, amount,
         halfUpMoney(Number(accumulated?.amount ?? 0) + amount), halfUpMoney(openingNbv - amount), timestamp],
      )
      totalAmount = halfUpMoney(totalAmount + amount)
      count += 1
    }
    if (count === 0) throw new FinanceError('No active capitalized assets are eligible for depreciation in this period.')
    await tx.query(`UPDATE depreciation_runs SET total_amount=$1,entry_count=$2 WHERE id=$3`, [totalAmount, count, id])
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'DEPRECIATION_RUN_PREPARED',
      entityType: 'depreciation_run', entityId: id,
      newValue: { reference, policyId, periodId, totalAmount, entryCount: count } }, tx.query)
    return { id, reference, totalAmount, entryCount: count }
  })
}

export async function postDepreciationRun(ctx: SessionContext, id: string) {
  return transaction(async (tx) => {
    const run = await tx.queryOne<{
      id: string
      status: string
      periodStart: string
      periodEnd: string
      periodId: string
      entryCount: number
    }>(
      `SELECT dr.id,dr.status,dr.period_start AS \`periodStart\`,dr.period_end AS \`periodEnd\`,
              (SELECT fp.id FROM financial_periods fp WHERE fp.period_start=dr.period_start
                AND fp.period_end=dr.period_end LIMIT 1) AS \`periodId\`,
              dr.entry_count AS \`entryCount\`
       FROM depreciation_runs dr WHERE dr.id=$1 FOR UPDATE`,
      [id],
    )
    if (!run || run.status !== 'draft') throw new FinanceError('Only a draft depreciation run can be posted.')
    if (!run.periodId) throw new FinanceError('The run has no corresponding financial period.')
    const period = await tx.queryOne<{ status: string }>(
      `SELECT status FROM financial_periods WHERE id=$1 FOR UPDATE`, [run.periodId],
    )
    if (period?.status !== 'open') throw new FinanceError('A locked period cannot receive depreciation postings.')
    const entries = await tx.query<{
      assetId: string
      depreciationAmount: number
    }>(
      `SELECT asset_id AS \`assetId\`,depreciation_amount AS \`depreciationAmount\`
       FROM depreciation_entries WHERE run_id=$1 FOR UPDATE`,
      [id],
    )
    if (entries.length !== Number(run.entryCount)) throw new FinanceError('The draft run entries do not match its reviewed count.')
    const posted = await tx.queryOne<{ id: string }>(
      `SELECT de.id FROM depreciation_entries de JOIN depreciation_runs dr ON dr.id=de.run_id
       WHERE dr.status='posted' AND de.period_start=$1 AND de.period_end=$2
         AND de.asset_id IN (SELECT asset_id FROM depreciation_entries WHERE run_id=$3)
       LIMIT 1 FOR UPDATE`,
      [run.periodStart, run.periodEnd, id],
    )
    if (posted) throw new FinanceError('Depreciation is already posted for at least one asset in this period.')
    const timestamp = now()
    for (const entry of entries) {
      await tx.query(
        `INSERT INTO asset_financial_transactions
         (id,asset_id,transaction_type,amount,effective_date,period_id,source_type,source_id,description,
          gl_status,created_by,created_at)
         VALUES ($1,$2,'DEPRECIATION',$3,$4,$5,'depreciation_run',$6,$7,'unposted',$8,$9)`,
        [newId('aft'), entry.assetId, -Number(entry.depreciationAmount), run.periodEnd, run.periodId, id,
         `Depreciation run ${id} for ${run.periodStart} to ${run.periodEnd}.`, ctx.user.id, timestamp],
      )
    }
    await tx.query(`UPDATE depreciation_runs SET status='posted',posted_by=$1,posted_at=$2 WHERE id=$3`,
      [ctx.user.id, timestamp, id])
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'DEPRECIATION_POSTED',
      entityType: 'depreciation_run', entityId: id, newValue: { entryCount: entries.length } }, tx.query)
    return { id, entryCount: entries.length }
  })
}

export async function reverseDepreciationRun(ctx: SessionContext, id: string, reason: string) {
  return transaction(async (tx) => {
    const run = await tx.queryOne<{ status: string; periodStart: string; periodEnd: string }>(
      `SELECT status,period_start AS \`periodStart\`,period_end AS \`periodEnd\`
       FROM depreciation_runs WHERE id=$1 FOR UPDATE`,
      [id],
    )
    if (!run || run.status !== 'posted') throw new FinanceError('Only a posted depreciation run can be reversed.')
    const originals = await tx.query<{ id: string; assetId: string; amount: number; effectiveDate: string; periodId: string | null }>(
      `SELECT id,asset_id AS \`assetId\`,amount,effective_date AS \`effectiveDate\`,period_id AS \`periodId\`
       FROM asset_financial_transactions WHERE transaction_type='DEPRECIATION'
         AND source_type='depreciation_run' AND source_id=$1 FOR UPDATE`,
      [id],
    )
    if (!originals.length) throw new FinanceError('No posted subledger transactions were found to reverse.')
    const timestamp = now()
    const reversalDate = timestamp.slice(0, 10)
    const period = await findOpenPeriod(tx, reversalDate)
    for (const original of originals) {
      await tx.query(
        `INSERT INTO asset_financial_transactions
         (id,asset_id,transaction_type,amount,effective_date,period_id,source_type,source_id,description,
          reversal_of_transaction_id,gl_status,created_by,created_at)
         VALUES ($1,$2,'REVERSAL',$3,$4,$5,'depreciation_reversal',$6,$7,$8,'unposted',$9,$10)`,
        [newId('aft'), original.assetId, -Number(original.amount), reversalDate, period.id,
         original.id, `${reason} Reversal of ${original.id}.`, original.id, ctx.user.id, timestamp],
      )
    }
    await tx.query(`UPDATE depreciation_runs SET status='reversed',reversed_by=$1,reversed_at=$2 WHERE id=$3`,
      [ctx.user.id, timestamp, id])
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'DEPRECIATION_RUN_REVERSED',
      entityType: 'depreciation_run', entityId: id, newValue: { reason, reversalCount: originals.length } }, tx.query)
    return { id, reversalCount: originals.length }
  })
}

export async function createAssetRevaluation(ctx: SessionContext, input: {
  assetId: string
  valuationDate: string
  newValue: number
  reason: string
  evidenceReference: string | null
}) {
  if (!isIsoDate(input.valuationDate) || !Number.isFinite(input.newValue) || input.newValue < 0) {
    throw new FinanceError('Enter a valid valuation date and non-negative new carrying value.')
  }
  return transaction(async (tx) => {
    const period = await findOpenPeriod(tx, input.valuationDate)
    const carrying = await carryingValueAt(tx, input.assetId, input.valuationDate)
    const newValue = halfUpMoney(input.newValue)
    const adjustment = halfUpMoney(newValue - carrying.nbv)
    if (adjustment === 0) throw new FinanceError('The new carrying value must differ from the current value.')
    const id = newId('reval')
    const timestamp = now()
    await tx.query(
      `INSERT INTO asset_revaluations
       (id,asset_id,valuation_date,previous_carrying,new_value,adjustment,reason,evidence_reference,
        status,requested_by,requested_at,created_at,updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9,$10,$10,$10)`,
      [id, input.assetId, input.valuationDate, carrying.nbv, newValue, adjustment,
       input.reason, input.evidenceReference, ctx.user.id, timestamp],
    )
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'REVALUATION_PREPARED',
      entityType: 'asset_revaluation', entityId: id,
      newValue: { previousCarrying: carrying.nbv, newValue, adjustment, periodId: period.id } }, tx.query)
    return { id, adjustment }
  })
}

export async function createAssetImpairment(ctx: SessionContext, input: {
  assetId: string
  assessmentDate: string
  impairmentAmount: number
  reason: string
  evidenceReference: string | null
}) {
  if (!isIsoDate(input.assessmentDate) || !Number.isFinite(input.impairmentAmount) || input.impairmentAmount <= 0) {
    throw new FinanceError('Enter a valid assessment date and positive impairment amount.')
  }
  return transaction(async (tx) => {
    const period = await findOpenPeriod(tx, input.assessmentDate)
    const carrying = await carryingValueAt(tx, input.assetId, input.assessmentDate)
    const impairment = halfUpMoney(input.impairmentAmount)
    if (impairment > carrying.nbv) throw new FinanceError('Impairment cannot exceed the current carrying value.')
    const id = newId('imp')
    const timestamp = now()
    await tx.query(
      `INSERT INTO asset_impairments
       (id,asset_id,assessment_date,previous_carrying,impairment_amount,revised_carrying,reason,
        evidence_reference,status,requested_by,requested_at,created_at,updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending',$9,$10,$10,$10)`,
      [id, input.assetId, input.assessmentDate, carrying.nbv, impairment,
       halfUpMoney(carrying.nbv - impairment), input.reason, input.evidenceReference, ctx.user.id, timestamp],
    )
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'IMPAIRMENT_PREPARED',
      entityType: 'asset_impairment', entityId: id,
      newValue: { previousCarrying: carrying.nbv, impairmentAmount: impairment, periodId: period.id } }, tx.query)
    return { id, impairmentAmount: impairment }
  })
}

export async function decideAssetValuation(ctx: SessionContext, input: {
  id: string
  kind: 'revaluation' | 'impairment'
  decision: 'approved' | 'rejected'
  comments: string
}) {
  return transaction(async (tx) => {
    const table = input.kind === 'revaluation' ? 'asset_revaluations' : 'asset_impairments'
    const dateColumn = input.kind === 'revaluation' ? 'valuation_date' : 'assessment_date'
    const record = await tx.queryOne<{
      assetId: string; status: string; requestedBy: string; date: string; adjustment: number
    }>(
      `SELECT asset_id AS \`assetId\`,status,requested_by AS \`requestedBy\`,
              ${dateColumn} AS \`date\`,
              ${input.kind === 'revaluation' ? 'adjustment' : '-impairment_amount'} AS \`adjustment\`
       FROM ${table} WHERE id=$1 FOR UPDATE`,
      [input.id],
    )
    if (!record) throw new FinanceError('Valuation request not found.')
    if (record.status !== 'pending') throw new FinanceError('This valuation request has already been decided.')
    if (record.requestedBy === ctx.user.id) throw new FinanceError('The Approving Authority cannot approve its own valuation.')
    if (input.decision === 'approved') {
      const period = await findOpenPeriod(tx, String(record.date).slice(0, 10))
      const timestamp = now()
      await tx.query(
        `INSERT INTO asset_financial_transactions
         (id,asset_id,transaction_type,amount,effective_date,period_id,source_type,source_id,description,
          gl_status,created_by,created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'unposted',$10,$11)`,
        [newId('aft'), record.assetId, input.kind === 'revaluation' ? 'REVALUATION' : 'IMPAIRMENT',
         Number(record.adjustment), record.date, period.id, input.kind, input.id,
         `${input.kind} approved: ${input.comments}`, ctx.user.id, timestamp],
      )
      await tx.query(
        `UPDATE ${table} SET status='approved',approved_by=$1,approved_at=$2,decision_comments=$3,updated_at=$2
         WHERE id=$4`,
        [ctx.user.id, timestamp, input.comments, input.id],
      )
    } else {
      await tx.query(
        `UPDATE ${table} SET status='rejected',approved_by=$1,approved_at=$2,decision_comments=$3,updated_at=$2
         WHERE id=$4`,
        [ctx.user.id, now(), input.comments, input.id],
      )
    }
    const action = input.kind === 'revaluation'
      ? input.decision === 'approved' ? 'REVALUATION_APPROVED' : 'REVALUATION_REJECTED'
      : input.decision === 'approved' ? 'IMPAIRMENT_APPROVED' : 'IMPAIRMENT_REJECTED'
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action,
      entityType: `asset_${input.kind}`, entityId: input.id,
      newValue: { decision: input.decision, comments: input.comments } }, tx.query)
    return { id: input.id, decision: input.decision }
  })
}

export async function reviewAssetDisposalFinancials(ctx: SessionContext, id: string) {
  return transaction(async (tx) => {
    const disposal = await tx.queryOne<{
      id: string
      assetId: string
      status: string
      financialStatus: string
      proceedsAmount: number
      disposalCosts: number
      disposedAt: string
    }>(
      `SELECT id,asset_id AS \`assetId\`,status,financial_status AS \`financialStatus\`,
              proceeds_amount AS \`proceedsAmount\`,disposal_costs AS \`disposalCosts\`,
              disposed_at AS \`disposedAt\`
       FROM asset_disposals WHERE id=$1 FOR UPDATE`,
      [id],
    )
    if (!disposal || disposal.status !== 'completed') throw new FinanceError('Only an executed disposal can receive financial review.')
    if (disposal.financialStatus !== 'pending') throw new FinanceError('This disposal has already received financial review.')
    const profile = await tx.queryOne<{ assetId: string; policyId: string }>(
      `SELECT asset_id AS \`assetId\`,policy_id AS \`policyId\`
       FROM asset_financial_profiles WHERE asset_id=$1 FOR UPDATE`,
      [disposal.assetId],
    )
    if (!profile) {
      await tx.query(`UPDATE asset_disposals SET financial_status='not_capitalized',updated_at=$1 WHERE id=$2`,
        [now(), id])
      return { status: 'not_capitalized' as const }
    }
    const policy = await tx.queryOne<{ status: string; demo: number }>(
      `SELECT status,demo FROM finance_policies WHERE id=$1`, [profile.policyId],
    )
    if (!policy || policy.demo || policy.status !== 'active') {
      throw new FinanceError('Financial disposal review requires an active, approved, non-demo asset policy.')
    }
    const date = String(disposal.disposedAt).slice(0, 10)
    const period = await findOpenPeriod(tx, date)
    const carrying = await carryingValueAt(tx, disposal.assetId, date)
    const gainLoss = halfUpMoney(Number(disposal.proceedsAmount) - Number(disposal.disposalCosts) - carrying.nbv)
    const timestamp = now()
    await tx.query(
      `INSERT INTO asset_financial_transactions
       (id,asset_id,transaction_type,amount,effective_date,period_id,source_type,source_id,description,
        gl_status,created_by,created_at)
       VALUES ($1,$2,'DISPOSAL',$3,$4,$5,'asset_disposal',$6,$7,'unposted',$8,$9)`,
      [newId('aft'), disposal.assetId, gainLoss, date, period.id, id,
       `Proceeds ETB ${halfUpMoney(Number(disposal.proceedsAmount)).toFixed(2)} less disposal costs ETB ${halfUpMoney(Number(disposal.disposalCosts)).toFixed(2)} less NBV ETB ${carrying.nbv.toFixed(2)}. Gain/loss ETB ${gainLoss.toFixed(2)}.`,
       ctx.user.id, timestamp],
    )
    const journalReference = `SUB-${id}`
    await tx.query(
      `UPDATE asset_disposals SET net_book_value=$1,gain_loss=$2,financial_status='subledger_posted',
       journal_reference=$3,updated_at=$4 WHERE id=$5 AND financial_status='pending'`,
      [carrying.nbv, gainLoss, journalReference, timestamp, id],
    )
    await tx.query(`UPDATE asset_financial_profiles SET status='disposed',updated_at=$1 WHERE asset_id=$2`,
      [timestamp, disposal.assetId])
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'ASSET_DISPOSAL_FINANCIAL_REVIEWED',
      entityType: 'asset_disposal', entityId: id,
      newValue: { netBookValue: carrying.nbv, gainLoss, journalReference } }, tx.query)
    return { status: 'subledger_posted' as const, netBookValue: carrying.nbv, gainLoss }
  })
}

export async function exportUnpostedJournal(ctx: SessionContext, input: {
  periodStart: string | null
  periodEnd: string | null
}) {
  if ((input.periodStart && !isIsoDate(input.periodStart)) || (input.periodEnd && !isIsoDate(input.periodEnd)) ||
      (input.periodStart && input.periodEnd && input.periodEnd < input.periodStart)) {
    throw new FinanceError('Enter a valid journal export date range.')
  }
  return transaction(async (tx) => {
    const params: unknown[] = []
    const filters = [`gl_status='unposted'`]
    if (input.periodStart) { params.push(input.periodStart); filters.push(`effective_date >= $${params.length}`) }
    if (input.periodEnd) { params.push(input.periodEnd); filters.push(`effective_date <= $${params.length}`) }
    const entries = await tx.query<{
      id: string
      assetId: string
      transactionType: string
      amount: number
      effectiveDate: string
    }>(
      `SELECT id,asset_id AS \`assetId\`,transaction_type AS \`transactionType\`,
              amount,effective_date AS \`effectiveDate\`
       FROM asset_financial_transactions WHERE ${filters.join(' AND ')}
       ORDER BY effective_date,id FOR UPDATE`,
      params,
    )
    if (!entries.length) throw new FinanceError('There are no unexported subledger transactions in this date range.')
    const id = newId('jex')
    let reference: string
    do reference = `UNPOSTED-${new Date().getFullYear()}-${newId('jex').slice(-8).toUpperCase()}`
    while (await tx.queryOne<{ id: string }>(`SELECT id FROM finance_journal_exports WHERE reference=$1`, [reference]))
    const amountTotal = halfUpMoney(entries.reduce((sum, entry) => sum + Number(entry.amount), 0))
    const timestamp = now()
    const payload = JSON.stringify(entries)
    await tx.query(
      `INSERT INTO finance_journal_exports
       (id,reference,exported_by,exported_at,period_start,period_end,transaction_count,amount_total,payload,status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'unposted_export')`,
      [id, reference, ctx.user.id, timestamp, input.periodStart, input.periodEnd, entries.length, amountTotal, payload],
    )
    for (const entry of entries) {
      await tx.query(
        `INSERT INTO finance_journal_export_lines
         (export_id,transaction_id,asset_id,transaction_type,amount,effective_date)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [id, entry.id, entry.assetId, entry.transactionType, entry.amount, entry.effectiveDate],
      )
      await tx.query(`UPDATE asset_financial_transactions SET gl_status='exported' WHERE id=$1 AND gl_status='unposted'`,
        [entry.id])
    }
    await writeAudit({ userId: ctx.user.id, username: ctx.user.username, action: 'FINANCE_JOURNAL_EXPORTED',
      entityType: 'finance_journal_export', entityId: id,
      newValue: { reference, transactionCount: entries.length, amountTotal, status: 'unposted_export' } }, tx.query)
    return { id, reference, transactionCount: entries.length, amountTotal, payload }
  })
}

export async function listFinanceJournalExports() {
  return sql<{
    id: string
    reference: string
    exportedAt: string
    transactionCount: number
    amountTotal: number
    status: string
    exportedByName: string
  }>(
    `SELECT e.id,e.reference,e.exported_at AS \`exportedAt\`,e.transaction_count AS \`transactionCount\`,
            e.amount_total AS \`amountTotal\`,e.status,u.full_name AS \`exportedByName\`
     FROM finance_journal_exports e JOIN users u ON u.id=e.exported_by
     ORDER BY e.exported_at DESC`,
  )
}

export async function getFinanceJournalExport(id: string) {
  return sql<{ reference: string; payload: string; status: string }>(
    `SELECT reference,payload,status FROM finance_journal_exports WHERE id=$1`,
    [id],
  ).then((rows) => rows[0] ?? null)
}

export async function financeReportSummary() {
  const [transactions, periods, policies, disposals] = await Promise.all([
    sql<{ transactionType: string; transactionCount: number; amountTotal: number }>(
      `SELECT transaction_type AS \`transactionType\`,COUNT(*) AS \`transactionCount\`,
              COALESCE(SUM(amount),0) AS \`amountTotal\`
       FROM asset_financial_transactions GROUP BY transaction_type ORDER BY transaction_type`,
    ),
    listFinancialPeriods(),
    listFinancePolicies(),
    listDisposalFinancialReview(),
  ])
  return {
    transactions,
    periods,
    policies,
    disposals,
    totalTransactions: transactions.reduce((sum, row) => sum + Number(row.transactionCount), 0),
    unpostedTransactions: (await sql<{ count: number }>(
      `SELECT COUNT(*) AS count FROM asset_financial_transactions WHERE gl_status='unposted'`,
    ))[0]?.count ?? 0,
  }
}

export async function listPendingCapitalizationEvents() {
  return sql<{
    id: string
    assetId: string
    assetCode: string
    assetName: string
    category: string
    acquisitionCost: number
    acquisitionDate: string | null
    sourceType: 'grv' | 'asset_registration'
    sourceId: string
  }>(
    `SELECT e.id,e.asset_id AS \`assetId\`,a.asset_code AS \`assetCode\`,a.name AS \`assetName\`,
            a.category,e.acquisition_cost AS \`acquisitionCost\`,e.acquisition_date AS \`acquisitionDate\`,
            e.source_type AS \`sourceType\`,e.source_id AS \`sourceId\`
     FROM asset_capitalization_events e JOIN fixed_assets a ON a.id=e.asset_id
     WHERE e.status='pending_policy' AND e.asset_id IS NOT NULL
     ORDER BY e.created_at`,
  )
}

export async function capitalizePendingAsset(ctx: SessionContext, eventId: string) {
  return transaction(async (tx) => {
    const event = await tx.queryOne<{
      id: string
      assetId: string | null
      acquisitionCost: number
      acquisitionDate: string | null
      sourceType: 'grv' | 'asset_registration'
      sourceId: string
      category: string
      grvId: string | null
      grvItemId: number | null
      status: string
    }>(
      `SELECT e.id,e.asset_id AS \`assetId\`,e.acquisition_cost AS \`acquisitionCost\`,
              e.acquisition_date AS \`acquisitionDate\`,e.source_type AS \`sourceType\`,
              e.source_id AS \`sourceId\`,a.category,e.grv_id AS \`grvId\`,e.grv_item_id AS \`grvItemId\`,
              e.status
       FROM asset_capitalization_events e JOIN fixed_assets a ON a.id=e.asset_id
       WHERE e.id=$1 FOR UPDATE`,
      [eventId],
    )
    if (!event || !event.assetId) throw new FinanceError('Pending capitalization event was not found.')
    if (event.status !== 'pending_policy') throw new FinanceError('This capitalization event has already been resolved.')
    if (Number(event.acquisitionCost) <= 0) {
      throw new FinanceError('No verified positive acquisition cost is recorded; do not fabricate historical values.')
    }
    const result = await capitalizeFixedAsset(tx, ctx, {
      assetId: event.assetId,
      grvId: event.grvId,
      grvItemId: event.grvItemId,
      acquisitionCost: Number(event.acquisitionCost),
      acquisitionDate: event.acquisitionDate,
      category: event.category,
      sourceType: event.sourceType,
      sourceId: event.sourceId,
    })
    if (result !== 'capitalized') {
      throw new FinanceError('An approved non-demo policy that authorizes capitalization at this asset cost is required.')
    }
    return { assetId: event.assetId }
  })
}

export interface CapitalizationSource {
  assetId: string
  grvId: string | null
  grvItemId: number | null
  acquisitionCost: number
  acquisitionDate: string | null
  category: string
  sourceType: 'grv' | 'asset_registration'
  sourceId: string
}

export async function capitalizeFixedAsset(tx: SqlRunner, ctx: SessionContext, input: CapitalizationSource) {
  const policy = await tx.queryOne<{
    id: string; method: 'straight_line' | 'declining_balance'; usefulLifeMonths: number
    residualPercent: number; annualRate: number | null; capitalizationThreshold: number
    startConvention: 'same_month' | 'next_month'
  }>(
    `SELECT id,method,useful_life_months AS \`usefulLifeMonths\`,residual_percent AS \`residualPercent\`,
            annual_rate AS \`annualRate\`,capitalization_threshold AS \`capitalizationThreshold\`,
            start_convention AS \`startConvention\`
     FROM finance_policies
     WHERE status='active' AND demo=0 AND (category=$1 OR category IS NULL)
     ORDER BY category IS NULL, updated_at DESC LIMIT 1`,
    [input.category],
  )
  const event = await tx.queryOne<{ id: string; assetId: string | null }>(
    `SELECT id,asset_id AS \`assetId\` FROM asset_capitalization_events
     WHERE source_type=$1 AND source_id=$2 FOR UPDATE`,
    [input.sourceType, input.sourceId],
  )
  if (event?.assetId && event.assetId !== input.assetId) throw new FinanceError('This acquisition source is linked to another fixed asset.')
  if (event) {
    if (!event.assetId) await tx.query(`UPDATE asset_capitalization_events SET asset_id=$1 WHERE id=$2`, [input.assetId, event.id])
  } else {
    await tx.query(
      `INSERT INTO asset_capitalization_events
       (id,source_type,source_id,grv_id,grv_item_id,asset_id,acquisition_cost,acquisition_date,status,created_by,created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'pending_policy',$9,$10)`,
      [newId('ace'), input.sourceType, input.sourceId, input.grvId, input.grvItemId, input.assetId,
       halfUpMoney(input.acquisitionCost), input.acquisitionDate, ctx.user.id, now()],
    )
  }
  if (!policy) return 'pending_policy'
  if (halfUpMoney(input.acquisitionCost) < halfUpMoney(Number(policy.capitalizationThreshold))) return 'pending_policy'
  const existing = await tx.queryOne<{ assetId: string; sourceType: string; sourceId: string | null; policyId: string }>(
    `SELECT asset_id AS \`assetId\`,source_type AS \`sourceType\`,source_id AS \`sourceId\`,
            policy_id AS \`policyId\` FROM asset_financial_profiles WHERE asset_id=$1 FOR UPDATE`,
    [input.assetId],
  )
  if (existing) {
    if (existing.sourceType !== input.sourceType || existing.sourceId !== input.sourceId) {
      throw new FinanceError('This fixed asset is already capitalized from a different acquisition source.')
    }
    await tx.query(
      `UPDATE asset_capitalization_events SET status='capitalized',policy_id=$1,capitalized_at=COALESCE(capitalized_at,$2)
       WHERE source_type=$3 AND source_id=$4`,
      [existing.policyId, now(), input.sourceType, input.sourceId],
    )
    return 'capitalized'
  }
  const date = input.acquisitionDate ?? now().slice(0, 10)
  const residual = halfUpMoney(input.acquisitionCost * Number(policy.residualPercent) / 100)
  const base = new Date(`${date.slice(0, 7)}-01T00:00:00Z`)
  if (policy.startConvention === 'next_month') base.setUTCMonth(base.getUTCMonth() + 1)
  const startDate = `${base.getUTCFullYear()}-${String(base.getUTCMonth() + 1).padStart(2, '0')}-01`
  await tx.query(
    `INSERT INTO asset_financial_profiles
     (asset_id,policy_id,capitalization_date,capitalized_cost,useful_life_months,residual_value,
      method,annual_rate,depreciation_start_date,source_type,source_id,status,created_by,created_at,updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'active',$12,$13,$13)`,
    [input.assetId, policy.id, date, halfUpMoney(input.acquisitionCost), policy.usefulLifeMonths,
     residual, policy.method, policy.method === 'declining_balance' ? policy.annualRate : null,
     startDate, input.sourceType, input.sourceId, ctx.user.id, now()],
  )
  await tx.query(
    `INSERT INTO asset_financial_transactions
     (id,asset_id,transaction_type,amount,effective_date,source_type,source_id,description,gl_status,created_by,created_at)
     VALUES ($1,$2,'CAPITALIZATION',$3,$4,$5,$6,$7,'unposted',$8,$9)
     ON DUPLICATE KEY UPDATE id=id`,
    [newId('aft'), input.assetId, halfUpMoney(input.acquisitionCost), date, input.sourceType,
     input.sourceId, 'Authoritative capitalization from an approved finance policy.', ctx.user.id, now()],
  )
  await tx.query(
    `UPDATE asset_capitalization_events SET status='capitalized',policy_id=$1,capitalized_at=$2
     WHERE source_type=$3 AND source_id=$4`,
    [policy.id, now(), input.sourceType, input.sourceId],
  )
  await writeAudit({
    userId: ctx.user.id, username: ctx.user.username, action: 'ASSET_CAPITALIZED',
    entityType: 'fixed_asset', entityId: input.assetId,
    newValue: { sourceType: input.sourceType, sourceId: input.sourceId, cost: halfUpMoney(input.acquisitionCost) },
  }, tx.query)
  return 'capitalized'
}
