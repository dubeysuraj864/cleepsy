import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto"

// Format: scrypt:N:r:p:<salt b64url>:<hash b64url>
// No "$" on purpose: Next's .env loader expands $VARS inside values.
const KEYLEN = 64

export function hashPassword(password: string, N = 16384, r = 8, p = 1): string {
  const salt = randomBytes(16)
  const hash = scryptSync(password.normalize("NFKC"), salt, KEYLEN, { N, r, p, maxmem: 64 * 1024 * 1024 })
  return ["scrypt", N, r, p, salt.toString("base64url"), hash.toString("base64url")].join(":")
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored || typeof password !== "string") return false
  const parts = stored.trim().split(":")
  if (parts.length !== 6 || parts[0] !== "scrypt") return false
  const [N, r, p] = parts.slice(1, 4).map(Number)
  if (![N, r, p].every((n) => Number.isInteger(n) && n > 0) || N > 2 ** 20) return false
  const salt = Buffer.from(parts[4], "base64url")
  const expected = Buffer.from(parts[5], "base64url")
  if (!salt.length || expected.length !== KEYLEN) return false
  try {
    const actual = scryptSync(password.normalize("NFKC"), salt, KEYLEN, { N, r, p, maxmem: 256 * 1024 * 1024 })
    return timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}
