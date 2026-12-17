'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { ActionState } from '@/lib/types'
import { authorizeAction, can } from '@/lib/server/access'
import { UNAUTHORIZED, formObject, validationError } from '@/lib/server/action-utils'
import {
  FinanceError,
  approveFinancePolicy,
  retireFinancePolicy,
  capitalizePendingAsset,
  calculateDepreciation,
  createAssetImpairment,
  createAssetRevaluation,
  createFinancePolicy,
  createFinancialPeriod,
  decideAssetValuation,
  exportUnpostedJournal,
  lockFinancialPeriod,
  postDepreciationRun,
  reviewAssetDisposalFinancials,
  reverseDepreciationRun,
} from '@/lib/server/queries-finance'
import { halfUpMoney } from '@/lib/server/queries-finance'

function message(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback
}

export async function createFinancePolicyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('finance.policy.manage', 'finance_policy')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({
    name: z.string().trim().min(3).max(160),
    category: z.string().trim().max(120).optional().transform((value) => value || null),
    method: z.enum(['straight_line','declining_balance']),
    usefulLifeMonths: z.coerce.number().int().min(1),
    residualPercent: z.coerce.number().min(0).max(99.99),
    annualRate: z.coerce.number().min(0).optional().transform((value) => value || null),
    capitalizationThreshold: z.coerce.number().min(0),
    startConvention: z.enum(['same_month','next_month']),
    frequency: z.enum(['monthly','quarterly','annual']),
  }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    await createFinancePolicy(ctx, parsed.data)
    revalidatePath('/finance')
    return { status: 'success', message: 'Finance policy prepared as draft.' }
  } catch (error) {
    return error instanceof FinanceError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to prepare finance policy.') }
  }
}

export async function capitalizePendingAssetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('finance.capitalize', 'asset_capitalization')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({ id: z.string().min(1) }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    await capitalizePendingAsset(ctx, parsed.data.id)
    revalidatePath('/finance')
    return { status: 'success', message: 'Asset capitalized from its verified acquisition source.' }
  } catch (error) {
    return error instanceof FinanceError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to capitalize the asset.') }
  }
}

export async function createFinancialPeriodAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('finance.policy.manage', 'financial_period')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({
    label: z.string().trim().min(3).max(40),
    periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    await createFinancialPeriod(ctx, parsed.data)
    revalidatePath('/finance')
    return { status: 'success', message: 'Open financial period created.' }
  } catch (error) {
    return error instanceof FinanceError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to create the financial period.') }
  }
}

export async function lockFinancialPeriodAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
    const ctx = await authorizeAction('finance.policy.approve', 'financial_period')
    if (!ctx) return UNAUTHORIZED
    const parsed = z.object({ id: z.string().min(1) }).safeParse(formObject(formData))
    if (!parsed.success) return validationError(parsed.error)
    try {
      await lockFinancialPeriod(ctx, parsed.data.id)
      revalidatePath('/finance')
      return { status: 'success', message: 'Financial period locked.' }
    } catch (error) {
      return error instanceof FinanceError
        ? { status: 'error', message: error.message }
        : { status: 'error', message: message(error, 'Failed to lock the financial period.') }
    }
  }

export async function calculateDepreciationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
    const ctx = await authorizeAction('finance.depreciation.manage', 'depreciation_run')
    if (!ctx) return UNAUTHORIZED
    const parsed = z.object({
      policyId: z.string().min(1),
      periodId: z.string().min(1),
    }).safeParse(formObject(formData))
    if (!parsed.success) return validationError(parsed.error)
    try {
      const result = await calculateDepreciation(ctx, parsed.data.policyId, parsed.data.periodId)
      revalidatePath('/finance')
      return { status: 'success', message: `${result.reference} prepared: ${result.entryCount} asset(s), ETB ${result.totalAmount.toFixed(2)}.` }
    } catch (error) {
      return error instanceof FinanceError
        ? { status: 'error', message: error.message }
        : { status: 'error', message: message(error, 'Failed to calculate depreciation.') }
    }
  }

export async function postDepreciationRunAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
    const ctx = await authorizeAction('finance.depreciation.manage', 'depreciation_run')
    if (!ctx) return UNAUTHORIZED
    const parsed = z.object({ id: z.string().min(1) }).safeParse(formObject(formData))
    if (!parsed.success) return validationError(parsed.error)
    try {
      await postDepreciationRun(ctx, parsed.data.id)
      revalidatePath('/finance')
      return { status: 'success', message: 'Depreciation run posted to the subledger as unposted journal entries.' }
    } catch (error) {
      return error instanceof FinanceError
        ? { status: 'error', message: error.message }
        : { status: 'error', message: message(error, 'Failed to post the depreciation run.') }
    }
  }

export async function reverseDepreciationRunAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
    const ctx = await authorizeAction('finance.depreciation.manage', 'depreciation_run')
    if (!ctx) return UNAUTHORIZED
    const parsed = z.object({
      id: z.string().min(1),
      reason: z.string().trim().min(5).max(1000),
    }).safeParse(formObject(formData))
    if (!parsed.success) return validationError(parsed.error)
    try {
      await reverseDepreciationRun(ctx, parsed.data.id, parsed.data.reason)
      revalidatePath('/finance')
      return { status: 'success', message: 'Depreciation was reversed with immutable subledger reversal entries.' }
    } catch (error) {
      return error instanceof FinanceError
        ? { status: 'error', message: error.message }
        : { status: 'error', message: message(error, 'Failed to reverse depreciation.') }
    }
  }

export async function prepareAssetRevaluationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
    const ctx = await authorizeAction('finance.revaluation.manage', 'asset_revaluation')
    if (!ctx) return UNAUTHORIZED
    const parsed = z.object({
      assetId: z.string().min(1),
      valuationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      newValue: z.coerce.number().min(0),
      reason: z.string().trim().min(5).max(2000),
      evidenceReference: z.string().trim().max(255).optional().transform((value) => value || null),
    }).safeParse(formObject(formData))
    if (!parsed.success) return validationError(parsed.error)
    try {
      await createAssetRevaluation(ctx, { ...parsed.data, newValue: halfUpMoney(parsed.data.newValue) })
      revalidatePath('/finance')
      return { status: 'success', message: 'Revaluation prepared for independent approval.' }
    } catch (error) {
      return error instanceof FinanceError
        ? { status: 'error', message: error.message }
        : { status: 'error', message: message(error, 'Failed to prepare revaluation.') }
    }
  }

export async function prepareAssetImpairmentAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
    const ctx = await authorizeAction('finance.impairment.manage', 'asset_impairment')
    if (!ctx) return UNAUTHORIZED
    const parsed = z.object({
      assetId: z.string().min(1),
      assessmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      impairmentAmount: z.coerce.number().positive(),
      reason: z.string().trim().min(5).max(2000),
      evidenceReference: z.string().trim().max(255).optional().transform((value) => value || null),
    }).safeParse(formObject(formData))
    if (!parsed.success) return validationError(parsed.error)
    try {
      await createAssetImpairment(ctx, { ...parsed.data, impairmentAmount: halfUpMoney(parsed.data.impairmentAmount) })
      revalidatePath('/finance')
      return { status: 'success', message: 'Impairment prepared for independent approval.' }
    } catch (error) {
      return error instanceof FinanceError
        ? { status: 'error', message: error.message }
        : { status: 'error', message: message(error, 'Failed to prepare impairment.') }
    }
  }

export async function decideAssetValuationAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
    const ctx = await authorizeAction('finance.valuation.approve', 'asset_valuation')
    if (!ctx) return UNAUTHORIZED
    const parsed = z.object({
      id: z.string().min(1),
      kind: z.enum(['revaluation','impairment']),
      decision: z.enum(['approved','rejected']),
      comments: z.string().trim().min(3).max(1000),
    }).safeParse(formObject(formData))
    if (!parsed.success) return validationError(parsed.error)
    try {
      await decideAssetValuation(ctx, parsed.data)
      revalidatePath('/finance')
      return { status: 'success', message: `${parsed.data.kind} ${parsed.data.decision}.` }
    } catch (error) {
      return error instanceof FinanceError
        ? { status: 'error', message: error.message }
        : { status: 'error', message: message(error, `Failed to decide ${parsed.data.kind}.`) }
    }
  }

export async function reviewAssetDisposalFinancialsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
    const ctx = await authorizeAction('finance.capitalize', 'asset_disposal_finance')
    if (!ctx) return UNAUTHORIZED
    const parsed = z.object({ id: z.string().min(1) }).safeParse(formObject(formData))
    if (!parsed.success) return validationError(parsed.error)
    try {
      const result = await reviewAssetDisposalFinancials(ctx, parsed.data.id)
      revalidatePath('/finance')
      return { status: 'success', message: result.status === 'not_capitalized'
        ? 'Historical/non-capitalized asset recorded without fabricating a financial value.'
        : `Disposal reviewed; gain/loss is ETB ${result.gainLoss?.toFixed(2)}.` }
    } catch (error) {
      return error instanceof FinanceError
        ? { status: 'error', message: error.message }
        : { status: 'error', message: message(error, 'Failed to review disposal financials.') }
    }
  }

export async function exportUnpostedJournalAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
    const ctx = await authorizeAction('finance.reports.view', 'finance_journal_export')
    if (!ctx || !can(ctx, 'reports.export')) return UNAUTHORIZED
    const parsed = z.object({
      periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().transform((value) => value || null),
      periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().transform((value) => value || null),
    }).safeParse(formObject(formData))
    if (!parsed.success) return validationError(parsed.error)
    try {
      const result = await exportUnpostedJournal(ctx, parsed.data)
      revalidatePath('/finance')
      return { status: 'success', message: `${result.reference} exported as UNPOSTED; ${result.transactionCount} subledger row(s).` }
    } catch (error) {
      return error instanceof FinanceError
        ? { status: 'error', message: error.message }
        : { status: 'error', message: message(error, 'Failed to export the UNPOSTED journal.') }
  }
}

export async function retireFinancePolicyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('finance.policy.approve', 'finance_policy')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({ id: z.string().min(1) }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    await retireFinancePolicy(ctx, parsed.data.id)
    revalidatePath('/finance')
    return { status: 'success', message: 'Finance policy retired; it can no longer authorize financial processing.' }
  } catch (error) {
    return error instanceof FinanceError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to retire finance policy.') }
  }
}

export async function approveFinancePolicyAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ctx = await authorizeAction('finance.policy.approve', 'finance_policy')
  if (!ctx) return UNAUTHORIZED
  const parsed = z.object({ id: z.string().min(1) }).safeParse(formObject(formData))
  if (!parsed.success) return validationError(parsed.error)
  try {
    await approveFinancePolicy(ctx, parsed.data.id)
    revalidatePath('/finance')
    return { status: 'success', message: 'Finance policy approved and active.' }
  } catch (error) {
    return error instanceof FinanceError
      ? { status: 'error', message: error.message }
      : { status: 'error', message: message(error, 'Failed to approve finance policy.') }
  }
}
