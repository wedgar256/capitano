/** Contact messages and newsletter subscriptions (public intake). */
import { one, q, run } from '@/lib/db'
import type { ContactMessage, NewsletterSubscriber } from '@/lib/types'
import { newId, now } from './util'

export async function createContactMessage(input: {
  name?: string
  email: string
  subject?: string
  message: string
}): Promise<ContactMessage> {
  const id = newId()
  await run(
    `INSERT INTO contact_messages (id, name, email, subject, message, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'unread', ?)`,
    [id, input.name ?? '', input.email, input.subject ?? '', input.message, now()],
  )
  const row = await one<ContactMessage>('SELECT * FROM contact_messages WHERE id = ?', [id])
  if (!row) throw new Error('Failed to store message')
  return row
}

export async function listContactMessages(
  filter: { status?: ContactMessage['status']; limit?: number; offset?: number } = {},
): Promise<{ items: ContactMessage[]; total: number }> {
  const clauses: string[] = []
  const params: unknown[] = []
  if (filter.status) {
    clauses.push('status = ?')
    params.push(filter.status)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const limit = filter.limit ?? 25
  const offset = filter.offset ?? 0
  const [items, countRow] = await Promise.all([
    q<ContactMessage>(
      `SELECT * FROM contact_messages ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    ),
    one<{ total: number }>(`SELECT COUNT(*) AS total FROM contact_messages ${where}`, params),
  ])
  return { items, total: Number(countRow?.total ?? 0) }
}

export async function setContactMessageStatus(
  id: string,
  status: ContactMessage['status'],
): Promise<void> {
  await run('UPDATE contact_messages SET status = ?, read_at = ? WHERE id = ?', [
    status,
    status === 'unread' ? null : now(),
    id,
  ])
}

export type SubscribeResult = 'subscribed' | 'already_subscribed' | 'resubscribed'

/** Idempotent newsletter subscription. */
export async function subscribeNewsletter(email: string): Promise<SubscribeResult> {
  const existing = await one<NewsletterSubscriber>(
    'SELECT * FROM newsletter_subscribers WHERE lower(email) = lower(?)',
    [email],
  )
  const timestamp = now()
  if (!existing) {
    await run(
      `INSERT INTO newsletter_subscribers (id, email, status, created_at, confirmed_at)
       VALUES (?, ?, 'active', ?, ?)`,
      [newId(), email, timestamp, timestamp],
    )
    return 'subscribed'
  }
  if (existing.status === 'active') return 'already_subscribed'
  await run(
    "UPDATE newsletter_subscribers SET status = 'active', unsubscribed_at = NULL, confirmed_at = ? WHERE id = ?",
    [timestamp, existing.id],
  )
  return 'resubscribed'
}

export async function unsubscribeNewsletter(email: string): Promise<boolean> {
  const result = await run(
    "UPDATE newsletter_subscribers SET status = 'unsubscribed', unsubscribed_at = ? WHERE lower(email) = lower(?) AND status = 'active'",
    [now(), email],
  )
  return result.changes > 0
}

export async function listNewsletterSubscribers(
  filter: { status?: NewsletterSubscriber['status']; limit?: number; offset?: number } = {},
): Promise<{ items: NewsletterSubscriber[]; total: number }> {
  const clauses: string[] = []
  const params: unknown[] = []
  if (filter.status) {
    clauses.push('status = ?')
    params.push(filter.status)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const limit = filter.limit ?? 50
  const offset = filter.offset ?? 0
  const [items, countRow] = await Promise.all([
    q<NewsletterSubscriber>(
      `SELECT * FROM newsletter_subscribers ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    ),
    one<{ total: number }>(`SELECT COUNT(*) AS total FROM newsletter_subscribers ${where}`, params),
  ])
  return { items, total: Number(countRow?.total ?? 0) }
}
