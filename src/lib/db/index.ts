/**
 * Database access entry point.
 *
 * Chooses the executor from configuration:
 *   DATABASE_DRIVER=supabase  → Postgres (Supabase direct connection, DATABASE_URL)
 *   DATABASE_DRIVER=sqlite    → local file (development default)
 * When DATABASE_DRIVER is unset we fall back to Supabase only if both
 * SUPABASE_URL and DATABASE_URL are present, otherwise local SQLite.
 */
import 'server-only'
import type { RunResult, SqlExecutor } from './sql'
import { PostgresExecutor } from './postgres'
import { SqliteExecutor } from './sqlite'

export type { RunResult, SqlExecutor, Dialect } from './sql'

export type DriverName = 'sqlite' | 'supabase'

let cached: SqlExecutor | null = null

export function driverName(): DriverName {
  const explicit = process.env.DATABASE_DRIVER
  if (explicit === 'supabase') return 'supabase'
  if (explicit === 'sqlite') return 'sqlite'
  return process.env.SUPABASE_URL && process.env.DATABASE_URL ? 'supabase' : 'sqlite'
}

export function isProductionDriver(): boolean {
  return driverName() === 'supabase'
}

export function getExecutor(): SqlExecutor {
  if (cached) return cached
  if (driverName() === 'supabase') {
    cached = new PostgresExecutor()
  } else {
    const path = process.env.SQLITE_PATH || 'data/app.db'
    cached = new SqliteExecutor(path)
  }
  return cached
}

/** Run a query and return every row. */
export function q<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<T[]> {
  return getExecutor().all<T>(sql, params)
}

/** Run a query and return the first row or undefined. */
export function one<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<T | undefined> {
  return getExecutor().get<T>(sql, params)
}

/** Run a statement and return the affected-row count. */
export function run(sql: string, params?: readonly unknown[]): Promise<RunResult> {
  return getExecutor().run(sql, params)
}

/** Execute a multi-statement script (schema files). */
export function exec(sql: string): Promise<void> {
  return getExecutor().exec(sql)
}

/** Execute inside a transaction. */
export function tx<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
  return getExecutor().tx(fn)
}

/** Current dialect — used by dialect-specific helpers only. */
export function dialect(): 'sqlite' | 'postgres' {
  return getExecutor().dialect
}
