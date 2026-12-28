/**
 * Production executor: plain Postgres (Supabase direct / session-pooler connection).
 *
 * Rationale: the application needs transactions, aggregates and append-only
 * triggers, so it talks to Postgres directly instead of round-tripping through
 * PostgREST. Supabase remains the host: database, Auth, Storage and RLS
 * policies all come from the same project.
 */
import 'server-only'
import postgres from 'postgres'
import type { Dialect, RunResult, SqlExecutor } from './sql'
import { normalizeParams, toPostgresPlaceholders } from './sql'

type SqlClient = postgres.Sql | postgres.TransactionSql

export class PostgresExecutor implements SqlExecutor {
  readonly dialect: Dialect = 'postgres'
  private client: SqlClient
  private owned: boolean

  constructor(client?: SqlClient) {
    if (client) {
      this.client = client
      this.owned = false
    } else {
      const url = process.env.DATABASE_URL
      if (!url) {
        throw new Error(
          'DATABASE_DRIVER=supabase requires DATABASE_URL (Supabase → Connect → Session pooler URI).',
        )
      }
      this.client = postgres(url, {
        max: 10,
        idle_timeout: 20,
        connect_timeout: 10,
        prepare: false, // pooler-compatible
      })
      this.owned = true
    }
  }

  async all<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<T[]> {
    const rows = await this.client.unsafe(toPostgresPlaceholders(sql), normalizeParams(params) as never[])
    return rows as unknown as T[]
  }

  async get<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<T | undefined> {
    const rows = await this.client.unsafe(toPostgresPlaceholders(sql), normalizeParams(params) as never[])
    return rows[0] as unknown as T | undefined
  }

  async run(sql: string, params?: readonly unknown[]): Promise<RunResult> {
    // Postgres does not report affected-row counts through the JS client, so
    // append `RETURNING 1` to statements that do not already return rows.
    const isWrite = /^\s*(INSERT|UPDATE|DELETE)\b/i.test(sql)
    const hasReturning = /\bRETURNING\b/i.test(sql)
    const finalSql = isWrite && !hasReturning ? `${sql} RETURNING 1` : sql
    const rows = await this.client.unsafe(toPostgresPlaceholders(finalSql), normalizeParams(params) as never[])
    return { changes: rows.length }
  }

  async exec(sql: string): Promise<void> {
    await this.client.unsafe(sql)
  }

  async tx<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    // Reuse the current transaction when already inside one.
    const client = this.client as postgres.Sql
    if (typeof (client as unknown as { begin?: unknown }).begin !== 'function') {
      return fn(this)
    }
    return client.begin(async (tx) => fn(new PostgresExecutor(tx)))
  }

  async close(): Promise<void> {
    if (this.owned) await (this.client as postgres.Sql).end({ timeout: 5 })
  }
}
