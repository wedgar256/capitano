/** Administrator accounts and roles. */
import { one, q, run } from '@/lib/db'
import type { AdminUser, Role } from '@/lib/types'
import { newId, now } from './util'

function parseRole(row: { key: string; name: string; permissions: string; created_at: string }): Role {
  let permissions: string[] = []
  try {
    const parsed = JSON.parse(row.permissions)
    if (Array.isArray(parsed)) permissions = parsed
  } catch {
    permissions = []
  }
  return { key: row.key, name: row.name, permissions, created_at: row.created_at }
}

export async function listRoles(): Promise<Role[]> {
  const rows = await q<{ key: string; name: string; permissions: string; created_at: string }>(
    'SELECT key, name, permissions, created_at FROM roles ORDER BY created_at ASC',
  )
  return rows.map(parseRole)
}

export async function getRole(key: string): Promise<Role | null> {
  const row = await one<{ key: string; name: string; permissions: string; created_at: string }>(
    'SELECT key, name, permissions, created_at FROM roles WHERE key = ?',
    [key],
  )
  return row ? parseRole(row) : null
}

export async function listAdmins(): Promise<AdminUser[]> {
  return q<AdminUser>('SELECT * FROM admin_users ORDER BY created_at ASC')
}

export async function getAdminByEmail(email: string): Promise<AdminUser | null> {
  return (await one<AdminUser>('SELECT * FROM admin_users WHERE lower(email) = lower(?)', [email])) ?? null
}

export async function getAdminById(id: string): Promise<AdminUser | null> {
  return (await one<AdminUser>('SELECT * FROM admin_users WHERE id = ?', [id])) ?? null
}

export async function getAdminBySupabaseId(supabaseUserId: string): Promise<AdminUser | null> {
  return (await one<AdminUser>('SELECT * FROM admin_users WHERE supabase_user_id = ?', [supabaseUserId])) ?? null
}

export async function countAdmins(): Promise<number> {
  const row = await one<{ total: number }>('SELECT COUNT(*) AS total FROM admin_users')
  return Number(row?.total ?? 0)
}

export async function createAdmin(input: {
  email: string
  name: string
  role_key: string
  password_hash?: string | null
  supabase_user_id?: string | null
}): Promise<AdminUser> {
  const id = newId()
  const timestamp = now()
  await run(
    `INSERT INTO admin_users (id, email, password_hash, name, role_key, status, supabase_user_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
    [
      id,
      input.email.toLowerCase(),
      input.password_hash ?? null,
      input.name,
      input.role_key,
      input.supabase_user_id ?? null,
      timestamp,
      timestamp,
    ],
  )
  const row = await getAdminById(id)
  if (!row) throw new Error('Failed to create administrator')
  return row
}

export async function updateAdmin(
  id: string,
  input: { name?: string; role_key?: string; status?: 'active' | 'suspended'; supabase_user_id?: string | null },
): Promise<void> {
  const fields: string[] = []
  const params: unknown[] = []
  if (input.name !== undefined) {
    fields.push('name = ?')
    params.push(input.name)
  }
  if (input.role_key !== undefined) {
    fields.push('role_key = ?')
    params.push(input.role_key)
  }
  if (input.status !== undefined) {
    fields.push('status = ?')
    params.push(input.status)
  }
  if (input.supabase_user_id !== undefined) {
    fields.push('supabase_user_id = ?')
    params.push(input.supabase_user_id)
  }
  if (fields.length === 0) return
  fields.push('updated_at = ?')
  params.push(now(), id)
  await run(`UPDATE admin_users SET ${fields.join(', ')} WHERE id = ?`, params)
}

export async function setAdminPasswordHash(id: string, passwordHash: string): Promise<void> {
  await run('UPDATE admin_users SET password_hash = ?, updated_at = ? WHERE id = ?', [
    passwordHash,
    now(),
    id,
  ])
}

export async function recordLogin(id: string): Promise<void> {
  await run('UPDATE admin_users SET last_login_at = ? WHERE id = ?', [now(), id])
}

/** Admins without a password hash are Supabase-Auth-only accounts. */
export type SafeAdmin = Omit<AdminUser, 'password_hash'>

export function toSafeAdmin(admin: AdminUser): SafeAdmin {
  const { password_hash: _ignored, ...safe } = admin
  return safe
}
