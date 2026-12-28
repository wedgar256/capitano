/**
 * Audit log — append-only record of every privileged action.
 * Never writes secrets: `details` is JSON built by callers from safe fields.
 */
import { one, q, run, type RunResult } from '@/lib/db'
import type { SqlExecutor } from '@/lib/db/sql'
import type { AuditLog } from '@/lib/types'
import { newId, now } from './util'

export interface AuditEntry {
  actor_id?: string | null
  actor_email?: string | null
  action: string
  entity_type: string
  entity_id?: string | null
  details?: Record<string, unknown> | string | null
  ip?: string | null
  user_agent?: string | null
}

type Runner = { run: (sql: string, params?: readonly unknown[]) => Promise<RunResult> }

/**
 * Append an audit row. Pass the surrounding transaction executor (`t`) when
 * writing inside a transaction so the audit row commits atomically.
 */
export async function logAudit(entry: AuditEntry, exec: Runner = { run }): Promise<void> {
  const details =
    typeof entry.details === 'string'
      ? entry.details
      : entry.details
        ? JSON.stringify(entry.details).slice(0, 4000)
        : null
  await exec.run(
    `INSERT INTO audit_logs (id, actor_id, actor_email, action, entity_type, entity_id, details, ip, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      newId(),
      entry.actor_id ?? null,
      entry.actor_email ?? null,
      entry.action,
      entry.entity_type,
      entry.entity_id ?? null,
      details,
      entry.ip ?? null,
      entry.user_agent ?? null,
      now(),
    ],
  )
}

export interface AuditFilter {
  action?: string
  entity_type?: string
  actor?: string
  from?: string
  to?: string
  limit?: number
  offset?: number
}

export async function listAuditLogs(
  filter: AuditFilter = {},
): Promise<{ items: (AuditLog & { details_json: unknown })[]; total: number }> {
  const clauses: string[] = []
  const params: unknown[] = []
  if (filter.action) {
    clauses.push('action = ?')
    params.push(filter.action)
  }
  if (filter.entity_type) {
    clauses.push('entity_type = ?')
    params.push(filter.entity_type)
  }
  if (filter.actor) {
    clauses.push('LOWER(COALESCE(actor_email, \'\')) LIKE LOWER(?)')
    params.push(`%${filter.actor}%`)
  }
  if (filter.from) {
    clauses.push('created_at >= ?')
    params.push(filter.from)
  }
  if (filter.to) {
    clauses.push('created_at <= ?')
    params.push(filter.to)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const limit = filter.limit ?? 50
  const offset = filter.offset ?? 0

  const [items, countRow] = await Promise.all([
    q<AuditLog>(
      `SELECT * FROM audit_logs ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    ),
    one<{ total: number }>(`SELECT COUNT(*) AS total FROM audit_logs ${where}`, params),
  ])

  return {
    items: items.map((row) => {
      let details_json: unknown = null
      try {
        details_json = row.details ? JSON.parse(row.details) : null
      } catch {
        details_json = row.details
      }
      return { ...row, details_json }
    }),
    total: Number(countRow?.total ?? 0),
  }
}
