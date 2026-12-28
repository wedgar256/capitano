/**
 * Password hashing for local development authentication.
 *
 * scrypt (Node built-in) with a per-user random salt. In production
 * (AUTH_MODE=supabase) passwords are handled by Supabase Auth and this module
 * is not used for verification — only for local accounts.
 *
 * Stored format:  scrypt$N$r$p$<salt-base64>$<hash-base64>
 */
import 'server-only'
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'

const N = 16384
const R = 8
const P = 1
const KEY_LENGTH = 64

export function hashPassword(password: string): string {
  const salt = randomBytes(16)
  const hash = scryptSync(password, salt, KEY_LENGTH, { N, r: R, p: P })
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${hash.toString('base64')}`
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored) return false
  const parts = stored.split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false
  const [, n, r, p, saltB64, hashB64] = parts
  try {
    const expected = Buffer.from(hashB64, 'base64')
    const actual = scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, {
      N: Number(n),
      r: Number(r),
      p: Number(p),
    })
    return timingSafeEqual(expected, actual)
  } catch {
    return false
  }
}

/** Password strength rules shared by every password-changing flow. */
export function passwordProblem(password: string): string | null {
  if (password.length < 10) return 'Password must be at least 10 characters long.'
  if (!/[a-zA-Z]/.test(password)) return 'Password must contain at least one letter.'
  if (!/[0-9]/.test(password)) return 'Password must contain at least one number.'
  return null
}

export function generatePassword(): string {
  // Readable-ish but strong: 4 words + digits, e.g. "river-lantern-42-harvest"
  const words = [
    'river', 'lantern', 'harvest', 'meadow', 'cedar', 'harbor', 'willow', 'summit',
    'pebble', 'ember', 'cascade', 'orchard', 'beacon', 'thicket', 'canyon', 'maple',
  ]
  const pick = () => words[randomBytes(1)[0] % words.length]
  const digits = randomBytes(2).readUInt16BE(0) % 9000 + 1000
  return `${pick()}-${pick()}-${digits}-${pick()}`
}
