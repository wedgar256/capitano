/**
 * Expenses — append-only financial history.
 *
 * Rows can be created but never updated or deleted (enforced by database
 * triggers). Corrections are made by recording a compensating expense.
 */
import { one, q, run, tx } from '@/lib/db'
import type { Expense, ExpenseCategory, ExpenseReceipt } from '@/lib/types'
import { logAudit } from './audit'
import { convertToUgx } from './finance'
import { newId, now, roundMoney } from './util'

export interface ExpenseInput {
  category: ExpenseCategory
  amount: number
  currency?: string
  description: string
  expense_date: string
  dog_id?: string | null
  campaign_id?: string | null
  receipt?: { url: string; filename?: string; mime?: string; size?: number } | null
}

export async function createExpense(
  input: ExpenseInput,
  actor: { id?: string | null; email?: string | null } = {},
): Promise<Expense> {
  const id = newId()
  const timestamp = now()
  const currency = (input.currency ?? 'UGX').toUpperCase()
  const { amount_ugx, rate } = await convertToUgx(input.amount, currency)

  await tx(async (t) => {
    await t.run(
      `INSERT INTO expenses (id, category, amount, currency, description, expense_date,
                             dog_id, campaign_id, recorded_by, recorded_by_name,
                             amount_ugx, fx_rate, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.category,
        input.amount,
        currency,
        input.description,
        input.expense_date,
        input.dog_id ?? null,
        input.campaign_id ?? null,
        actor.id ?? null,
        actor.email ?? null,
        amount_ugx,
        rate,
        timestamp,
      ],
    )
    if (input.receipt) {
      await t.run(
        `INSERT INTO expense_receipts (id, expense_id, url, filename, mime, size, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          newId(),
          id,
          input.receipt.url,
          input.receipt.filename ?? null,
          input.receipt.mime ?? null,
          input.receipt.size ?? null,
          timestamp,
        ],
      )
    }
    await logAudit(
      {
        actor_id: actor.id ?? null,
        actor_email: actor.email ?? null,
        action: 'expense.created',
        entity_type: 'expense',
        entity_id: id,
        details: {
          category: input.category,
          amount: input.amount,
          currency,
          expense_date: input.expense_date,
          dog_id: input.dog_id ?? null,
        },
      },
      t,
    )
  })

  const row = await getExpenseById(id)
  if (!row) throw new Error('Failed to record expense')
  return row
}

export async function getExpenseById(id: string): Promise<Expense | null> {
  return (await one<Expense>('SELECT * FROM expenses WHERE id = ?', [id])) ?? null
}

export type ExpenseWithRelations = Expense & {
  dog_name: string | null
  campaign_title: string | null
  receipts: ExpenseReceipt[]
}

export interface ExpenseFilter {
  category?: ExpenseCategory
  dogId?: string
  campaignId?: string
  from?: string
  to?: string
  search?: string
  limit?: number
  offset?: number
}

export async function listExpenses(
  filter: ExpenseFilter = {},
): Promise<{ items: ExpenseWithRelations[]; total: number }> {
  const clauses: string[] = []
  const params: unknown[] = []
  if (filter.category) {
    clauses.push('e.category = ?')
    params.push(filter.category)
  }
  if (filter.dogId) {
    clauses.push('e.dog_id = ?')
    params.push(filter.dogId)
  }
  if (filter.campaignId) {
    clauses.push('e.campaign_id = ?')
    params.push(filter.campaignId)
  }
  if (filter.from) {
    clauses.push('e.expense_date >= ?')
    params.push(filter.from)
  }
  if (filter.to) {
    clauses.push('e.expense_date <= ?')
    params.push(filter.to)
  }
  if (filter.search) {
    clauses.push('LOWER(e.description) LIKE LOWER(?)')
    params.push(`%${filter.search}%`)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const limit = filter.limit ?? 25
  const offset = filter.offset ?? 0

  const [items, countRow] = await Promise.all([
    q<Expense & { dog_name: string | null; campaign_title: string | null }>(
      `SELECT e.*, dog.name AS dog_name, c.title AS campaign_title
       FROM expenses e
       LEFT JOIN dogs dog ON dog.id = e.dog_id
       LEFT JOIN campaigns c ON c.id = e.campaign_id
       ${where}
       ORDER BY e.expense_date DESC, e.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    ),
    one<{ total: number }>(`SELECT COUNT(*) AS total FROM expenses e ${where}`, params),
  ])

  const ids = items.map((row) => row.id)
  const receipts = ids.length
    ? await q<ExpenseReceipt>(
        `SELECT * FROM expense_receipts WHERE expense_id IN (${ids.map(() => '?').join(', ')})`,
        ids,
      )
    : []

  return {
    items: items.map((row) => ({
      ...row,
      amount: Number(row.amount),
      amount_ugx: row.amount_ugx === null ? null : Number(row.amount_ugx),
      receipts: receipts.filter((receipt) => receipt.expense_id === row.id),
    })),
    total: Number(countRow?.total ?? 0),
  }
}

/**
 * Expenses are permanent. This function exists to make the policy explicit at
 * the call site — it always throws.
 */
export async function deleteExpense(): Promise<never> {
  throw new Error('Expenses are append-only and cannot be deleted')
}

/** Totals by category — used by the finance page and the impact page. */
export async function getExpenseTotalsByCategory(
  range: { from?: string; to?: string } = {},
): Promise<{ category: ExpenseCategory; count: number; total_ugx: number }[]> {
  const clauses: string[] = []
  const params: unknown[] = []
  if (range.from) {
    clauses.push('expense_date >= ?')
    params.push(range.from)
  }
  if (range.to) {
    clauses.push('expense_date <= ?')
    params.push(range.to)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = await q<{ category: ExpenseCategory; count: number; total_ugx: number }>(
    `SELECT category, COUNT(*) AS count, COALESCE(SUM(amount_ugx), 0) AS total_ugx
     FROM expenses ${where} GROUP BY category ORDER BY category ASC`,
    params,
  )
  return rows.map((row) => ({
    ...row,
    count: Number(row.count),
    total_ugx: roundMoney(Number(row.total_ugx)),
  }))
}
