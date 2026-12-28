/**
 * Donation records and payment-transaction ledger.
 *
 * Invariants enforced here (and by database triggers):
 *   * a donation is created as `pending` — only `confirmDonation()` can make it
 *     `completed`, and only after the provider-reported amount and currency
 *     match the record;
 *   * amount, currency, reference and allocation are immutable;
 *   * rows are never deleted — refunds are a status transition;
 *   * duplicate provider callbacks are ignored (unique provider transaction id
 *     + idempotent status guard).
 */
import { one, q, run, tx } from '@/lib/db'
import type { Donation, DonationStatus, PaymentTransaction } from '@/lib/types'
import { logAudit } from './audit'
import { convertToUgx } from './finance'
import { newId, now, roundMoney } from './util'

export type DonationWithRelations = Donation & {
  dog_name: string | null
  dog_slug: string | null
  campaign_title: string | null
}

const SELECT_DONATION = `
  SELECT d.*, dog.name AS dog_name, dog.slug AS dog_slug, c.title AS campaign_title
  FROM donations d
  LEFT JOIN dogs dog ON dog.id = d.dog_id
  LEFT JOIN campaigns c ON c.id = d.campaign_id
`

/** Unique, human-readable reference, e.g. `POH-4M2KQ9-7XA`. */
export async function generateReference(): Promise<string> {
  const date = new Date().toISOString().slice(2, 10).replace(/-/g, '') // YYMMDD
  for (let attempt = 0; attempt < 20; attempt++) {
    const random = Math.random().toString(36).slice(2, 8).toUpperCase()
    const reference = `POH-${date}-${random}`
    const existing = await one('SELECT 1 FROM donations WHERE reference = ?', [reference])
    if (!existing) return reference
  }
  throw new Error('Could not allocate a unique donation reference')
}

export interface CreateDonationInput {
  amount: number
  currency: string
  dog_id?: string | null
  campaign_id?: string | null
  donor_name?: string | null
  donor_email?: string | null
  is_anonymous?: boolean
  message?: string | null
  provider: string
}

export async function createDonation(input: CreateDonationInput): Promise<Donation> {
  const id = newId()
  const reference = await generateReference()
  const timestamp = now()
  await run(
    `INSERT INTO donations (id, reference, dog_id, campaign_id, amount, currency, donor_name,
                            donor_email, is_anonymous, message, status, payment_provider,
                            created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
    [
      id,
      reference,
      input.dog_id ?? null,
      input.campaign_id ?? null,
      input.amount,
      input.currency.toUpperCase(),
      input.donor_name ?? null,
      input.donor_email ?? null,
      input.is_anonymous ? 1 : 0,
      input.message ?? null,
      input.provider,
      timestamp,
      timestamp,
    ],
  )
  const donation = await getDonationById(id)
  if (!donation) throw new Error('Failed to create donation record')
  return donation
}

export async function getDonationById(id: string): Promise<Donation | null> {
  return (await one<Donation>('SELECT * FROM donations WHERE id = ?', [id])) ?? null
}

export async function getDonationByReference(reference: string): Promise<DonationWithRelations | null> {
  return (await one<DonationWithRelations>(`${SELECT_DONATION} WHERE d.reference = ?`, [reference])) ?? null
}

export interface DonationFilter {
  status?: DonationStatus
  provider?: string
  dogId?: string
  campaignId?: string
  from?: string
  to?: string
  search?: string
  limit?: number
  offset?: number
}

function buildDonationWhere(filter: DonationFilter): { where: string; params: unknown[] } {
  const clauses: string[] = []
  const params: unknown[] = []
  if (filter.status) {
    clauses.push('d.status = ?')
    params.push(filter.status)
  }
  if (filter.provider) {
    clauses.push('d.payment_provider = ?')
    params.push(filter.provider)
  }
  if (filter.dogId) {
    clauses.push('d.dog_id = ?')
    params.push(filter.dogId)
  }
  if (filter.campaignId) {
    clauses.push('d.campaign_id = ?')
    params.push(filter.campaignId)
  }
  if (filter.from) {
    clauses.push('d.created_at >= ?')
    params.push(filter.from)
  }
  if (filter.to) {
    clauses.push('d.created_at <= ?')
    params.push(filter.to)
  }
  if (filter.search) {
    clauses.push(
      `(LOWER(d.reference) LIKE LOWER(?)
        OR LOWER(COALESCE(d.donor_email, '')) LIKE LOWER(?)
        OR LOWER(COALESCE(d.donor_name, '')) LIKE LOWER(?))`,
    )
    const term = `%${filter.search}%`
    params.push(term, term, term)
  }
  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params }
}

export async function listDonations(
  filter: DonationFilter = {},
): Promise<{ items: DonationWithRelations[]; total: number }> {
  const { where, params } = buildDonationWhere(filter)
  const limit = filter.limit ?? 25
  const offset = filter.offset ?? 0
  const [items, countRow] = await Promise.all([
    q<DonationWithRelations>(
      `${SELECT_DONATION} ${where} ORDER BY d.created_at DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    ),
    one<{ total: number }>(`SELECT COUNT(*) AS total FROM donations d ${where}`, params),
  ])
  return { items, total: Number(countRow?.total ?? 0) }
}

// ---------------------------------------------------------------------------
// Status transitions
// ---------------------------------------------------------------------------

export type ConfirmResult =
  | { ok: true; donation: Donation; duplicate?: boolean }
  | { ok: false; error: string; donation?: Donation }

export interface ConfirmDonationInput {
  reference?: string
  donation_id?: string
  provider: string
  provider_reference?: string | null
  provider_transaction_id?: string | null
  reported_amount: number
  reported_currency: string
  fee?: number
  payload?: unknown
  actor?: string
}

/**
 * The ONLY code path that may mark a donation completed.
 * Verifies reference, amount and currency against the provider-reported values.
 */
export async function confirmDonation(input: ConfirmDonationInput): Promise<ConfirmResult> {
  return tx(async (t) => {
    const donation = input.donation_id
      ? ((await t.get<Donation>('SELECT * FROM donations WHERE id = ?', [input.donation_id])) ?? null)
      : ((await t.get<Donation>('SELECT * FROM donations WHERE reference = ?', [input.reference])) ?? null)

    if (!donation) return { ok: false, error: 'Donation record not found' }

    if (donation.status === 'completed') {
      // Idempotent: record the event (if new) and report success.
      await insertTransaction(t, donation, input)
      const fresh = (await t.get<Donation>('SELECT * FROM donations WHERE id = ?', [donation.id]))!
      return { ok: true, donation: fresh, duplicate: true }
    }

    if (donation.status !== 'pending') {
      return { ok: false, error: `Donation is already ${donation.status}`, donation }
    }

    // 1. Currency must match exactly.
    if (input.reported_currency.toUpperCase() !== donation.currency.toUpperCase()) {
      await insertTransaction(t, donation, input, 'rejected_currency_mismatch')
      return {
        ok: false,
        error: `Currency mismatch: expected ${donation.currency}, provider reported ${input.reported_currency}`,
        donation,
      }
    }

    // 2. Amount must match (within one minor unit).
    const expected = roundMoney(Number(donation.amount))
    const reported = roundMoney(Number(input.reported_amount))
    if (Math.abs(expected - reported) > 0.01) {
      await insertTransaction(t, donation, input, 'rejected_amount_mismatch')
      return {
        ok: false,
        error: `Amount mismatch: expected ${expected} ${donation.currency}, provider reported ${reported}`,
        donation,
      }
    }

    // 3. Record the provider event (unique provider transaction id → no duplicates).
    const inserted = await insertTransaction(t, donation, input)

    // 4. Convert to UGX snapshot.
    const { amount_ugx, rate } = await convertToUgx(expected, donation.currency)

    // 5. Idempotent status transition.
    const result = await t.run(
      `UPDATE donations
       SET status = 'completed', completed_at = ?, updated_at = ?, amount_ugx = ?, fx_rate = ?
       WHERE id = ? AND status = 'pending'`,
      [now(), now(), amount_ugx, rate, donation.id],
    )

    const fresh = (await t.get<Donation>('SELECT * FROM donations WHERE id = ?', [donation.id]))!
    if (result.changes > 0) {
      await logAudit(
        {
          actor_id: null,
          actor_email: input.actor ?? `provider:${input.provider}`,
          action: 'donation.completed',
          entity_type: 'donation',
          entity_id: donation.id,
          details: JSON.stringify({
            reference: donation.reference,
            amount: expected,
            currency: donation.currency,
            amount_ugx,
            provider_transaction_id: input.provider_transaction_id ?? null,
          }),
        },
        t,
      )
    }
    return { ok: true, donation: fresh, duplicate: !inserted }
  })
}

async function insertTransaction(
  t: { run: (sql: string, params?: readonly unknown[]) => Promise<{ changes: number }> },
  donation: Donation,
  input: ConfirmDonationInput,
  forcedStatus?: string,
): Promise<boolean> {
  const result = await t.run(
    `INSERT INTO payment_transactions
       (id, donation_id, provider, provider_reference, provider_transaction_id,
        status, amount, currency, fee, payload, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO NOTHING`,
    [
      newId(),
      donation.id,
      input.provider,
      input.provider_reference ?? null,
      input.provider_transaction_id ?? null,
      forcedStatus ?? 'completed',
      input.reported_amount,
      input.reported_currency.toUpperCase(),
      input.fee ?? 0,
      input.payload ? JSON.stringify(input.payload).slice(0, 8000) : null,
      now(),
    ],
  )
  return result.changes > 0
}

async function transition(
  reference: string,
  from: DonationStatus[],
  to: DonationStatus,
  extra: { refunded?: boolean; actor?: string; details?: Record<string, unknown> } = {},
): Promise<ConfirmResult> {
  return tx(async (t) => {
    const donation = (await t.get<Donation>('SELECT * FROM donations WHERE reference = ?', [reference])) ?? null
    if (!donation) return { ok: false, error: 'Donation record not found' }
    if (donation.status === to) return { ok: true, donation, duplicate: true }
    if (!from.includes(donation.status)) {
      return { ok: false, error: `Cannot change a ${donation.status} donation to ${to}`, donation }
    }
    const timestamp = now()
    await t.run(
      `UPDATE donations SET status = ?, updated_at = ?${extra.refunded ? ', refunded_at = ?' : ''} WHERE id = ?`,
      extra.refunded ? [to, timestamp, timestamp, donation.id] : [to, timestamp, donation.id],
    )
    await logAudit(
      {
        actor_id: null,
        actor_email: extra.actor ?? 'system',
        action: `donation.${to}`,
        entity_type: 'donation',
        entity_id: donation.id,
        details: JSON.stringify({ reference: donation.reference, ...(extra.details ?? {}) }),
      },
      t,
    )
    const fresh = (await t.get<Donation>('SELECT * FROM donations WHERE id = ?', [donation.id]))!
    return { ok: true, donation: fresh }
  })
}

export function failDonation(reference: string, reason: string, actor?: string): Promise<ConfirmResult> {
  return transition(reference, ['pending'], 'failed', { actor, details: { reason } })
}

export function cancelDonation(reference: string, actor?: string): Promise<ConfirmResult> {
  return transition(reference, ['pending'], 'cancelled', { actor })
}

export function refundDonation(reference: string, actor?: string): Promise<ConfirmResult> {
  return transition(reference, ['completed'], 'refunded', { refunded: true, actor })
}

// ---------------------------------------------------------------------------
// Payment transaction ledger (append-only)
// ---------------------------------------------------------------------------

export async function listDonationTransactions(donationId: string): Promise<PaymentTransaction[]> {
  return q<PaymentTransaction>(
    'SELECT * FROM payment_transactions WHERE donation_id = ? ORDER BY created_at ASC',
    [donationId],
  )
}

export async function listRecentTransactions(limit = 8): Promise<
  (PaymentTransaction & { reference: string })[]
> {
  return q<PaymentTransaction & { reference: string }>(
    `SELECT t.*, d.reference FROM payment_transactions t
     JOIN donations d ON d.id = t.donation_id
     ORDER BY t.created_at DESC LIMIT ?`,
    [limit],
  )
}

export async function markReceiptSent(donationId: string): Promise<void> {
  await run('UPDATE donations SET receipt_sent_at = ? WHERE id = ?', [now(), donationId])
}

/** Donor-facing status lookup (never exposes donor PII to the status page caller). */
export async function getDonationStatus(reference: string): Promise<{
  reference: string
  status: DonationStatus
  amount: number
  currency: string
  amount_ugx: number | null
  created_at: string
  completed_at: string | null
  dog_name: string | null
  payment_provider: string
} | null> {
  const row = await one<{
    reference: string
    status: DonationStatus
    amount: number
    currency: string
    amount_ugx: number | null
    created_at: string
    completed_at: string | null
    dog_name: string | null
    payment_provider: string
  }>(
    `SELECT d.reference, d.status, d.amount, d.currency, d.amount_ugx, d.created_at,
            d.completed_at, d.payment_provider, dog.name AS dog_name
     FROM donations d LEFT JOIN dogs dog ON dog.id = d.dog_id
     WHERE d.reference = ?`,
    [reference],
  )
  if (!row) return null
  return { ...row, amount: Number(row.amount), amount_ugx: row.amount_ugx === null ? null : Number(row.amount_ugx) }
}
