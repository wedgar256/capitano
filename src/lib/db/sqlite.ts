/**
 * Local development executor backed by Node's built-in `node:sqlite`.
 * No native dependencies to install; the database is a single file
 * (SQLITE_PATH, default `data/app.db`).
 */
import 'server-only'
import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import type { Dialect, RunResult, SqlExecutor } from './sql'
import { normalizeParams } from './sql'

type SqliteParam = null | number | bigint | string | Uint8Array

function sqliteParams(params?: readonly unknown[]): SqliteParam[] {
  return normalizeParams(params) as SqliteParam[]
}

export class SqliteExecutor implements SqlExecutor {
  readonly dialect: Dialect = 'sqlite'
  private db: DatabaseSync
  private depth = 0

  constructor(path: string) {
    // Ensure the parent directory exists (node:sqlite will not create it).
    if (path !== ':memory:') {
      const dir = path.includes('/') || path.includes('\\') ? path.replace(/[\\/][^\\/]+$/, '') : ''
      if (dir) mkdirSync(dir, { recursive: true })
    }
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA foreign_keys = ON;')
    this.db.exec('PRAGMA journal_mode = WAL;')
    this.db.exec('PRAGMA busy_timeout = 5000;')
  }

  async all<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<T[]> {
    const stmt = this.db.prepare(sql)
    return stmt.all(...sqliteParams(params)) as T[]
  }

  async get<T = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<T | undefined> {
    const stmt = this.db.prepare(sql)
    const row = stmt.get(...sqliteParams(params))
    return row as T | undefined
  }

  async run(sql: string, params?: readonly unknown[]): Promise<RunResult> {
    const stmt = this.db.prepare(sql)
    const result = stmt.run(...sqliteParams(params))
    return { changes: Number(result.changes) }
  }

  async exec(sql: string): Promise<void> {
    this.db.exec(sql)
  }

  async tx<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
    // Nested transactions reuse the outer one (savepoint-free, simple & safe here).
    if (this.depth > 0) return fn(this)
    this.db.exec('BEGIN')
    this.depth += 1
    try {
      const result = await fn(this)
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        /* connection already rolled back */
      }
      throw error
    } finally {
      this.depth -= 1
    }
  }

  async close(): Promise<void> {
    this.db.close()
  }
}
