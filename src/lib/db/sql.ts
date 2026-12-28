/**
 * SQL execution layer.
 *
 * All application SQL is written ONCE in a portable subset and executed by one
 * of two executors:
 *
 *   - SqliteExecutor    → node:sqlite (built into Node.js ≥ 22.5), local development
 *   - PostgresExecutor  → `postgres` client against Supabase's direct connection
 *
 * Portable rules followed by every query in this codebase:
 *   - `?` placeholders only (translated to `$n` for Postgres)
 *   - application-generated TEXT primary keys (no serial/autoincrement)
 *   - ISO-8601 UTC TEXT timestamps generated in application code
 *   - booleans as INTEGER 0/1
 *   - `ON CONFLICT ... DO UPDATE/NOTHING` for upserts (both engines support it)
 *   - `LOWER(col) LIKE LOWER(?)` for case-insensitive matching
 *   - no engine-specific functions (no `datetime('now')`, no `now()`)
 */
import 'server-only'

export type Dialect = 'sqlite' | 'postgres'

export interface RunResult {
  changes: number
}

export interface SqlExecutor {
  readonly dialect: Dialect
  /** Run a query and return every row. */
  all<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<T[]>
  /** Run a query and return the first row (or undefined). */
  get<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<T | undefined>
  /** Run a statement and return the number of affected rows. */
  run(sql: string, params?: readonly unknown[]): Promise<RunResult>
  /** Execute a script containing multiple statements (schema files). */
  exec(sql: string): Promise<void>
  /** Execute `fn` inside a transaction (nested calls reuse the outer transaction). */
  tx<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>
  close(): Promise<void>
}

/**
 * Translate `?` placeholders to Postgres `$n`, ignoring `?` inside string literals.
 */
export function toPostgresPlaceholders(sql: string): string {
  let out = ''
  let paramIndex = 0
  let inString = false
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i]
    if (ch === "'") {
      inString = !inString
      out += ch
      continue
    }
    if (!inString && ch === '?') {
      paramIndex += 1
      out += '$' + paramIndex
      continue
    }
    out += ch
  }
  return out
}

/**
 * Normalise JS values so both engines accept them:
 * boolean → 0/1, undefined → null, Date → ISO string.
 */
export function normalizeParams(params: readonly unknown[] | undefined): unknown[] {
  if (!params || params.length === 0) return []
  return params.map((value) => {
    if (value === undefined) return null
    if (typeof value === 'boolean') return value ? 1 : 0
    if (value instanceof Date) return value.toISOString()
    return value
  })
}
