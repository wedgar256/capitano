/**
 * Financial aggregates, FX conversion and impact statistics.
 *
 * Every number exposed on the public site and the dashboard comes from this
 * module — there are no hard-coded statistics anywhere in the application.
 */
import { one, q } from '@/lib/db'
import type { ExpenseCategory } from '@/lib/types'
import { roundMoney } from './util'

// ---------------------------------------------------------------------------
// Foreign exchange
// ---------------------------------------------------------------------------

/** Latest configured rate for base → quote, or null when unknown. */
export async function getFxRate(base: string, quote: string): Promise<number | null> {
  const baseCode = base.toUpperCase()
  const quoteCode = quote.toUpperCase()
  if (baseCode === quoteCode) return 1
  const row = await one<{ rate: number }>(
    'SELECT rate FROM fx_rates WHERE base = ? AND quote = ? ORDER BY effective_from DESC LIMIT 1',
    [baseCode, quoteCode],
  )
  return row ? Number(row.rate) : null
}

export interface Conversion {
  amount_ugx: number | null
  rate: number | null
}

/**
 * Convert an amount to UGX using a stored rate. UGX amounts are stored as-is
 * (rate 1). Returns nulls when no rate is configured — callers must surface
 * that rather than guessing.
 */
export async function convertToUgx(amount: number, currency: string): Promise<Conversion> {
  const code = currency.toUpperCase()
  if (code === 'UGX') return { amount_ugx: roundMoney(amount), rate: 1 }
  const rate = await getFxRate(code, 'UGX')
  if (rate === null) return { amount_ugx: null, rate: null }
  return { amount_ugx: roundMoney(amount * rate), rate }
}

// ---------------------------------------------------------------------------
// Impact statistics (public “Our Impact” page + homepage)
// ---------------------------------------------------------------------------

export interface ImpactStats {
  total_dogs: number
  dogs_needing_help: number
  dogs_treating: number
  dogs_recovering: number
  dogs_recovered: number
  dogs_rehomed: number
  total_donated_ugx: number
  donation_count: number
  total_expenses_ugx: number
  veterinary_ugx: number
  food_ugx: number
  transport_ugx: number
  medication_ugx: number
  shelter_ugx: number
  other_ugx: number
  active_campaigns: number
}

export async function getImpactStats(): Promise<ImpactStats> {
  const row = await one<Record<string, number>>(
    `SELECT
      (SELECT COUNT(*) FROM dogs WHERE archived_at IS NULL) AS total_dogs,
      (SELECT COUNT(*) FROM dogs WHERE archived_at IS NULL AND status = 'needs_assistance') AS dogs_needing_help,
      (SELECT COUNT(*) FROM dogs WHERE archived_at IS NULL AND status = 'treating') AS dogs_treating,
      (SELECT COUNT(*) FROM dogs WHERE archived_at IS NULL AND status = 'recovering') AS dogs_recovering,
      (SELECT COUNT(*) FROM dogs WHERE archived_at IS NULL AND status = 'recovered') AS dogs_recovered,
      (SELECT COUNT(*) FROM dogs WHERE archived_at IS NULL AND status = 'rehomed') AS dogs_rehomed,
      (SELECT COALESCE(SUM(amount_ugx), 0) FROM donations WHERE status = 'completed') AS total_donated_ugx,
      (SELECT COUNT(*) FROM donations WHERE status = 'completed') AS donation_count,
      (SELECT COALESCE(SUM(amount_ugx), 0) FROM expenses) AS total_expenses_ugx,
      (SELECT COALESCE(SUM(amount_ugx), 0) FROM expenses WHERE category = 'veterinary') AS veterinary_ugx,
      (SELECT COALESCE(SUM(amount_ugx), 0) FROM expenses WHERE category = 'food') AS food_ugx,
      (SELECT COALESCE(SUM(amount_ugx), 0) FROM expenses WHERE category = 'transport') AS transport_ugx,
      (SELECT COALESCE(SUM(amount_ugx), 0) FROM expenses WHERE category = 'medication') AS medication_ugx,
      (SELECT COALESCE(SUM(amount_ugx), 0) FROM expenses WHERE category = 'shelter') AS shelter_ugx,
      (SELECT COALESCE(SUM(amount_ugx), 0) FROM expenses WHERE category = 'other') AS other_ugx,
      (SELECT COUNT(*) FROM campaigns WHERE status = 'active') AS active_campaigns`,
  )
  return {
    total_dogs: Number(row?.total_dogs ?? 0),
    dogs_needing_help: Number(row?.dogs_needing_help ?? 0),
    dogs_treating: Number(row?.dogs_treating ?? 0),
    dogs_recovering: Number(row?.dogs_recovering ?? 0),
    dogs_recovered: Number(row?.dogs_recovered ?? 0),
    dogs_rehomed: Number(row?.dogs_rehomed ?? 0),
    total_donated_ugx: roundMoney(Number(row?.total_donated_ugx ?? 0)),
    donation_count: Number(row?.donation_count ?? 0),
    total_expenses_ugx: roundMoney(Number(row?.total_expenses_ugx ?? 0)),
    veterinary_ugx: roundMoney(Number(row?.veterinary_ugx ?? 0)),
    food_ugx: roundMoney(Number(row?.food_ugx ?? 0)),
    transport_ugx: roundMoney(Number(row?.transport_ugx ?? 0)),
    medication_ugx: roundMoney(Number(row?.medication_ugx ?? 0)),
    shelter_ugx: roundMoney(Number(row?.shelter_ugx ?? 0)),
    other_ugx: roundMoney(Number(row?.other_ugx ?? 0)),
    active_campaigns: Number(row?.active_campaigns ?? 0),
  }
}

// ---------------------------------------------------------------------------
// Finance (admin)
// ---------------------------------------------------------------------------

export interface FinanceSummary {
  total_confirmed_ugx: number
  completed_count: number
  pending_count: number
  failed_count: number
  refunded_ugx: number
  fees_ugx: number
  total_expenses_ugx: number
  net_balance_ugx: number
  by_currency: { currency: string; count: number; total: number }[]
  by_category: { category: ExpenseCategory; count: number; total_ugx: number }[]
}

function rangeClause(from?: string, to?: string, column = 'created_at'): { sql: string; params: unknown[] } {
  const clauses: string[] = []
  const params: unknown[] = []
  if (from) {
    clauses.push(`${column} >= ?`)
    params.push(from)
  }
  if (to) {
    clauses.push(`${column} <= ?`)
    params.push(to)
  }
  return { sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params }
}

export async function getFinanceSummary(range: { from?: string; to?: string } = {}): Promise<FinanceSummary> {
  const { sql: donationRange, params: donationParams } = rangeClause(range.from, range.to)
  const { sql: expenseRange, params: expenseParams } = rangeClause(range.from, range.to, 'expense_date')

  const [donations, expenses, fees, byCurrency, byCategory] = await Promise.all([
    one<Record<string, number>>(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'completed' THEN amount_ugx END), 0) AS total_confirmed_ugx,
         COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_count,
         COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
         COALESCE(SUM(CASE WHEN status IN ('failed', 'cancelled') THEN 1 ELSE 0 END), 0) AS failed_count,
         COALESCE(SUM(CASE WHEN status = 'refunded' THEN amount_ugx END), 0) AS refunded_ugx
       FROM donations ${donationRange}`,
      donationParams,
    ),
    one<Record<string, number>>(
      `SELECT COALESCE(SUM(amount_ugx), 0) AS total_expenses_ugx ${expenseRange}`,
      expenseParams,
    ),
    one<Record<string, number>>(
      `SELECT COALESCE(SUM(t.fee), 0) AS fees_ugx
       FROM payment_transactions t
       JOIN donations d ON d.id = t.donation_id
       WHERE d.status = 'completed'`,
    ),
    q<{ currency: string; count: number; total: number }>(
      `SELECT currency, COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total
       FROM donations WHERE status = 'completed' GROUP BY currency ORDER BY currency ASC`,
    ),
    q<{ category: ExpenseCategory; count: number; total_ugx: number }>(
      `SELECT category, COUNT(*) AS count, COALESCE(SUM(amount_ugx), 0) AS total_ugx
       FROM expenses ${expenseRange} GROUP BY category ORDER BY category ASC`,
      expenseParams,
    ),
  ])

  const totalConfirmed = roundMoney(Number(donations?.total_confirmed_ugx ?? 0))
  const totalExpenses = roundMoney(Number(expenses?.total_expenses_ugx ?? 0))
  const refunded = roundMoney(Number(donations?.refunded_ugx ?? 0))
  const feesUgx = roundMoney(Number(fees?.fees_ugx ?? 0))

  return {
    total_confirmed_ugx: totalConfirmed,
    completed_count: Number(donations?.completed_count ?? 0),
    pending_count: Number(donations?.pending_count ?? 0),
    failed_count: Number(donations?.failed_count ?? 0),
    refunded_ugx: refunded,
    fees_ugx: feesUgx,
    total_expenses_ugx: totalExpenses,
    net_balance_ugx: roundMoney(totalConfirmed - refunded - totalExpenses),
    by_currency: byCurrency.map((row) => ({
      currency: row.currency,
      count: Number(row.count),
      total: roundMoney(Number(row.total)),
    })),
    by_category: byCategory.map((row) => ({
      category: row.category,
      count: Number(row.count),
      total_ugx: roundMoney(Number(row.total_ugx)),
    })),
  }
}

export interface DashboardStats extends FinanceSummary {
  donations_this_month_ugx: number
  donations_this_month_count: number
  active_campaigns: number
  dogs_needing_help: number
  dogs_rescued: number
  unread_messages: number
  recent_donations: {
    reference: string
    amount: number
    currency: string
    amount_ugx: number | null
    status: string
    created_at: string
    dog_name: string | null
    is_anonymous: number
    donor_name: string | null
  }[]
  recent_activity: {
    action: string
    entity_type: string
    entity_id: string | null
    actor_email: string | null
    created_at: string
    details: string | null
  }[]
}

export async function getDashboardStats(): Promise<DashboardStats> {
  const monthStart = new Date()
  monthStart.setDate(1)
  monthStart.setHours(0, 0, 0, 0)
  const from = monthStart.toISOString()

  const [summary, monthRow, counts, recentDonations, recentActivity] = await Promise.all([
    getFinanceSummary(),
    one<{ total: number; count: number }>(
      `SELECT COALESCE(SUM(amount_ugx), 0) AS total, COUNT(*) AS count
       FROM donations WHERE status = 'completed' AND created_at >= ?`,
      [from],
    ),
    one<Record<string, number>>(
      `SELECT
        (SELECT COUNT(*) FROM campaigns WHERE status = 'active') AS active_campaigns,
        (SELECT COUNT(*) FROM dogs WHERE archived_at IS NULL AND status IN ('needs_assistance', 'treating')) AS dogs_needing_help,
        (SELECT COUNT(*) FROM dogs WHERE archived_at IS NULL AND status IN ('recovered', 'rehomed')) AS dogs_rescued,
        (SELECT COUNT(*) FROM contact_messages WHERE status = 'unread') AS unread_messages`,
    ),
    q<DashboardStats['recent_donations'][number]>(
      `SELECT d.reference, d.amount, d.currency, d.amount_ugx, d.status, d.created_at,
              d.is_anonymous, d.donor_name, dog.name AS dog_name
       FROM donations d
       LEFT JOIN dogs dog ON dog.id = d.dog_id
       ORDER BY d.created_at DESC LIMIT 8`,
    ),
    q<DashboardStats['recent_activity'][number]>(
      `SELECT action, entity_type, entity_id, actor_email, created_at, details
       FROM audit_logs ORDER BY created_at DESC LIMIT 10`,
    ),
  ])

  return {
    ...summary,
    donations_this_month_ugx: roundMoney(Number(monthRow?.total ?? 0)),
    donations_this_month_count: Number(monthRow?.count ?? 0),
    active_campaigns: Number(counts?.active_campaigns ?? 0),
    dogs_needing_help: Number(counts?.dogs_needing_help ?? 0),
    dogs_rescued: Number(counts?.dogs_rescued ?? 0),
    unread_messages: Number(counts?.unread_messages ?? 0),
    recent_donations: recentDonations.map((row) => ({
      ...row,
      amount: Number(row.amount),
      amount_ugx: row.amount_ugx === null ? null : Number(row.amount_ugx),
    })),
    recent_activity: recentActivity,
  }
}

/** Homepage figures — confirmed donations only. */
export async function getPublicStats(): Promise<{
  total_donated_ugx: number
  dogs_helped: number
  dogs_in_need: number
  completed_donations: number
}> {
  const row = await one<Record<string, number>>(
    `SELECT
      (SELECT COALESCE(SUM(amount_ugx), 0) FROM donations WHERE status = 'completed') AS total_donated_ugx,
      (SELECT COUNT(*) FROM donations WHERE status = 'completed') AS completed_donations,
      (SELECT COUNT(*) FROM dogs WHERE archived_at IS NULL AND status IN ('treating', 'recovering', 'recovered', 'rehomed'))
        AS dogs_helped,
      (SELECT COUNT(*) FROM dogs WHERE archived_at IS NULL AND status IN ('needs_assistance', 'treating'))
        AS dogs_in_need`,
  )
  return {
    total_donated_ugx: roundMoney(Number(row?.total_donated_ugx ?? 0)),
    completed_donations: Number(row?.completed_donations ?? 0),
    dogs_helped: Number(row?.dogs_helped ?? 0),
    dogs_in_need: Number(row?.dogs_in_need ?? 0),
  }
}

/** Funds allocated to a single dog (confirmed donations). */
export async function getDogFundraising(dogId: string): Promise<{ raised_ugx: number; donors: number }> {
  const row = await one<{ raised: number; donors: number }>(
    `SELECT COALESCE(SUM(amount_ugx), 0) AS raised, COUNT(*) AS donors
     FROM donations WHERE dog_id = ? AND status = 'completed'`,
    [dogId],
  )
  return { raised_ugx: roundMoney(Number(row?.raised ?? 0)), donors: Number(row?.donors ?? 0) }
}
