/** Small shared helpers for data access. */
import { randomUUID } from 'node:crypto'

export function newId(): string {
  return randomUUID()
}

/** ISO-8601 UTC timestamp — the only timestamp format used in the database. */
export function now(): string {
  return new Date().toISOString()
}

/** Slugify a title into a URL-safe slug. */
export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

/** Ensure a slug is unique against a table (appends -2, -3, …). */
export async function uniqueSlug(
  base: string,
  exists: (slug: string) => Promise<boolean>,
): Promise<string> {
  let candidate = slugify(base) || 'item'
  let counter = 2
  while (await exists(candidate)) {
    candidate = `${slugify(base)}-${counter}`
    counter += 1
  }
  return candidate
}

/** Clamp a pagination limit. */
export function clampLimit(limit: number | undefined, fallback = 24, max = 100): number {
  if (!limit || Number.isNaN(limit)) return fallback
  return Math.min(Math.max(1, Math.floor(limit)), max)
}

/** Parse a numeric query-string value safely. */
export function paramInt(value: string | string[] | undefined, fallback: number): number {
  const raw = Array.isArray(value) ? value[0] : value
  const parsed = Number.parseInt(raw ?? '', 10)
  return Number.isNaN(parsed) ? fallback : parsed
}

/** Parse a float query-string value safely. */
export function paramFloat(value: string | string[] | undefined, fallback: number): number {
  const raw = Array.isArray(value) ? value[0] : value
  const parsed = Number.parseFloat(raw ?? '')
  return Number.isNaN(parsed) ? fallback : parsed
}

/** Pick the first non-empty string from a query-string value. */
export function paramString(value: string | string[] | undefined, fallback = ''): string {
  const raw = Array.isArray(value) ? value[0] : value
  return raw && raw.trim() ? raw.trim() : fallback
}

/** Round money to 2 decimal places. */
export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}
