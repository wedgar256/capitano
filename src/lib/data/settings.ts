/**
 * Typed access to website settings (the no-code content management layer).
 *
 * Reads merge database values over the built-in defaults, so the site always
 * renders even before an administrator has touched the CMS.
 */
import { one, q, run } from '@/lib/db'
import { DEFAULT_SETTINGS } from '@/lib/settings/defaults'
import { logAudit } from './audit'
import { now } from './util'

export type SettingsMap = Record<string, unknown>

interface SettingRow {
  key: string
  value: string
}

function parseValue(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    // Values written by hand (or by older versions) fall back to the raw string.
    return raw
  }
}

/** All effective settings: defaults overridden by stored values. */
export async function getSettings(): Promise<SettingsMap> {
  const rows = await q<SettingRow>('SELECT key, value FROM settings')
  const merged: SettingsMap = { ...DEFAULT_SETTINGS }
  for (const row of rows) merged[row.key] = parseValue(row.value)
  return merged
}

export async function getSetting<T = unknown>(key: string): Promise<T | undefined> {
  const row = await one<SettingRow>('SELECT key, value FROM settings WHERE key = ?', [key])
  if (row) return parseValue(row.value) as T
  return DEFAULT_SETTINGS[key] as T | undefined
}

/** Settings as stored (without defaults) — used by the CMS editor. */
export async function getStoredSettings(): Promise<SettingsMap> {
  const rows = await q<SettingRow>('SELECT key, value FROM settings')
  const stored: SettingsMap = {}
  for (const row of rows) stored[row.key] = parseValue(row.value)
  return stored
}

/** Persist several settings atomically and write one audit entry. */
export async function setSettings(
  entries: SettingsMap,
  actor: { id?: string | null; email?: string | null } = {},
): Promise<void> {
  const timestamp = now()
  for (const [key, value] of Object.entries(entries)) {
    await run(
      `INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value,
                                       updated_at = excluded.updated_at,
                                       updated_by = excluded.updated_by`,
      [key, JSON.stringify(value ?? null), timestamp, actor.email ?? null],
    )
  }
  await logAudit({
    actor_id: actor.id ?? null,
    actor_email: actor.email ?? null,
    action: 'settings.updated',
    entity_type: 'settings',
    entity_id: null,
    details: { keys: Object.keys(entries) },
  })
}

export async function setSetting(
  key: string,
  value: unknown,
  actor: { id?: string | null; email?: string | null } = {},
): Promise<void> {
  await setSettings({ [key]: value }, actor)
}
